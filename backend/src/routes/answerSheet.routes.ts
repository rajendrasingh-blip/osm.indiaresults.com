import { Router } from "express";
import multer from "multer";

import {
  getAllAnswerSheets,
  getAllMapedAnswerSheets,
  uploadStudentAnswerSheet,
} from "../controllers/answerSheet.controller";
import { getAllAnswerSheetPdf, getAnsweredQuestionData, getAnswerSheetPdf, getExaminerAnswerSheet, saveExaminerMark } from "../controllers/examiner.controller";
import { importBoardAnswerSheets } from "../controllers/boardImport.controller";
const router = Router();

router.get("/all", getAllAnswerSheets);
router.get("/allMapedAnswerSheet", getAllMapedAnswerSheets);
router.get("/allPdf", getAllAnswerSheetPdf);


// router.get("/mapped-pdf", getAllReadyStatusAnswerSheetPdfIds);
router.post(
  "/mark",
  saveExaminerMark
);

router.get("/allMark", getAnsweredQuestionData);


const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize:
      100 * 1024 * 1024,
  },
});

router.post(
  "/upload",
  upload.single("file"),
  uploadStudentAnswerSheet
);

router.post("/board-import",importBoardAnswerSheets);

router.get("/:answerSheetId", getExaminerAnswerSheet);
router.get("/:answerSheetId/pdf", getAnswerSheetPdf);

export default router;