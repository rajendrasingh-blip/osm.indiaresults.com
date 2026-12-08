import { Router } from "express";
import { assignAnswerSheets, getTeacherAssignedSheets, getTeacherAssignmentSummary } from "../controllers/headExaminer.controller";


const router = Router();

router.post("/assign-sheets", assignAnswerSheets);
router.get("/assign-sheets/:teacherId", getTeacherAssignedSheets);
router.get("/assign-summary", getTeacherAssignmentSummary);


export default router;
