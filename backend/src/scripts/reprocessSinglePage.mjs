/**
 *run this command update specify answersheet pdf pages record in db: node src/scripts/reprocessSinglePage.mjs c7fab754-48c9-47b4-8372-6a182de020b7 4
 * reprocessSinglePage.mjs
 *
 * Sirf ek specific page ke question coordinates dubara detect karke
 * CoordinateMap me update karta hai. Poori PDF process nahi karta.
 *
 * Usage:
 *   node reprocessSinglePage.mjs <pdfId> <pageNumber>
 *
 * Example:
 *   node reprocessSinglePage.mjs 65f1a2b3c4d5e6f7 4
 *
 * Optional env:
 *   MONGO_URI=mongodb://localhost:27017/yourdb
 *   GEMINI_API_KEY=...
 *
 * Assumptions (aapke existing project ke hisaab se):
 *   - Rendered pages already exist at:
 *       storage/processing/<pdfId>/rendered/
 *   - Detector files exist at:
 *       src/services/processing/ocrQuestionDetector.mjs
 *   - CoordinateMap model path adjust kar sakte ho.
 */

import dotenv from "dotenv";
dotenv.config();

import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import mongoose from "mongoose";

// ============================================================================
// CONFIG – apne project ke hisaab se change karo
// ============================================================================

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    "mongodb://localhost:27017/your-db-name";

const PROCESSING_ROOT = path.resolve(
    process.cwd(),
    "storage",
    "processing"
);

const DETECTOR_SCRIPT = path.resolve(
    process.cwd(),
    "src/services/processing/ocrQuestionDetector.mjs"
);

// Agar aapke project me model alag jagah hai to yeh path change karo
// Ya phir neeche simple schema use ho raha hai.

// ============================================================================
// SIMPLE COORDINATE MAP SCHEMA (same as aapka code)
// ============================================================================

const questionRegionSchema = new mongoose.Schema(
    {
        qNo: { type: String, required: true },
        subPart: { type: String, required: false },
        yTop: { type: Number, required: true },
        yBottom: { type: Number, required: true },
        confidence: { type: Number },
        detectionMethod: {
            type: String,
            enum: ["ocr", "template", "manual", "gemini"],
            required: true,
        },
        maxMarks: { type: Number, required: false },
        reason: { type: String, required: false },
        verifiedReason: { type: String, required: false, default: null },
        reasonVerified: { type: Boolean, default: false },
        questionNumberBox: {
            x: Number,
            y: Number,
            width: Number,
            height: Number,
        },
        geminiDetection: {
            x: Number,
            y: Number,
            width: Number,
            height: Number,
            confidence: Number,
            reason: String,
        },
        region: {
            x1: Number,
            y1: Number,
            x2: Number,
            y2: Number,
            width: Number,
            height: Number,
        },
    },
    { _id: false }
);

const pageCoordinateSchema = new mongoose.Schema(
    {
        pageNumber: { type: Number, required: true },
        width: { type: Number, required: true },
        height: { type: Number, required: true },
        regions: { type: [questionRegionSchema], default: [] },
        previousPageContext: {
            activeQNo: { type: Number, default: null },
            lastSubPart: { type: String, default: null },
        },
    },
    { _id: false }
);

const coordinateMapSchema = new mongoose.Schema(
    {
        examId: { type: mongoose.Schema.Types.ObjectId, ref: "Exam", required: true },
        board: { type: String, required: true },
        className: { type: String, required: true },
        subject: { type: String, required: true },
        pdfId: { type: String, required: true, unique: true, index: true },
        pages: { type: [pageCoordinateSchema], default: [] },
        version: { type: Number, default: 1 },
    },
    { timestamps: true }
);

const CoordinateMap =
    mongoose.models.CoordinateMap ||
    mongoose.model("CoordinateMap", coordinateMapSchema);

// Exam model (sirf maxMarks ke liye)
const examSchema = new mongoose.Schema(
    {
        questions: [
            {
                qNo: Number,
                title: String,
                maxMarks: Number,
            },
        ],
    },
    { strict: false }
);

const Exam = mongoose.models.Exam || mongoose.model("Exam", examSchema);

// ============================================================================
// HELPERS (aapke code se copy)
// ============================================================================

function normalizeSubPart(subPart) {
    if (subPart === undefined || subPart === null || String(subPart).trim() === "") {
        return "";
    }
    return String(subPart).trim().toLowerCase();
}

function getQuestionKey(qNo, subPart) {
    return `${Number(qNo)}:${normalizeSubPart(subPart) || "main"}`;
}

function getMaxMarks(exam, qNo) {
    const question = exam?.questions?.find((q) => Number(q.qNo) === Number(qNo));
    if (!question) return undefined;
    const marks = Number(question.maxMarks);
    return Number.isFinite(marks) ? marks : undefined;
}

function mapDetectorToOriginalCoordinates(detection, detectorResult) {
    const cropLeft = Number(detectorResult.normalization?.crop?.left) || 0;
    const cropTop = Number(detectorResult.normalization?.crop?.top) || 0;

    const mapped = { ...detection };

    if (detection.questionNumberBox) {
        mapped.questionNumberBox = {
            ...detection.questionNumberBox,
            x: detection.questionNumberBox.x + cropLeft,
            y: detection.questionNumberBox.y + cropTop,
        };
    }

    if (detection.region) {
        mapped.region = {
            ...detection.region,
            x1: detection.region.x1 + cropLeft,
            y1: detection.region.y1 + cropTop,
            x2: detection.region.x2 + cropLeft,
            y2: detection.region.y2 + cropTop,
        };
    }

    if (detection.geminiDetection) {
        mapped.geminiDetection = {
            ...detection.geminiDetection,
            x: detection.geminiDetection.x + cropLeft,
            y: detection.geminiDetection.y + cropTop,
        };
    }

    return mapped;
}

function deduplicateQuestions(questions) {
    const map = new Map();

    for (const question of questions) {
        if (!Number.isFinite(Number(question.qNo))) continue;

        const key = getQuestionKey(question.qNo, question.subPart);
        const existing = map.get(key);

        if (!existing) {
            map.set(key, question);
            continue;
        }

        const currentConfidence = Number(question.confidence) || 0;
        const existingConfidence = Number(existing.confidence) || 0;

        if (currentConfidence > existingConfidence) {
            map.set(key, question);
        }
    }

    return Array.from(map.values()).sort((a, b) => {
        const ay = a.region?.y1 ?? a.questionNumberBox?.y ?? 0;
        const by = b.region?.y1 ?? b.questionNumberBox?.y ?? 0;
        return ay - by;
    });
}

function buildRegions(questions, pageWidth, pageHeight, exam, previousPageContext) {
    const sorted = [...questions].sort((a, b) => {
        const ay = a.region?.y1 ?? a.questionNumberBox?.y ?? 0;
        const by = b.region?.y1 ?? b.questionNumberBox?.y ?? 0;
        return ay - by;
    });

    const regions = [];
    const previousQNo = previousPageContext.activeQNo;
    const previousSubPart = previousPageContext.lastSubPart;

    if (sorted.length === 0) {
        if (!previousQNo) return [];

        const maxMarks = getMaxMarks(exam, previousQNo);

        return [
            {
                qNo: String(previousQNo),
                ...(previousSubPart ? { subPart: previousSubPart } : {}),
                yTop: 0,
                yBottom: pageHeight,
                confidence: 0.5,
                detectionMethod: "gemini",
                ...(maxMarks !== undefined ? { maxMarks } : {}),
                reason: "Continued from previous page",
                verifiedReason: null,
                reasonVerified: false,
                region: {
                    x1: 0,
                    y1: 0,
                    x2: pageWidth,
                    y2: pageHeight,
                    width: pageWidth,
                    height: pageHeight,
                },
            },
        ];
    }

    for (let index = 0; index < sorted.length; index++) {
        const current = sorted[index];
        const next = sorted[index + 1];

        const currentY = current.region?.y1 ?? current.questionNumberBox?.y ?? 0;
        const nextY = next?.region?.y1 ?? next?.questionNumberBox?.y ?? pageHeight;

        const yTop = Math.max(0, Math.floor(currentY - 45));
        let yBottom = Math.min(pageHeight, Math.floor(nextY - 1));

        if (yBottom <= yTop) {
            yBottom = Math.min(pageHeight, yTop + 100);
        }

        const qNo = Number(current.qNo);
        const maxMarks = getMaxMarks(exam, qNo);

        const region = {
            qNo: String(qNo),
            ...(normalizeSubPart(current.subPart)
                ? { subPart: normalizeSubPart(current.subPart) }
                : {}),
            yTop,
            yBottom,
            confidence: Number(current.confidence) || 0,
            detectionMethod: "gemini",
            ...(maxMarks !== undefined ? { maxMarks } : {}),
            reason: current.reason || "",
            verifiedReason: current.verifiedReason ?? null,
            reasonVerified: current.reasonVerified ?? false,
            ...(current.questionNumberBox ? { questionNumberBox: current.questionNumberBox } : {}),
            ...(current.geminiDetection ? { geminiDetection: current.geminiDetection } : {}),
            ...(current.region
                ? {
                    region: {
                        ...current.region,
                        x1: Math.max(0, Math.min(pageWidth, current.region.x1)),
                        y1: Math.max(0, Math.min(pageHeight, current.region.y1)),
                        x2: Math.max(0, Math.min(pageWidth, current.region.x2)),
                        y2: Math.max(0, Math.min(pageHeight, current.region.y2)),
                    },
                }
                : {
                    region: {
                        x1: 0,
                        y1: yTop,
                        x2: pageWidth,
                        y2: yBottom,
                        width: pageWidth,
                        height: yBottom - yTop,
                    },
                }),
        };

        regions.push(region);
    }

    // Top area continuation from previous page
    if (previousQNo && sorted.length > 0) {
        const firstQuestion = sorted[0];
        const firstY =
            firstQuestion.region?.y1 ?? firstQuestion.questionNumberBox?.y ?? 0;
        const carryBottom = Math.max(0, Math.floor(firstY - 46));

        if (carryBottom > 0) {
            const maxMarks = getMaxMarks(exam, previousQNo);

            regions.unshift({
                qNo: String(previousQNo),
                ...(previousSubPart ? { subPart: previousSubPart } : {}),
                yTop: 0,
                yBottom: carryBottom,
                confidence: 0.5,
                detectionMethod: "gemini",
                ...(maxMarks !== undefined ? { maxMarks } : {}),
                reason: "Answer continuation from previous page",
                verifiedReason: null,
                reasonVerified: false,
                region: {
                    x1: 0,
                    y1: 0,
                    x2: pageWidth,
                    y2: carryBottom,
                    width: pageWidth,
                    height: carryBottom,
                },
            });
        }
    }

    return regions;
}

// ============================================================================
// RUN DETECTOR (same as aapka code)
// ============================================================================

async function runQuestionDetector(imagePath, outputDir, pageContext) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(DETECTOR_SCRIPT)) {
            return reject(new Error(`Question detector not found: ${DETECTOR_SCRIPT}`));
        }

        fs.mkdirSync(outputDir, { recursive: true });

        console.log(`Running Gemini question detector on: ${imagePath}`);
        console.log(`Page context:`, pageContext);

        const child = spawn(
            process.execPath,
            [DETECTOR_SCRIPT, imagePath, outputDir, JSON.stringify(pageContext)],
            {
                cwd: process.cwd(),
                env: process.env,
                shell: false,
            }
        );

        let stdout = "";
        let stderr = "";

        child.stdout.on("data", (data) => {
            const text = data.toString();
            stdout += text;
            console.log(`[Detector] ${text.trim()}`);
        });

        child.stderr.on("data", (data) => {
            const text = data.toString();
            stderr += text;
            console.error(`[Detector Error] ${text.trim()}`);
        });

        child.on("error", reject);

        child.on("close", (code) => {
            if (code !== 0) {
                return reject(
                    new Error(`Gemini detector failed with code ${code}\n${stderr}`)
                );
            }

            const resultPath = path.join(outputDir, "question-detection-result.json");

            if (!fs.existsSync(resultPath)) {
                return reject(new Error(`Detector result file not found: ${resultPath}`));
            }

            try {
                const raw = fs.readFileSync(resultPath, "utf8");
                const result = JSON.parse(raw);

                if (!result || !Array.isArray(result.questions)) {
                    return reject(new Error("Invalid question detector result"));
                }

                resolve(result);
            } catch (error) {
                reject(
                    new Error(
                        `Unable to parse detector result: ${error instanceof Error ? error.message : String(error)
                        }`
                    )
                );
            }
        });
    });
}

async function getImageMetadata(imagePath) {
    const sharpModule = await import("sharp");
    const sharp = sharpModule.default;
    const metadata = await sharp(imagePath).metadata();

    if (!metadata.width || !metadata.height) {
        throw new Error(`Unable to determine image dimensions: ${imagePath}`);
    }

    return { width: metadata.width, height: metadata.height };
}

function findRenderedPage(pdfId, pageNumber) {
    const renderedDir = path.join(PROCESSING_ROOT, String(pdfId), "rendered");

    if (!fs.existsSync(renderedDir)) {
        throw new Error(
            `Rendered directory not found: ${renderedDir}\n` +
            `Pehle poori PDF process karke rendered pages generate karo, ya phir PDF render step add karo.`
        );
    }

    const files = fs
        .readdirSync(renderedDir)
        .filter((f) => {
            const lower = f.toLowerCase();
            return lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg");
        })
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    // Common patterns: page-0001.png, page_1.png, 1.png, page1.png etc.
    const targetIndex = pageNumber - 1; // 0-based

    if (targetIndex < 0 || targetIndex >= files.length) {
        throw new Error(
            `Page ${pageNumber} not found. Total rendered pages: ${files.length}\n` +
            `Available: ${files.join(", ")}`
        );
    }

    return path.join(renderedDir, files[targetIndex]);
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
    const pdfId = process.argv[2];
    const pageNumber = Number(process.argv[3]);

    if (!pdfId || !Number.isInteger(pageNumber) || pageNumber < 1) {
        console.error("Usage: node reprocessSinglePage.mjs <pdfId> <pageNumber>");
        console.error("Example: node reprocessSinglePage.mjs 6b0e96fd3c8403927e54cc44 4");
        process.exit(1);
    }

    console.log("========================================");
    console.log(`Reprocessing ONLY page ${pageNumber}`);
    console.log(`pdfId: ${pdfId}`);
    console.log("========================================");

    // 1. Connect Mongo
    await mongoose.connect(MONGO_URI);
    console.log("MongoDB connected");

    // 2. Load CoordinateMap
    const coordinateMap = await CoordinateMap.findOne({ pdfId });

    if (!coordinateMap) {
        throw new Error(`CoordinateMap not found for pdfId: ${pdfId}`);
    }

    console.log(`Found CoordinateMap: ${coordinateMap._id}`);
    console.log(`Current pages in DB: ${coordinateMap.pages?.length || 0}`);

    // 3. Load Exam (for maxMarks)
    const exam = await Exam.findById(coordinateMap.examId);
    if (!exam) {
        console.warn(`Exam not found: ${coordinateMap.examId} (maxMarks may be missing)`);
    }

    // 4. Previous page context (page 3 se)
    let previousPageContext = {
        activeQNo: null,
        lastSubPart: null,
    };

    // Try from existing CoordinateMap page (pageNumber - 1)
    const prevPageInDb = coordinateMap.pages?.find(
        (p) => p.pageNumber === pageNumber - 1
    );

    if (prevPageInDb?.regions?.length) {
        // Last region of previous page se context lo
        const lastRegion = prevPageInDb.regions[prevPageInDb.regions.length - 1];
        previousPageContext.activeQNo = Number(lastRegion.qNo) || null;
        previousPageContext.lastSubPart = lastRegion.subPart || null;
    } else if (prevPageInDb?.previousPageContext) {
        // Agar previousPageContext store kiya hota
        previousPageContext = { ...prevPageInDb.previousPageContext };
    }

    // Agar page 4 ke liye already previousPageContext store hai to usko prefer karo
    const currentPageInDb = coordinateMap.pages?.find(
        (p) => p.pageNumber === pageNumber
    );
    if (currentPageInDb?.previousPageContext) {
        previousPageContext = {
            activeQNo: currentPageInDb.previousPageContext.activeQNo ?? null,
            lastSubPart: currentPageInDb.previousPageContext.lastSubPart ?? null,
        };
    }

    console.log("Previous page context used:", previousPageContext);

    // 5. Find rendered image for this page
    const imagePath = findRenderedPage(pdfId, pageNumber);
    console.log(`Using image: ${imagePath}`);

    const { width: pageWidth, height: pageHeight } = await getImageMetadata(imagePath);
    console.log(`Page size: ${pageWidth}x${pageHeight}`);

    // 6. Detector output dir
    const detectorRoot = path.join(PROCESSING_ROOT, String(pdfId), "detector");
    const pageDetectorDir = path.join(
        detectorRoot,
        `page-${String(pageNumber).padStart(4, "0")}-reprocess`
    );

    // 7. Run detector
    const detectorResult = await runQuestionDetector(
        imagePath,
        pageDetectorDir,
        previousPageContext
    );

    console.log(`Raw Gemini detections: ${detectorResult.questions.length}`);

    // 8. Map coordinates back + dedupe
    const mappedQuestions = detectorResult.questions.map((q) =>
        mapDetectorToOriginalCoordinates(q, detectorResult)
    );

    const questions = deduplicateQuestions(mappedQuestions);
    console.log(`Unique detections: ${questions.length}`);

    for (const q of questions) {
        console.log(
            `  Q${q.qNo}${q.subPart ? `(${q.subPart})` : ""} conf=${q.confidence ?? 0}`
        );
    }

    // 9. Build regions
    const regions = buildRegions(
        questions,
        pageWidth,
        pageHeight,
        exam,
        previousPageContext
    );

    console.log(`Regions created: ${regions.length}`);

    // 10. Update only this page in CoordinateMap
    const newPageData = {
        pageNumber,
        width: pageWidth,
        height: pageHeight,
        regions,
        previousPageContext,
    };

    // Remove old page entry if exists, then push new one
    const pages = Array.isArray(coordinateMap.pages) ? [...coordinateMap.pages] : [];
    const existingIndex = pages.findIndex((p) => p.pageNumber === pageNumber);

    if (existingIndex >= 0) {
        pages[existingIndex] = newPageData;
        console.log(`Replaced existing page ${pageNumber} entry`);
    } else {
        pages.push(newPageData);
        pages.sort((a, b) => a.pageNumber - b.pageNumber);
        console.log(`Added new page ${pageNumber} entry`);
    }

    coordinateMap.pages = pages;
    coordinateMap.version = (coordinateMap.version || 0) + 1;
    await coordinateMap.save();

    console.log("========================================");
    console.log("SUCCESS – only page updated");
    console.log(`pdfId       : ${pdfId}`);
    console.log(`pageNumber  : ${pageNumber}`);
    console.log(`regions     : ${regions.length}`);
    console.log(`version     : ${coordinateMap.version}`);
    console.log(`CoordinateMap: ${coordinateMap._id}`);
    console.log("========================================");

    // Optional: print final regions
    console.log("\nFinal regions for this page:");
    console.log(JSON.stringify(regions, null, 2));

    await mongoose.disconnect();
}

main().catch(async (err) => {
    console.error("\nFAILED:", err.message || err);
    try {
        await mongoose.disconnect();
    } catch { }
    process.exit(1);
});
