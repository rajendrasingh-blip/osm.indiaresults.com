
import {
    Worker,
    Job,
} from "bullmq";

import { redisConnection } from "../config/redis";

import {
    BOARD_IMPORT_QUEUE,
    BoardImportJob,
} from "../queues/boardImport.queue";

import { AnswerSheetImportBatch } from "../models/AnswerSheetImportBatch";

import { StudentAnswerSheet } from "../models/StudentAnswerSheet";

import { processAnswerSheetUpload } from "../services/answerSheetUpload.service";

import { connectDatabase } from "../config/db";

const MAX_IMPORT_LIMIT = 5000;
const MAX_PDF_SIZE = 25 * 1024 * 1024;
const PDF_TIMEOUT = 30000;

// --------------------------------------------------
// Validate Import Range
// --------------------------------------------------

function validateImportRange(
    startNumber: number,
    endNumber: number
) {
    if (
        !Number.isInteger(startNumber) ||
        !Number.isInteger(endNumber)
    ) {
        throw new Error("Start and end numbers must be integers");
    }

    if (startNumber <= 0 || endNumber < startNumber) {
        throw new Error("Invalid PDF number range");
    }

    const total = endNumber - startNumber + 1;

    if (total > MAX_IMPORT_LIMIT) {
        throw new Error(
            `Maximum ${MAX_IMPORT_LIMIT} PDFs can be imported in one batch`
        );
    }

    return total;
}

// --------------------------------------------------
// Download PDF
// --------------------------------------------------

async function downloadBoardPdf(
    number: number
): Promise<Buffer> {

    const baseUrl = process.env.BOARD_PDF_BASE_URL;

    if (!baseUrl) {
        throw new Error("BOARD_PDF_BASE_URL is not configured");
    }

    const parsedBaseUrl = new URL(baseUrl);

    if (parsedBaseUrl.protocol !== "https:") {
        throw new Error("Board PDF URL must use HTTPS");
    }

    if (parsedBaseUrl.username || parsedBaseUrl.password) {
        throw new Error("Invalid board PDF base URL");
    }

    const normalizedBaseUrl = baseUrl.endsWith("/")
        ? baseUrl
        : `${baseUrl}/`;

    const pdfUrl = new URL(
        `${number}.pdf`,
        normalizedBaseUrl
    );

    const response = await fetch(pdfUrl, {
        method: "GET",
        signal: AbortSignal.timeout(PDF_TIMEOUT),
        redirect: "error",
    });

    if (!response.ok) {
        throw new Error(
            `PDF ${number} not found. HTTP ${response.status}`
        );
    }

    const contentLength = Number(
        response.headers.get("content-length") || 0
    );

    if (contentLength > MAX_PDF_SIZE) {
        throw new Error(`PDF ${number} exceeds size limit`);
    }

    if (!response.body) {
        throw new Error(`Empty response for PDF ${number}`);
    }

    const reader = response.body.getReader();

    const chunks: Uint8Array[] = [];
    let totalSize = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            totalSize += value.length;

            if (totalSize > MAX_PDF_SIZE) {
                await reader.cancel();
                throw new Error(`PDF ${number} exceeds size limit`);
            }

            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    const buffer = Buffer.concat(
        chunks.map(chunk => Buffer.from(chunk))
    );

    // Validate PDF signature
    if (
        buffer.length < 5 ||
        buffer.subarray(0, 5).toString() !== "%PDF-"
    ) {
        throw new Error(`Invalid PDF file: ${number}`);
    }

    return buffer;
}

// --------------------------------------------------
// Update Batch Counter
// --------------------------------------------------

async function incrementBatchCounter(
    batchId: string,
    counter: "fetchedSheets" | "queuedSheets" | "fetchFailedSheets"
) {
    await AnswerSheetImportBatch.findByIdAndUpdate(
        batchId,
        {
            $inc: {
                [counter]: 1,
            },
        }
    );
}

// --------------------------------------------------
// Main Worker
// --------------------------------------------------

async function startWorker() {

    await connectDatabase();

    console.log("MongoDB connected");

    const worker = new Worker<BoardImportJob>(
        BOARD_IMPORT_QUEUE,

        async (job: Job<BoardImportJob>) => {

            const {
                importBatchId,
                examId,
                board,
                className,
                subject,
                stream,
                startNumber,
                endNumber,
            } = job.data;

            const totalSheets = validateImportRange(
                startNumber,
                endNumber
            );

            const batch = await AnswerSheetImportBatch.findById(
                importBatchId
            );

            if (!batch) {
                throw new Error(
                    `Import batch not found: ${importBatchId}`
                );
            }

            await AnswerSheetImportBatch.findByIdAndUpdate(
                importBatchId,
                {
                    $set: {
                        status: "fetching",
                        totalSheets,
                        startedAt: new Date(),
                        lastError: null,
                    },
                }
            );

            let fetchedSheets = 0;
            let queuedSheets = 0;
            let failedSheets = 0;

            console.log(
                `Starting board import: ${startNumber} - ${endNumber}`
            );

            // Process PDFs sequentially
            for (
                let number = startNumber;
                number <= endNumber;
                number++
            ) {

                try {

                    console.log(
                        `Downloading PDF: ${number}`
                    );

                    // Skip if already imported for this exam.
                    const alreadyImported =
                        await StudentAnswerSheet.exists({
                            examId,
                            board,
                            boardSheetId: String(number),
                            source: "BOARD_API",
                        });

                    if (alreadyImported) {
                        console.log(
                            `PDF already imported, skipping: ${number}`
                        );

                        // Do not count an existing sheet again.
                        await job.updateProgress({
                            current: number - startNumber + 1,
                            total: totalSheets,
                        });

                        await AnswerSheetImportBatch.findByIdAndUpdate(
                            importBatchId,
                            {
                                $inc: {
                                    skippedSheets: 1,
                                },
                            }
                        );

                        continue;
                    }

                    // 1. Download PDF
                    const pdfBuffer = await downloadBoardPdf(number);

                    fetchedSheets++;

                    await incrementBatchCounter(
                        importBatchId,
                        "fetchedSheets"
                    );

                    // 2. Save PDF and enqueue existing processing job
                    await processAnswerSheetUpload({
                        buffer: pdfBuffer,
                        originalFileName: `${number}.pdf`,
                        examId,
                        board,
                        className,
                        subject,
                        stream,
                        source: "BOARD_API",
                        boardSheetId: String(number),
                        importBatchId,
                    });

                    queuedSheets++;

                    await incrementBatchCounter(
                        importBatchId,
                        "queuedSheets"
                    );

                    console.log(
                        `PDF queued successfully: ${number}`
                    );

                } catch (error) {

                    failedSheets++;

                    const errorMessage =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    console.error(
                        `PDF import failed: ${number}`,
                        errorMessage
                    );

                    await incrementBatchCounter(
                        importBatchId,
                        "fetchFailedSheets"
                    );

                    await AnswerSheetImportBatch.findByIdAndUpdate(
                        importBatchId,
                        {
                            $set: {
                                lastError:
                                    `PDF ${number}: ${errorMessage}`,
                            },
                        }
                    );
                }

                await job.updateProgress({
                    current: number - startNumber + 1,
                    total: totalSheets,
                    fetchedSheets,
                    queuedSheets,
                    failedSheets,
                });
            }

            // --------------------------------------------------
            // Fetching phase completed
            // --------------------------------------------------

            const latestBatch =
                await AnswerSheetImportBatch.findById(
                    importBatchId
                );

            if (!latestBatch) {
                throw new Error("Import batch disappeared");
            }

            const terminalSheets =
                latestBatch.processedSheets +
                latestBatch.failedSheets +
                latestBatch.skippedSheets;

            let finalStatus:
                | "processing"
                | "completed"
                | "completed_with_errors";

            if (terminalSheets >= latestBatch.totalSheets) {

                finalStatus =
                    latestBatch.failedSheets > 0
                        ? "completed_with_errors"
                        : "completed";

            } else if (latestBatch.queuedSheets > 0) {

                finalStatus = "processing";

            } else {

                finalStatus = "completed_with_errors";
            }

            await AnswerSheetImportBatch.findByIdAndUpdate(
                importBatchId,
                {
                    $set: {
                        status: finalStatus,
                        ...(finalStatus === "completed" ||
                            finalStatus === "completed_with_errors"
                            ? { completedAt: new Date() }
                            : {}),
                    },
                }
            );

            console.log(
                `Board import fetching completed: ${importBatchId}`,
                {
                    totalSheets,
                    fetchedSheets,
                    queuedSheets,
                    failedSheets,
                    status: finalStatus,
                }
            );

            return {
                success: true,
                totalSheets,
                fetchedSheets,
                queuedSheets,
                failedSheets,
                status: finalStatus,
            };
        },

        {
            connection: redisConnection,
            concurrency: 1,
            lockDuration: 300000,
            stalledInterval: 60000,
            maxStalledCount: 3,
        }
    );

    worker.on("completed", (job) => {
        console.log(
            `Board import job completed: ${job.id}`
        );
    });

    worker.on("failed", (job, error) => {
        console.error(
            `Board import job failed: ${job?.id}`,
            error
        );
    });

    worker.on("error", (error) => {
        console.error("Board import worker error:", error);
    });

    console.log("Board import worker started");
}

startWorker().catch((error) => {
    console.error(
        "Board import worker startup failed:",
        error
    );

    process.exit(1);
});
