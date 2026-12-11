
import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import mongoose from "mongoose";

import { StudentAnswerSheet } from "../models/StudentAnswerSheet";
import { answerSheetQueue } from "../queues/answerSheet.queue";

interface ProcessAnswerSheetInput {
    buffer: Buffer;
    originalFileName: string;

    examId: string;
    board: string;
    className: string;
    subject: string;
    stream?: string;

    source?: "MANUAL" | "BOARD_API";
    boardSheetId?: string;
    importBatchId?: mongoose.Types.ObjectId | string;
}

export async function processAnswerSheetUpload(
    data: ProcessAnswerSheetInput
) {
    const {
        buffer,
        originalFileName,
        examId,
        board,
        className,
        subject,
        stream,
        source = "MANUAL",
        boardSheetId,
        importBatchId,
    } = data;

    const pdfId = crypto.randomUUID();

    const uploadDir = path.join(
        process.cwd(),
        "storage",
        "answer-sheets",
        examId
    );

    await fs.mkdir(uploadDir, { recursive: true });

    const filePath = path.join(uploadDir, `${pdfId}.pdf`);

    let answerSheet: any;

    try {
        // 1. Save PDF
        await fs.writeFile(filePath, buffer);

        // 2. Create database record
        answerSheet = await StudentAnswerSheet.create({
            examId,
            board,
            className,
            stream: stream || undefined,
            subject,

            pdfId,
            originalFileName,
            filePath,

            source,
            boardSheetId,
            importBatchId,

            processingStatus: "uploaded",
            processingProgress: 0,
        });

        // 3. Add existing processing queue job
        await answerSheetQueue.add(
            "process-answer-sheet",
            {
                answerSheetId: answerSheet._id.toString(),
                pdfId,
                examId,
                board,
                className,
                subject,
                importBatchId: importBatchId?.toString(),
            },
            {
                jobId: pdfId,
            }
        );

        return {
            success: true,
            pdfId,
            answerSheetId: answerSheet._id,
            originalFileName,
            processingStatus: "processing",
            processingProgress: 0,
        };

    } catch (error) {
        // Cleanup if upload or queue creation fails
        if (answerSheet?._id) {
            await StudentAnswerSheet.findByIdAndDelete(
                answerSheet._id
            ).catch(() => {});
        }

        await fs.unlink(filePath).catch(() => {});

        throw error;
    }
}
