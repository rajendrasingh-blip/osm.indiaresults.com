
import mongoose from "mongoose";

import { StudentAnswerSheet } from "../models/StudentAnswerSheet";
import { AnswerSheetImportBatch } from "../models/AnswerSheetImportBatch";

type BatchResult = "completed" | "failed";

export async function updateBatchResult(
    answerSheetId: string,
    importBatchId: string,
    result: BatchResult,
    errorMessage?: string
) {
    const session = await mongoose.startSession();

    try {
        await session.withTransaction(async () => {

            const update: any = {
                batchResultStatus: result,
            };

            if (result === "failed") {
                update.processingStatus = "failed";
                update.processingError = errorMessage;
            }

            // Idempotency: same sheet cannot be counted twice.
            const answerSheet =
                await StudentAnswerSheet.findOneAndUpdate(
                    {
                        _id: answerSheetId,
                        importBatchId,
                        batchResultStatus: "pending",
                    },
                    { $set: update },
                    {
                        new: true,
                        session,
                    }
                );

            if (!answerSheet) return;

            // Update batch counter
            const counter =
                result === "completed"
                    ? { processedSheets: 1 }
                    : { failedSheets: 1 };

            const batch =
                await AnswerSheetImportBatch.findByIdAndUpdate(
                    importBatchId,
                    { $inc: counter },
                    {
                        new: true,
                        session,
                    }
                );

            if (!batch) {
                throw new Error(
                    `Import batch not found: ${importBatchId}`
                );
            }

            // Do not finalize while PDF fetching is still running.
            if (batch.status === "fetching") {
                return;
            }

            const terminalSheets =
                batch.processedSheets +
                batch.failedSheets;

            const allQueuedSheetsFinished =
                terminalSheets >= batch.queuedSheets;

            if (allQueuedSheetsFinished) {

                batch.status =
                    batch.failedSheets > 0 ||
                    (batch.fetchFailedSheets || 0) > 0
                        ? "completed_with_errors"
                        : "completed";

                batch.completedAt = new Date();

            } else {
                batch.status = "processing";
            }

            await batch.save({ session });
        });

    } finally {
        await session.endSession();
    }
}
