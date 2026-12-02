
import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IMark {
  pageNumber: number;
  qNo: string;
  subPart: string;
  maxMarks: number;
  awardedMarks: number;
  x?: number;
  y?: number;
}

export interface IAwardedMark extends Document {
  answerSheetId: mongoose.Types.ObjectId;
  examId: mongoose.Types.ObjectId;

  marks: Map<string, IMark>;

  createdAt: Date;
  updatedAt: Date;
}

const markSchema = new Schema<IMark>(
  {
    pageNumber: {
      type: Number,
      required: true,
    },

    qNo: {
      type: String,
      required: true,
    },

    subPart: {
      type: String,
      default: "main",
    },

    maxMarks: {
      type: Number,
      required: true,
    },

    awardedMarks: {
      type: Number,
      required: true,
    },

    x: Number,
    y: Number,
  },
  { _id: false }
);

const AwardedMarkSchema =
  new Schema<IAwardedMark>(
    {
      answerSheetId: {
        type: Schema.Types.ObjectId,
        ref: "StudentAnswerSheet",
        required: true,
        unique: true,
      },

      examId: {
        type: Schema.Types.ObjectId,
        ref: "Exam",
        required: true,
      },

      marks: {
        type: Map,
        of: markSchema,
        default: () => new Map(),
      },
    },
    {
      timestamps: true,
    }
  );

export default mongoose.model<IAwardedMark>(
  "AwardedMark",
  AwardedMarkSchema
);
