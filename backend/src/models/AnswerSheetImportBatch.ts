
import mongoose, { Schema, Document } from "mongoose";

export type ImportBatchStatus =
    | "created"
    | "fetching"
    | "queued"
    | "processing"
    | "completed"
    | "completed_with_errors"
    | "failed"
    | "cancelled";

export interface IAnswerSheetImportBatch extends Document {
    examId: mongoose.Types.ObjectId;
    board: string;
    className: string;
    stream?: string;
    subject: string;
    startNumber: number;
    endNumber: number;
    status: ImportBatchStatus;

    totalSheets: number;
    fetchedSheets: number;
    queuedSheets: number;
    processedSheets: number;
    failedSheets: number;
    fetchFailedSheets: number;
    skippedSheets: number;
    createdBy?: mongoose.Types.ObjectId;

    startedAt?: Date;
    completedAt?: Date;
    lastError?: string;

    createdAt: Date;
    updatedAt: Date;
}

const AnswerSheetImportBatchSchema =
    new Schema<IAnswerSheetImportBatch>(
        {
            examId: {
                type: Schema.Types.ObjectId,
                ref: "Exam",
                required: true,
                index: true,
            },

            board: {
                type: String,
                required: true,
                enum: ["UP", "PSEB", "RBSE"],
            },

            className: {
                type: String,
                required: true,
            },

            stream: {
                type: String,
                default: null,
            },

            subject: {
                type: String,
                required: true,
            },

            startNumber: {
                type: Number,
                required: true,
            },

            endNumber: {
                type: Number,
                required: true,
            },

            status: {
                type: String,
                enum: [
                    "created",
                    "fetching",
                    "queued",
                    "processing",
                    "completed",
                    "completed_with_errors",
                    "failed",
                    "cancelled",
                ],
                default: "created",
                index: true,
            },

            totalSheets: {
                type: Number,
                default: 0,
            },

            fetchedSheets: {
                type: Number,
                default: 0,
            },

            queuedSheets: {
                type: Number,
                default: 0,
            },

            processedSheets: {
                type: Number,
                default: 0,
            },

            failedSheets: {
                type: Number,
                default: 0,
            },
            fetchFailedSheets: {
                type: Number,
                default: 0,
            },
            skippedSheets: {
                type: Number,
                default: 0,
            },
            createdBy: {
                type: Schema.Types.ObjectId,
                ref: "User",
            },

            startedAt: Date,
            completedAt: Date,
            lastError: String,
        },
        {
            timestamps: true,
        }
    );

AnswerSheetImportBatchSchema.index({
    examId: 1,
    board: 1,
    className: 1,
    subject: 1,
    createdAt: -1,
});

export const AnswerSheetImportBatch =
    mongoose.model<IAnswerSheetImportBatch>(
        "AnswerSheetImportBatch",
        AnswerSheetImportBatchSchema
    );
