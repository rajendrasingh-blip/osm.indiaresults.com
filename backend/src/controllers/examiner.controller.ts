import fs from "fs";
import { Request, Response } from "express";
import { StudentAnswerSheet } from "../models/StudentAnswerSheet";
import { CoordinateMap } from "../models/CoordinateMap";
import { Exam } from "../models/Exam";
import AwardedMark from "../models/AwardedMark";
import mongoose from "mongoose";

export const getExaminerAnswerSheet = async (
  req: Request,
  res: Response
) => {
  try {
    const { answerSheetId } = req.params;

    if (!answerSheetId) {
      return res.status(400).json({
        success: false,
        message: "answerSheetId is required",
      });
    }

    const answerSheet =
      await StudentAnswerSheet.findById(
        answerSheetId
      ).lean();

    if (!answerSheet) {
      return res.status(404).json({
        success: false,
        message: "Answer sheet not found",
      });
    }

    const coordinateMap =
      await CoordinateMap.findOne({
        pdfId: answerSheet.pdfId,
      }).lean();

    if (!coordinateMap) {
      return res.status(404).json({
        success: false,
        message:
          "Coordinate map not found. PDF may still be processing.",
      });
    }

    const exam =
      await Exam.findById(
        answerSheet.examId
      ).lean();

    if (!exam) {
      return res.status(404).json({
        success: false,
        message: "Exam not found",
      });
    }

    return res.status(200).json({
      success: true,

      answerSheet: {
        id: answerSheet._id,
        examId: answerSheet.examId,

        pdfId: answerSheet.pdfId,
        originalFileName:
          answerSheet.originalFileName,
        board: answerSheet.board,
        className: answerSheet.className,
        subject: answerSheet.subject,
        totalPages:
          answerSheet.totalPages,

        processingStatus:
          answerSheet.processingStatus,

        processingProgress:
          answerSheet.processingProgress,
      },

      exam: {
        id: exam._id,
        name: exam.name,
        subject: exam.subjects,

      },

      coordinateMap: {
        id: coordinateMap._id,
        pdfId: coordinateMap.pdfId,
        pages: coordinateMap.pages,
        version: coordinateMap.version,
      },
    });
  } catch (error) {
    console.error(
      "getExaminerAnswerSheet error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to load examiner answer sheet",
    });
  }
};



export const saveExaminerMark = async (
  req: Request,
  res: Response
) => {
  try {
    const {
      answerSheetId,
      pageNumber,
      qNo,
      subPart,
      awardedMarks,
      maxMarks,
      x,
      y,
    } = req.body;

    // Required validation
    if (
      !answerSheetId ||
      pageNumber === undefined ||
      !qNo ||
      awardedMarks === undefined ||
      maxMarks === undefined
    ) {
      return res.status(400).json({
        success: false,
        message:
          "answerSheetId, pageNumber, qNo, awardedMarks and maxMarks are required",
      });
    }

    // Validate answer sheet ID
    if (!mongoose.Types.ObjectId.isValid(answerSheetId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid answerSheetId",
      });
    }

    const answerSheet =
      await StudentAnswerSheet.findById(answerSheetId);

    if (!answerSheet) {
      return res.status(404).json({
        success: false,
        message: "Answer sheet not found",
      });
    }

    // Validate page number
    const page = Number(pageNumber);

    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid page number",
      });
    }

    const normalizedQNo = String(qNo).trim();

    const normalizedSubPart = String(
      subPart ?? "main"
    ).trim().toLowerCase() || "main";

    const marks = Number(awardedMarks);
    const maximumMarks = Number(maxMarks);

    // Validate marks
    if (
      !Number.isFinite(maximumMarks) ||
      maximumMarks < 0 ||
      !Number.isFinite(marks) ||
      marks < 0 ||
      marks > maximumMarks
    ) {
      return res.status(400).json({
        success: false,
        message: `Awarded marks must be between 0 and ${maximumMarks}`,
      });
    }

    // Check coordinate map
    const coordinateMap =
      await CoordinateMap.findOne({
        pdfId: answerSheet.pdfId,
      }).lean();

    if (!coordinateMap) {
      return res.status(404).json({
        success: false,
        message: "Coordinate map not found",
      });
    }

    const pageData = coordinateMap.pages.find(
      (p) => p.pageNumber === page
    );

    if (!pageData) {
      return res.status(404).json({
        success: false,
        message: "Page not found",
      });
    }

    // Generate a safe unique question key
    const markKey = "m_" + Buffer.from(
      `${page}_${normalizedQNo}_${normalizedSubPart}`
    ).toString("base64url");

    // Update individual question fields
    const updateFields: Record<string, any> = {
      [`marks.${markKey}.pageNumber`]: page,
      [`marks.${markKey}.qNo`]: normalizedQNo,
      [`marks.${markKey}.subPart`]: normalizedSubPart,
      [`marks.${markKey}.maxMarks`]: maximumMarks,
      [`marks.${markKey}.awardedMarks`]: marks,
    };

    if (x !== undefined) {
      updateFields[`marks.${markKey}.x`] = Number(x);
    }

    if (y !== undefined) {
      updateFields[`marks.${markKey}.y`] = Number(y);
    }

    const saved = await AwardedMark.findOneAndUpdate(
      {
        answerSheetId: answerSheet._id,
      },
      {
        $set: {
          examId: answerSheet.examId,
          ...updateFields,
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
        runValidators: true,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Marks saved successfully",
      mark: saved,
    });

  } catch (error) {
    console.error(
      "saveExaminerMark error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to save examiner marks",
    });
  }
};


export const getAnswerSheetPdf = async (
  req: Request,
  res: Response
) => {
  try {
    const { answerSheetId } = req.params;

    const answerSheet =
      await StudentAnswerSheet.findById(
        answerSheetId
      );

    if (!answerSheet) {
      return res.status(404).json({
        success: false,
        message: "Answer sheet not found",
      });
    }

    const pdfPath = answerSheet.filePath;

    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        success: false,
        message: "PDF file not found",
      });
    }

    res.setHeader(
      "Content-Type",
      "application/pdf"
    );

    res.setHeader(
      "Content-Disposition",
      "inline"
    );

    return fs.createReadStream(
      pdfPath
    ).pipe(res);
  } catch (error) {
    console.error(
      "getAnswerSheetPdf error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to load PDF",
    });
  }
};

export const getAllAnswerSheetPdf = async (
  req: Request,
  res: Response
) => {
  try {
    const answerSheet =
      await StudentAnswerSheet.find().sort({ createdAt: -1 })

    if (!answerSheet) {
      return res.status(404).json({
        success: false,
        message: "Answer sheet not found",
      });
    }
    res.status(200).json({
      success: true,
      message: "Answer sheet data found successfully",
      data: answerSheet
    })
  }
  catch (error) {
    console.log("failed to fetch answer sheet data", error);
    res.status(500).json({
      success: false,
      message: "failed to fetch answer sheet data",
    });
  }
}

export const getAnsweredQuestionData = async (
  req: Request,
  res: Response
) => {
  try {
    const { answerSheetId } = req.query;

    if (!answerSheetId) {
      return res.status(400).json({
        success: false,
        message: "answerSheetId is required",
      });
    }

    if (
      typeof answerSheetId !== "string" ||
      !mongoose.Types.ObjectId.isValid(answerSheetId)
    ) {

      return res.status(400).json({
        success: false,
        message: "Invalid answerSheetId",
      });
    }

    const saved = await AwardedMark.find({
      answerSheetId: new mongoose.Types.ObjectId(answerSheetId)
    }).sort({
      pageNumber: 1,
      qNo: 1,
    });

    return res.status(200).json({
      success: true,
      data: saved,
    });

  } catch (error) {
    console.error(
      "Failed to fetch answered data:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch answered data",
    });
  }
};
