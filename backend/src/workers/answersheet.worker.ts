
import {
    Worker,
    Job,
} from "bullmq";

import { redisConnection } from "../config/redis";
import { ANSWER_SHEET_QUEUE } from "../queues/answerSheet.queue";
import { processAnswerSheet } from "../services/processing/answerSheetProcessor";
import { updateBatchResult } from "../services/answerSheetBatch.service";
import { connectDatabase } from "../config/db";

interface AnswerSheetJob {
    answerSheetId: string;
    pdfId: string;
    examId: string;
    board: string;
    className: string;
    subject: string;
    importBatchId?: string;
}

async function updateBatchWithRetry(
    answerSheetId: string,
    importBatchId: string,
    result: "completed" | "failed",
    errorMessage?: string
) {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            await updateBatchResult(
                answerSheetId,
                importBatchId,
                result,
                errorMessage
            );
            return;
        } catch (error) {
            lastError = error;

            console.error(
                `Batch update attempt ${attempt}/3 failed:`,
                error
            );

            if (attempt < 3) {
                await new Promise(resolve =>
                    setTimeout(resolve, 1000)
                );
            }
        }
    }

    // PDF processing should not run again only because
    // batch counter update failed.
    console.error(
        "Batch result update failed after 3 attempts:",
        lastError
    );
}

async function startWorker() {
    await connectDatabase();

    console.log("MongoDB connected");

    const worker = new Worker<AnswerSheetJob>(
        ANSWER_SHEET_QUEUE,
        async (job: Job<AnswerSheetJob>) => {
            const {
                answerSheetId,
                importBatchId,
            } = job.data;

            // 1. Process PDF
            try {
                await processAnswerSheet(answerSheetId, job);
            } catch (error) {
                const maxAttempts = job.opts.attempts ?? 1;

                const isFinalAttempt =
                    job.attemptsMade + 1 >= maxAttempts;

                // 2. Count failure only after final retry
                if (importBatchId && isFinalAttempt) {
                    await updateBatchWithRetry(
                        answerSheetId,
                        importBatchId,
                        "failed",
                        error instanceof Error
                            ? error.message
                            : String(error)
                    );
                }

                throw error;
            }

            // 3. Processing successful
            if (importBatchId) {
                await updateBatchWithRetry(
                    answerSheetId,
                    importBatchId,
                    "completed"
                );
            }

            return { success: true };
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
        console.log(`Job completed: ${job.id}`);
    });

    worker.on("failed", (job, error) => {
        console.error(
            `Job failed: ${job?.id}`,
            error
        );
    });

    worker.on("error", (error) => {
        console.error("Worker error:", error);
    });

    console.log("Answer sheet worker started");
}

startWorker().catch((error) => {
    console.error("Worker startup failed:", error);
    process.exit(1);
});
