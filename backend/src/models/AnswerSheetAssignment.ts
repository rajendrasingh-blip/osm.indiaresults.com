
import mongoose, { Schema } from "mongoose";

const AnswerSheetAssignmentSchema = new Schema(
    {
        answerSheetMapId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CoordinateMap",
            required: true,
            unique: true,
            index: true,
        },

        teacherId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        assignedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        assignedAt: {
            type: Date,
            default: Date.now,
        },

        status: {
            type: String,
            enum: ["assigned", "in_progress", "completed"],
            default: "assigned",
            index: true,
        },
        completedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

AnswerSheetAssignmentSchema.index({
    teacherId: 1,
    status: 1,
});

export default mongoose.model(
    "AnswerSheetAssignment",
    AnswerSheetAssignmentSchema
);
