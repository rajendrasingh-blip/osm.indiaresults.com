
import { Queue } from "bullmq";
import { redisConnection } from "../config/redis";

export const BOARD_IMPORT_QUEUE = "import-board-answer-sheets";

export interface BoardImportJob {
    importBatchId: string;
    examId: string;
    board: string;
    className: string;
    subject: string;
    stream?: string;
    startNumber: number;
    endNumber: number;
}

export const boardImportQueue = new Queue<BoardImportJob>(
    BOARD_IMPORT_QUEUE,
    {
        connection: redisConnection,

        defaultJobOptions: {
            // Individual PDF errors are handled inside the worker.
            attempts: 1,

            removeOnComplete: {
                age: 24 * 60 * 60,
                count: 1000,
            },

            removeOnFail: {
                age: 7 * 24 * 60 * 60,
            },
        },
    }
);
