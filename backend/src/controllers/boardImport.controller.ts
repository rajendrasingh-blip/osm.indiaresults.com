
import { Request, Response } from "express";
import mongoose from "mongoose";

import { AnswerSheetImportBatch } from "../models/AnswerSheetImportBatch";
import { boardImportQueue } from "../queues/boardImport.queue";

export const importBoardAnswerSheets = async (
    req: Request,
    res: Response
) => {
    try {
        const {
            examId,
            board,
            className,
            subject,
            stream,
            startNumber,
            endNumber,
        } = req.body;

        // Validation
        if (
            !examId ||
            !mongoose.Types.ObjectId.isValid(examId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid examId is required",
            });
        }

        if (!["UP", "PSEB", "RBSE"].includes(board)) {
            return res.status(400).json({
                success: false,
                message: "Invalid board",
            });
        }

        if (!className || !subject) {
            return res.status(400).json({
                success: false,
                message: "Class and subject are required",
            });
        }

        const start = Number(startNumber);
        const end = Number(endNumber);

        if (
            !Number.isInteger(start) ||
            !Number.isInteger(end) ||
            start <= 0 ||
            end < start
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid PDF number range",
            });
        }

        const totalSheets = end - start + 1;

        if (totalSheets > 5000) {
            return res.status(400).json({
                success: false,
                message: "Maximum 5000 PDFs allowed per batch",
            });
        }

        // Create import batch
        const batch = await AnswerSheetImportBatch.create({
            examId,
            board,
            className,
            subject,
            stream,
            startNumber: start,
            endNumber: end,
            totalSheets,
            status: "created",
        });

        try {
            // Add orchestration job
            await boardImportQueue.add(
                "import-board-answer-sheets",
                {
                    importBatchId: batch._id.toString(),
                    examId,
                    board,
                    className,
                    subject,
                    stream,
                    startNumber: start,
                    endNumber: end,
                },
                {
                    jobId: `board-import-${batch._id}`,
                }
            );
        } catch (queueError) {
            await AnswerSheetImportBatch.findByIdAndUpdate(
                batch._id,
                {
                    $set: {
                        status: "failed",
                        lastError: "Failed to add import job to queue",
                        completedAt: new Date(),
                    },
                }
            );

            throw queueError;
        }

        return res.status(202).json({
            success: true,
            message: "Board PDF import started",
            data: {
                importBatchId: batch._id,
                totalSheets,
                startNumber: start,
                endNumber: end,
                status: "created",
            },
        });

    } catch (error) {
        console.error("importBoardAnswerSheets error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to start board PDF import",
        });
    }
};
