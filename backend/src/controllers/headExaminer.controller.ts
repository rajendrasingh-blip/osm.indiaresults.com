
import { Request, Response } from "express";
import User from "../models/User";
import AnswerSheetAssignment from "../models/AnswerSheetAssignment";
import { CoordinateMap } from "../models/CoordinateMap";
import AwardedMark from "../models/AwardedMark";
import { StudentAnswerSheet } from "../models/StudentAnswerSheet";
import jwt from 'jsonwebtoken';

export const assignAnswerSheets = async (req: Request, res: Response) => {
    try {
        const { teacherId, answerSheetMapIds } = req.body;
        const token = req.cookies?.accessToken;

        const user = jwt.verify(
            token,
            process.env.JWT_SECRET!
        ) as { id: string; role: string };

        if (
            !teacherId ||
            !Array.isArray(answerSheetMapIds) ||
            !answerSheetMapIds.length
        ) {
            return res.status(400).json({
                success: false,
                message: "teacherId and answerSheetMapIds are required.",
            });
        }

        // Remove duplicate IDs
        const uniqueIds = [...new Set(answerSheetMapIds.map(String))];

        // Verify teacher
        const teacher = await User.findOne({
            _id: teacherId,
            role: "EXAMINER",
        });

        if (!teacher) {
            return res.status(404).json({
                success: false,
                message: "Teacher not found",
            });
        }

        // Verify CoordinateMaps
        const coordinateMaps = await CoordinateMap.find({
            _id: { $in: uniqueIds },
        }).select("_id");

        if (coordinateMaps.length !== uniqueIds.length) {
            return res.status(400).json({
                success: false,
                message: "Some CoordinateMaps were not found",
            });
        }

        // Verify StudentAnswerSheets are ready and available
        const sheets = await StudentAnswerSheet.find({
            coordinateMapId: { $in: uniqueIds },
            processingStatus: "ready",
            assignmentStatus: "available",
        }).select("_id coordinateMapId");

        const validMapIds = new Set(
            sheets.map((sheet: any) => String(sheet.coordinateMapId))
        );

        if (
            sheets.length !== uniqueIds.length ||
            uniqueIds.some((id) => !validMapIds.has(id))
        ) {
            return res.status(400).json({
                success: false,
                message: "Some answer sheets are already assigned or unavailable",
            });
        }

        // Create assignment records
        const assignments = uniqueIds.map((answerSheetMapId) => ({
            teacherId,
            answerSheetMapId,
            assignedBy: user.id,
        }));

        await AnswerSheetAssignment.insertMany(assignments, {
            ordered: true,
        });

        // Update StudentAnswerSheet assignment status
        await StudentAnswerSheet.updateMany(
            {
                coordinateMapId: { $in: uniqueIds },
                processingStatus: "ready",
                assignmentStatus: "available",
            },
            {
                $set: {
                    assignmentStatus: "assigned",
                    assignedTo: teacherId,
                    assignedAt: new Date(),
                },
            }
        );

        return res.status(201).json({
            success: true,
            message: "AnswerSheets assigned successfully",
            assignedCount: assignments.length,
        });

    } catch (error: any) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "One or more AnswerSheets are already assigned",
            });
        }

        console.error("assignAnswerSheets error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to assign AnswerSheets",
        });
    }
};


// 2. Teacher-wise Assignment Summary
export const getTeacherAssignmentSummary = async (
    req: Request,
    res: Response
) => {
    try {
        const teachers = await User.find({
            role: "EXAMINER",
        }).select("_id name email");

        const summary = await AnswerSheetAssignment.aggregate([
            {
                $group: {
                    _id: "$teacherId",
                    totalAssigned: { $sum: 1 },
                    checked: {
                        $sum: {
                            $cond: [
                                { $eq: ["$status", "completed"] },
                                1,
                                0,
                            ],
                        },
                    },
                    inProgress: {
                        $sum: {
                            $cond: [
                                { $eq: ["$status", "in_progress"] },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
        ]);

        const summaryMap = new Map(
            summary.map((item) => [String(item._id), item])
        );

        const result = teachers.map((teacher) => {
            const data = summaryMap.get(String(teacher._id));

            const totalAssigned = data?.totalAssigned || 0;
            const checked = data?.checked || 0;
            const inProgress = data?.inProgress || 0;

            return {
                teacherId: teacher._id,
                teacherName: teacher.name,
                email: teacher.email,
                totalAssigned,
                checked,
                inProgress: data?.inProgress || 0,
                pending: totalAssigned - checked - inProgress,
            };
        });

        return res.status(200).json({
            success: true,
            data: result,
        });

    } catch (error) {
        console.error("getTeacherAssignmentSummary error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch teacher summary",
        });
    }
};


// 3. Teacher Assigned AnswerSheets
export const getTeacherAssignedSheets = async (
    req: Request,
    res: Response
) => {
    try {
        const { teacherId } = req.params;

        const assignments = await AnswerSheetAssignment.find({
            teacherId,
        })
            .populate({
                path: "answerSheetMapId",
            })
            .sort({ assignedAt: -1 })
            .lean();

        const answerSheetMapIds = assignments
            .map((item: any) => item.answerSheetMapId?._id)
            .filter(Boolean);

        // Fetch all marks in one query
        const marks = await AwardedMark.find({
            answerSheetId: { $in: answerSheetMapIds },
        }).lean();

        // Calculate marks PDF-wise
        const marksMap = new Map<string, number>();

        marks.forEach((mark: any) => {
            const id = String(mark.answerSheetId);

            marksMap.set(
                id,
                (marksMap.get(id) || 0) +
                Number(mark.awardedMarks || 0)
            );
        });

        const result = assignments
            .filter((item: any) => item.answerSheetMapId)
            .map((item: any) => {
                const sheet = item.answerSheetMapId;
                const mapId = String(sheet._id);

                return {
                    assignmentId: item._id,
                    answerSheetMapId: sheet._id,
                    pdfId: sheet.pdfId,

                    totalMarks: sheet.totalMarks || 0,
                    obtainedMarks: marksMap.get(mapId) || 0,

                    status: item.status,
                    assignedAt: item.assignedAt,
                };
            });

        return res.status(200).json({
            success: true,
            data: result,
        });

    } catch (error) {
        console.error("getTeacherAssignedSheets error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch assigned AnswerSheets",
        });
    }
};
