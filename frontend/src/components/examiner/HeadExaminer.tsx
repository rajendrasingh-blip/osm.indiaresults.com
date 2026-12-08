
"use client";

import {
    getAllExamApi,
    getAllUserApi,
    studentAnswerSheetApi,
    assignAnswerSheetToTeacherApi,
    getAssignedAnswerSheetTeacherApi,
    getAssignedAnswerSummaryApi,
} from "@/api/apiCall";

import { examStore, usersStore } from "@/store/examStore";
import { useCallback, useEffect, useMemo, useState } from "react";

const getPayload = (response: any) =>
    response?.data?.data ?? response?.data ?? response;

const getList = (response: any) => {
    const result = getPayload(response);

    if (Array.isArray(result)) return result;

    return (
        result?.answerSheets ||
        result?.assignments ||
        result?.data ||
        result?.results ||
        result?.teachers ||
        []
    );
};

const getMapId = (item: any) => {
    const value = item?.coordinateMapId ?? item?.answerSheetMapId;

    if (typeof value === "object" && value !== null) {
        return String(value._id || "");
    }

    return String(value || "");
};

const getExamId = (sheet: any) => {
    const value = sheet?.examId ?? sheet?.exam;

    if (typeof value === "object" && value !== null) {
        return String(value._id || value.id || "");
    }

    return String(value || "");
};

const getStatus = (assignment: any) => {
    const status = assignment?.status || "assigned";

    if (status === "completed") return "completed";
    if (status === "in_progress") return "in_progress";

    return "assigned";
};

const statusConfig: any = {
    assigned: {
        label: "Pending",
        color: "border-amber-200 bg-amber-50 text-amber-700",
    },
    in_progress: {
        label: "In Progress",
        color: "border-blue-200 bg-blue-50 text-blue-700",
    },
    completed: {
        label: "Checked",
        color: "border-green-200 bg-green-50 text-green-700",
    },
};

export default function HeadExaminer() {
    const examList = examStore((state: any) => state.exam) || [];

    const teacherList = (
        usersStore((state: any) => state.users) || []
    ).filter((user: any) => user.role === "EXAMINER");

    // Main data
    const [answerSheetList, setAnswerSheetList] = useState<any[]>([]);
    const [teacherAssignments, setTeacherAssignments] = useState<any>({});
    const [teacherSummary, setTeacherSummary] = useState<any>(null);

    // Selected teacher
    const [selectedTeacher, setSelectedTeacher] = useState<any>(null);
    const [teacherAssignedSheets, setTeacherAssignedSheets] = useState<any[]>([]);

    // Assignment filters
    const [assignmentFilters, setAssignmentFilters] = useState({
        examId: "",
        className: "",
        subject: "",
    });

    const [assignmentTeacher, setAssignmentTeacher] = useState("");
    const [assignmentCount, setAssignmentCount] = useState("");
    const [selectedAssignmentSheets, setSelectedAssignmentSheets] = useState<string[]>([]);

    // Teacher filters
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState({
        status: "",
        examId: "",
    });


    // Loading states
    const [loading, setLoading] = useState(false);
    const [assigning, setAssigning] = useState(false);
    const [detailsLoading, setDetailsLoading] = useState(false);

    // --------------------------------------------------
    // Initial loading
    // --------------------------------------------------

    useEffect(() => {
        getAllUserApi();
        getAllExamApi();
        fetchAnswerSheetData();
        fetchAssignmentSummary();
    }, []);

    // --------------------------------------------------
    // Student Answer Sheet API
    // --------------------------------------------------

    const fetchAnswerSheetData = useCallback(async () => {
        try {
            setLoading(true);

            const response = await studentAnswerSheetApi();
            const list = getList(response);

            setAnswerSheetList(list);
        } catch (error) {
            console.error("Failed to load answer sheets:", error);
        } finally {
            setLoading(false);
        }
    }, []);

    // --------------------------------------------------
    // Assignment Summary API
    // --------------------------------------------------

    const fetchAssignmentSummary = useCallback(async () => {
        try {
            const response = await getAssignedAnswerSummaryApi();
            setTeacherSummary(getPayload(response));
        } catch (error) {
            console.error("Failed to load assignment summary:", error);
        }
    }, []);

    // --------------------------------------------------
    // Fetch all teacher assignments
    // --------------------------------------------------

    // const fetchAllTeacherAssignments = useCallback(async () => {
    //     if (!teacherList.length) return;

    //     try {
    //         const results = await Promise.all(
    //             teacherList.map(async (teacher: any) => {
    //                 const response = await getAssignedAnswerSheetTeacherApi({
    //                     teacherId: teacher._id,
    //                 });

    //                 return {
    //                     teacherId: String(teacher._id),
    //                     assignments: getList(response),
    //                 };
    //             })
    //         );

    //         const assignmentMap: any = {};

    //         results.forEach((item) => {
    //             assignmentMap[item.teacherId] = item.assignments;
    //         });

    //         setTeacherAssignments(assignmentMap);
    //     } catch (error) {
    //         console.error("Failed to load teacher assignments:", error);
    //     }
    // }, [teacherList]);

    // useEffect(() => {
    //     fetchAllTeacherAssignments();
    // }, []);

    // --------------------------------------------------
    // Refresh dashboard
    // --------------------------------------------------

    const refreshDashboard = async () => {
        await Promise.all([
            fetchAnswerSheetData(),
            fetchAssignmentSummary(),
            // fetchAllTeacherAssignments(),
        ]);
    };

    // --------------------------------------------------
    // Available Answer Sheets
    // --------------------------------------------------

    const readyAnswerSheetList = useMemo(() => {
        return answerSheetList.filter((sheet: any) => {
            return (
                sheet.processingStatus === "ready" &&
                sheet.assignmentStatus === "available" &&
                getMapId(sheet)
            );
        });
    }, [answerSheetList]);

    // --------------------------------------------------
    // Dynamic class options
    // --------------------------------------------------

    const classOptions = useMemo(() => {
        return [
            ...new Set(
                readyAnswerSheetList
                    .filter((sheet: any) =>
                        !assignmentFilters.examId ||
                        getExamId(sheet) === assignmentFilters.examId
                    )
                    .map((sheet: any) => String(sheet.className || ""))
                    .filter(Boolean)
            ),
        ];
    }, [readyAnswerSheetList, assignmentFilters.examId]);

    // --------------------------------------------------
    // Dynamic subject options
    // --------------------------------------------------

    const subjectOptions = useMemo(() => {
        return [
            ...new Set(
                readyAnswerSheetList
                    .filter((sheet: any) =>
                        (!assignmentFilters.examId ||
                            getExamId(sheet) === assignmentFilters.examId) &&
                        (!assignmentFilters.className ||
                            String(sheet.className) === assignmentFilters.className)
                    )
                    .map((sheet: any) => String(sheet.subject || ""))
                    .filter(Boolean)
            ),
        ];
    }, [
        readyAnswerSheetList,
        assignmentFilters.examId,
        assignmentFilters.className,
    ]);

    // --------------------------------------------------
    // Filter available sheets
    // --------------------------------------------------

    const filteredAvailableSheets = useMemo(() => {
        let filtered = [...readyAnswerSheetList];

        // Optional Exam filter
        if (assignmentFilters.examId) {
            filtered = filtered.filter(
                (sheet: any) =>
                    getExamId(sheet) === assignmentFilters.examId
            );
        }

        // Optional Class filter
        if (assignmentFilters.className) {
            filtered = filtered.filter(
                (sheet: any) =>
                    String(sheet.className) === assignmentFilters.className
            );
        }

        // Optional Subject filter
        if (assignmentFilters.subject) {
            filtered = filtered.filter(
                (sheet: any) =>
                    String(sheet.subject) === assignmentFilters.subject
            );
        }

        // Oldest sheets first
        filtered.sort((a: any, b: any) => {
            const dateA = new Date(
                a.coordinateMapCreatedAt || a.createdAt || 0
            ).getTime();

            const dateB = new Date(
                b.coordinateMapCreatedAt || b.createdAt || 0
            ).getTime();

            return dateA - dateB;
        });

        // Apply assignment count only if entered
        const count = Number(assignmentCount);

        if (count > 0) {
            filtered = filtered.slice(0, count);
        }

        return filtered;

    }, [
        readyAnswerSheetList,
        assignmentFilters,
        assignmentCount,
    ]);

    // --------------------------------------------------
    // Select available CoordinateMap IDs
    // --------------------------------------------------

    useEffect(() => {
        setSelectedAssignmentSheets(
            filteredAvailableSheets.map((sheet: any) => getMapId(sheet))
        );
    }, [filteredAvailableSheets]);

    // --------------------------------------------------
    // Assign Answer Sheets API
    // --------------------------------------------------

    const handleQuickAssign = async () => {
        if (!assignmentTeacher) {
            alert("Please select a teacher.");
            return;
        }

        if (!assignmentCount || Number(assignmentCount) <= 0) {
            alert("Please enter a valid quantity.");
            return;
        }

        if (selectedAssignmentSheets.length !== Number(assignmentCount)) {
            alert("Selected sheets do not match requested quantity.");
            return;
        }

        const uniqueMapIds = [...new Set(selectedAssignmentSheets)];

        if (uniqueMapIds.length !== selectedAssignmentSheets.length) {
            alert("Duplicate answer sheets selected.");
            return;
        }

        const teacher = teacherList.find(
            (item: any) => String(item._id) === assignmentTeacher
        );

        if (!teacher) {
            alert("Selected teacher not found.");
            return;
        }

        // Recheck availability before API request
        const availableMapIds = new Set(
            readyAnswerSheetList.map((sheet: any) => getMapId(sheet))
        );

        const allAvailable = uniqueMapIds.every((id) =>
            availableMapIds.has(id)
        );

        if (!allAvailable) {
            alert("Some selected sheets are no longer available.");
            await refreshDashboard();
            return;
        }

        try {
            setAssigning(true);

            const response = await assignAnswerSheetToTeacherApi({
                teacherId: assignmentTeacher,
                answerSheetMapIds: uniqueMapIds,
            });

            const result = getPayload(response);

            if (result?.success === false || !result) {
                alert(
                    result?.message || "Failed to assign answer sheets."
                );
                return;
            }

            alert(
                result?.message ||
                `${uniqueMapIds.length} Answer Sheets assigned to ${teacher.name}`
            );

            // Reset assignment controls
            setSelectedAssignmentSheets([]);
            setAssignmentTeacher("");
            setAssignmentCount("");

            // Refresh all dashboard data
            await refreshDashboard();

            // Refresh selected teacher details if currently open
            if (selectedTeacher) {
                await fetchTeacherSheets(selectedTeacher._id);
            }
        } catch (error: any) {
            console.error("Assignment failed:", error);

            alert(
                error?.response?.data?.message ||
                "Failed to assign answer sheets."
            );
        } finally {
            setAssigning(false);
        }
    };

    // --------------------------------------------------
    // Fetch selected teacher assigned sheets
    // --------------------------------------------------

    const fetchTeacherSheets = async (teacherId: string) => {
        try {
            setDetailsLoading(true);

            const response = await getAssignedAnswerSheetTeacherApi({
                teacherId,
            });

            const assignments = getList(response);

            // Join assignment records with StudentAnswerSheet records
            // using CoordinateMap ID.
            const mergedSheets = assignments.map((assignment: any) => {
                const mapId = getMapId(assignment);

                const studentSheet = answerSheetList.find(
                    (sheet: any) => getMapId(sheet) === mapId
                );

                return {
                    ...studentSheet,
                    ...assignment,

                    _id: assignment._id,
                    coordinateMapId: mapId,

                    pdfName:
                        studentSheet?.pdfName ||
                        studentSheet?.fileName ||
                        assignment?.pdfName ||
                        assignment?.fileName ||
                        "Answer Sheet",

                    exam:
                        studentSheet?.exam?.name ||
                        studentSheet?.exam ||
                        assignment?.exam ||
                        "—",

                    subject:
                        studentSheet?.subject ||
                        assignment?.subject ||
                        "—",

                    className:
                        studentSheet?.className ||
                        assignment?.className ||
                        "—",

                    totalMarks:
                        assignment?.totalMarks ??
                        studentSheet?.totalMarks ??
                        0,

                    obtainedMarks:
                        assignment?.obtainedMarks ??
                        assignment?.marksObtained ??
                        null,

                    status: getStatus(assignment),
                };
            });

            setTeacherAssignedSheets(mergedSheets);
        } catch (error) {
            console.error("Failed to load teacher sheets:", error);
            setTeacherAssignedSheets([]);
        } finally {
            setDetailsLoading(false);
        }
    };

    // --------------------------------------------------
    // Teacher statistics
    // --------------------------------------------------

    const teacherData = useMemo(() => {
        return teacherList.map((teacher: any) => {
            const teachers = teacherSummary && teacherSummary.length && teacherSummary.find((teach: any) => teach.teacherId === String(teacher._id));

            const progress = (Number(teachers?.checked) / Number(teachers?.totalAssigned)) * 100;

            return {
                ...teacher,
                completed: teachers?.checked,
                total: teachers?.totalAssigned,
                inProgress: teachers?.inProgress,
                pending: teachers?.pending,
                progress
            };
        });
    }, [teacherList, teacherSummary]);

    const totalAssigned = teacherData.reduce(
        (sum: number, teacher: any) => sum + teacher.total,
        0
    );

    const totalCompleted = teacherData.reduce(
        (sum: number, teacher: any) => sum + teacher.completed,
        0
    );

    const totalPending = teacherData.reduce(
        (sum: number, teacher: any) => sum + teacher.pending,
        0
    );

    // --------------------------------------------------
    // Search teachers
    // --------------------------------------------------

    const filteredTeachers = teacherData.filter((teacher: any) => {
        const name = String(teacher.name || "").toLowerCase();
        const employeeId = String(teacher.employeeId || "").toLowerCase();

        return (
            name.includes(search.toLowerCase()) ||
            employeeId.includes(search.toLowerCase())
        );
    });

    // --------------------------------------------------
    // Selected teacher filters
    // --------------------------------------------------

    const filteredTeacherSheets = teacherAssignedSheets.filter(
        (sheet: any) => {
            return (
                (!filters.status || sheet.status === filters.status) &&
                (!filters.examId ||
                    getExamId(sheet) === filters.examId ||
                    String(sheet.exam) === filters.examId)
            );
        }
    );

    // --------------------------------------------------
    // Open teacher details
    // --------------------------------------------------

    const handleTeacherSelect = async (teacher: any) => {
        setSelectedTeacher(teacher);
        setFilters({ status: "", examId: "" });

        await fetchTeacherSheets(teacher._id);
    };


    // Apply assignment count only if entered
    let sliceSheetId = [];
    const count = Number(assignmentCount);

    if (count > 0) {
        sliceSheetId = filteredAvailableSheets.slice(0, count).map(sheet => sheet.coordinateMapId);
    }

    // --------------------------------------------------
    // UI
    // --------------------------------------------------

    return (
        <div className="min-h-screen bg-slate-50 p-4 md:p-7">

            {/* Header */}
            <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800">
                        Head Examiner
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                        Teacher Assignment & Answer Sheet Monitoring
                    </p>
                </div>

                <button
                    onClick={refreshDashboard}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                    Refresh Dashboard
                </button>
            </div>

            {/* Dashboard Statistics */}
            <div className="mb-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                    {
                        title: "Total Teachers",
                        count: teacherList.length,
                        icon: "👨‍🏫",
                        color: "text-blue-600",
                    },
                    {
                        title: "Total Assigned",
                        count: totalAssigned,
                        icon: "📄",
                        color: "text-indigo-600",
                    },
                    {
                        title: "Checked Copies",
                        count: totalCompleted,
                        icon: "✓",
                        color: "text-green-600",
                    },
                    {
                        title: "Pending Copies",
                        count: totalPending,
                        icon: "⏳",
                        color: "text-amber-600",
                    },
                ].map((item) => (
                    <div
                        key={item.title}
                        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm text-slate-500">
                                    {item.title}
                                </p>
                                <h2 className="mt-2 text-3xl font-bold text-slate-800">
                                    {item.count}
                                </h2>
                            </div>
                            <span className={`text-3xl ${item.color}`}>
                                {item.icon}
                            </span>
                        </div>
                    </div>
                ))}
            </div>

            {/* Quick Assignment */}
            <div className="mb-7 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-800">
                            Quick Answer Sheet Assignment
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                            Assign ready and unassigned coordinate-mapped sheets
                        </p>
                    </div>

                    <span className="rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
                        Available: {readyAnswerSheetList.length}
                    </span>
                </div>

                <div className="p-5">

                    {/* Assignment filters */}
                    <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">

                        {/* Exam */}
                        <div>
                            <label className="mb-2 block text-xs font-semibold text-slate-600">
                                Examination
                            </label>

                            <select
                                value={assignmentFilters.examId}
                                onChange={(e) => {
                                    setAssignmentFilters({
                                        examId: e.target.value,
                                        className: "",
                                        subject: "",
                                    });
                                    setAssignmentCount("");
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                            >
                                <option value="">Select Exam</option>

                                {examList.map((exam: any) => (
                                    <option
                                        key={exam._id || exam.id}
                                        value={exam._id || exam.id}
                                    >
                                        {exam.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Class */}
                        <div>
                            <label className="mb-2 block text-xs font-semibold text-slate-600">
                                Class
                            </label>

                            <select
                                value={assignmentFilters.className}
                                onChange={(e) => {
                                    setAssignmentFilters({
                                        ...assignmentFilters,
                                        className: e.target.value,
                                        subject: "",
                                    });
                                    setAssignmentCount("");
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                            >
                                <option value="">Select Class</option>

                                {classOptions.map((item: any) => (
                                    <option key={item} value={item}>
                                        Class {item}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Subject */}
                        <div>
                            <label className="mb-2 block text-xs font-semibold text-slate-600">
                                Subject
                            </label>

                            <select
                                value={assignmentFilters.subject}
                                onChange={(e) => {
                                    setAssignmentFilters({
                                        ...assignmentFilters,
                                        subject: e.target.value,
                                    });
                                    setAssignmentCount("");
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                            >
                                <option value="">Select Subject</option>

                                {subjectOptions.map((item: any) => (
                                    <option key={item} value={item}>
                                        {item}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Teacher */}
                        <div>
                            <label className="mb-2 block text-xs font-semibold text-slate-600">
                                Assign To Teacher
                            </label>

                            <select
                                value={assignmentTeacher}
                                onChange={(e) =>
                                    setAssignmentTeacher(e.target.value)
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                            >
                                <option value="">Select Teacher</option>

                                {teacherList.map((teacher: any) => (
                                    <option
                                        key={teacher._id}
                                        value={teacher._id}
                                    >
                                        {teacher.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Quantity */}
                        <div>
                            <label className="mb-2 block text-xs font-semibold text-slate-600">
                                Number of Answer Sheets
                            </label>

                            <input
                                type="number"
                                min="1"
                                max={readyAnswerSheetList.length}
                                placeholder="Enter quantity"
                                value={assignmentCount}
                                onChange={(e) =>
                                    setAssignmentCount(e.target.value)
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                            />
                        </div>
                    </div>

                    {/* Available sheets */}
                    <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/70 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h3 className="font-semibold text-slate-800">
                                    Available Answer Sheets
                                </h3>
                                <p className="mt-1 text-xs text-slate-500">
                                    Oldest coordinate-mapped sheets are listed first
                                </p>
                            </div>

                            <span className="text-sm font-semibold text-blue-700">
                                {filteredAvailableSheets.length} Selected for Assignment
                            </span>
                        </div>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                <tr>
                                    <th className="px-4 py-3">Select</th>
                                    <th className="px-4 py-3">PDF Name</th>
                                    <th className="px-4 py-3">Exam</th>
                                    <th className="px-4 py-3">Class</th>
                                    <th className="px-4 py-3">Subject</th>
                                    <th className="px-4 py-3">Status</th>
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                                {filteredAvailableSheets.map((sheet: any) => {
                                    const mapId = getMapId(sheet);

                                    return (
                                        <tr key={mapId} className="hover:bg-slate-50">
                                            <td className="px-4 py-3">
                                                <input
                                                    type="checkbox"
                                                    checked={sliceSheetId.includes(mapId)}
                                                    onChange={(e) => {
                                                        setSelectedAssignmentSheets((prev) =>
                                                            e.target.checked
                                                                ? [...prev, mapId]
                                                                : prev.filter((id) => id !== mapId)
                                                        );
                                                    }}
                                                    className="h-4 w-4"
                                                />
                                            </td>

                                            <td className="px-4 py-3 font-medium text-slate-800">
                                                {sheet.pdfName || sheet.fileName || "Answer Sheet"}
                                            </td>

                                            <td className="px-4 py-3 text-slate-600">
                                                {sheet.exam?.name || sheet.exam || "—"}
                                            </td>

                                            <td className="px-4 py-3 text-slate-600">
                                                {sheet.className || "—"}
                                            </td>

                                            <td className="px-4 py-3 text-slate-600">
                                                {sheet.subject || "—"}
                                            </td>

                                            <td className="px-4 py-3">
                                                <span className="rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
                                                    Available
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}

                                {filteredAvailableSheets.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={6}
                                            className="px-4 py-10 text-center text-slate-400"
                                        >
                                            {loading
                                                ? "Loading answer sheets..."
                                                : "Select exam, class, subject and quantity to find available sheets."}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Assignment footer */}
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">

                        <div className="text-sm text-slate-500">
                            {assignmentTeacher
                                ? `Selected teacher: ${teacherList.find(
                                    (t: any) => String(t._id) === assignmentTeacher
                                )?.name || ""
                                }`
                                : "Please select a teacher"}
                        </div>

                        <button
                            disabled={
                                !assignmentTeacher ||
                                selectedAssignmentSheets.length === 0
                            }
                            onClick={handleQuickAssign}
                            className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                            {assigning
                                ? "Assigning..."
                                : `Assign ${selectedAssignmentSheets.length} Answer Sheets`}
                        </button>
                    </div>
                </div>
            </div>

            {/* Teacher List */}
            {!selectedTeacher ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 p-5">
                        <div>
                            <h2 className="text-lg font-bold text-slate-800">
                                Examiner / Teacher List
                            </h2>
                            <p className="mt-1 text-sm text-slate-500">
                                Click on a teacher to view assigned answer sheets
                            </p>
                        </div>

                        <input
                            type="text"
                            placeholder="Search teacher..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm sm:w-64"
                        />
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                <tr>
                                    <th className="px-6 py-4">Teacher</th>
                                    <th className="px-6 py-4">Subject</th>
                                    <th className="px-6 py-4">Total Assigned</th>
                                    <th className="px-6 py-4">Completed</th>
                                    <th className="px-6 py-4">In Progress</th>
                                    <th className="px-6 py-4">Pending</th>
                                    <th className="px-6 py-4">Progress</th>
                                    <th className="px-6 py-4">Action</th>
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                                {filteredTeachers.map((teacher: any) => (
                                    <tr
                                        key={teacher._id}
                                        onClick={() => handleTeacherSelect(teacher)}
                                        className="cursor-pointer transition hover:bg-blue-50/50"
                                    >
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">
                                                    {teacher.name?.charAt(0) || "T"}
                                                </div>

                                                <div>
                                                    <p className="font-semibold text-slate-800">
                                                        {teacher.name}
                                                    </p>
                                                    <p className="mt-1 text-xs text-slate-400">
                                                        {teacher.employeeId || ""}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>

                                        <td className="px-6 py-5 text-slate-600">
                                            {teacher.subject || "—"}
                                        </td>

                                        <td className="px-6 py-5 font-bold">
                                            {teacher.total}
                                        </td>

                                        <td className="px-6 py-5 font-semibold text-green-600">
                                            {teacher.completed}
                                        </td>

                                        <td className="px-6 py-5 font-semibold text-blue-600">
                                            {teacher.inProgress}
                                        </td>

                                        <td className="px-6 py-5 font-semibold text-amber-600">
                                            {teacher.pending}
                                        </td>

                                        <td className="min-w-36 px-6 py-5">
                                            <div className="flex items-center gap-2">
                                                <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                                                    <div
                                                        className="h-full rounded-full bg-green-500"
                                                        style={{
                                                            width: `${teacher.progress}%`,
                                                        }}
                                                    />
                                                </div>

                                                <span className="text-xs text-slate-500">
                                                    {teacher.progress}%
                                                </span>
                                            </div>
                                        </td>

                                        <td className="px-6 py-5">
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleTeacherSelect(teacher);
                                                }}
                                                className="font-semibold text-blue-600 hover:underline"
                                            >
                                                View Details →
                                            </button>
                                        </td>
                                    </tr>
                                ))}

                                {filteredTeachers.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={8}
                                            className="px-6 py-12 text-center text-slate-400"
                                        >
                                            No teachers found
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                /* Selected Teacher Details */
                <div>
                    {/* Teacher Header */}
                    <div className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <button
                            onClick={() => {
                                setSelectedTeacher(null);
                                setTeacherAssignedSheets([]);
                                setFilters({ status: "", examId: "" });
                            }}
                            className="mb-5 text-sm font-semibold text-blue-600 hover:underline"
                        >
                            ← Back to Teacher List
                        </button>

                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="flex items-center gap-4">
                                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 text-xl font-bold text-blue-700">
                                    {selectedTeacher.name?.charAt(0) || "T"}
                                </div>

                                <div>
                                    <h2 className="text-xl font-bold text-slate-800">
                                        {selectedTeacher.name}
                                    </h2>
                                    <p className="mt-1 text-sm text-slate-500">
                                        {selectedTeacher.employeeId || ""}
                                        {" · "}
                                        {selectedTeacher.subject || ""}
                                    </p>
                                </div>
                            </div>

                            <button
                                onClick={() => fetchTeacherSheets(selectedTeacher._id)}
                                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Refresh Assignments
                            </button>
                        </div>
                    </div>

                    {/* Selected Teacher Stats */}
                    <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
                        {[
                            {
                                title: "Total Assigned",
                                count: teacherAssignedSheets.length,
                                color: "text-blue-700",
                            },
                            {
                                title: "Checked Copies",
                                count: teacherAssignedSheets.filter(
                                    (s: any) => s.status === "completed"
                                ).length,
                                color: "text-green-700",
                            },
                            {
                                title: "In Progress",
                                count: teacherAssignedSheets.filter(
                                    (s: any) => s.status === "in_progress"
                                ).length,
                                color: "text-blue-700",
                            },
                            {
                                title: "Pending Copies",
                                count: teacherAssignedSheets.filter(
                                    (s: any) => s.status === "assigned"
                                ).length,
                                color: "text-amber-700",
                            },
                        ].map((item) => (
                            <div
                                key={item.title}
                                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                            >
                                <p className="text-sm text-slate-500">
                                    {item.title}
                                </p>
                                <h2 className={`mt-2 text-3xl font-bold ${item.color}`}>
                                    {item.count}
                                </h2>
                            </div>
                        ))}
                    </div>

                    {/* Assigned Answer Sheets */}
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

                        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 p-5">
                            <div>
                                <h2 className="text-lg font-bold text-slate-800">
                                    Assigned Answer Sheets
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Marks and evaluation status of each copy
                                </p>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <select
                                    value={filters.status}
                                    onChange={(e) =>
                                        setFilters({
                                            ...filters,
                                            status: e.target.value,
                                        })
                                    }
                                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                >
                                    <option value="">All Status</option>
                                    <option value="assigned">Pending</option>
                                    <option value="in_progress">In Progress</option>
                                    <option value="completed">Checked</option>
                                </select>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                    <tr>
                                        <th className="px-6 py-4">S.No.</th>
                                        <th className="px-6 py-4">Answer Sheet PDF</th>
                                        <th className="px-6 py-4">Exam</th>
                                        <th className="px-6 py-4">Subject / Class</th>
                                        <th className="px-6 py-4">Total Marks</th>
                                        <th className="px-6 py-4">Obtained Marks</th>
                                        <th className="px-6 py-4">Checking Status</th>
                                        <th className="px-6 py-4">Action</th>
                                    </tr>
                                </thead>

                                <tbody className="divide-y divide-slate-100">
                                    {filteredTeacherSheets.map((sheet: any, index: number) => {
                                        const status =
                                            statusConfig[sheet.status] ||
                                            statusConfig.assigned;

                                        const pdfUrl =
                                            sheet.pdfUrl ||
                                            sheet.fileUrl ||
                                            sheet.url ||
                                            "";

                                        return (
                                            <tr
                                                key={sheet._id || sheet.coordinateMapId}
                                                className="hover:bg-slate-50"
                                            >
                                                <td className="px-6 py-5 text-slate-500">
                                                    {index + 1}
                                                </td>

                                                <td className="px-6 py-5">
                                                    <p className="font-semibold text-slate-800">
                                                        {sheet.pdfName}
                                                    </p>
                                                    <p className="mt-1 text-xs text-slate-400">
                                                        Map ID: {sheet.coordinateMapId}
                                                    </p>
                                                </td>

                                                <td className="px-6 py-5 text-slate-600">
                                                    {sheet.exam || "—"}
                                                </td>

                                                <td className="px-6 py-5 text-slate-600">
                                                    {sheet.subject}
                                                    <p className="mt-1 text-xs text-slate-400">
                                                        Class {sheet.className}
                                                    </p>
                                                </td>

                                                <td className="px-6 py-5 font-semibold text-slate-700">
                                                    {sheet.totalMarks ?? "—"}
                                                </td>

                                                <td className="px-6 py-5">
                                                    {sheet.obtainedMarks !== null &&
                                                        sheet.obtainedMarks !== undefined ? (
                                                        <span className="font-bold text-green-700">
                                                            {sheet.obtainedMarks}
                                                            {" / "}
                                                            {sheet.totalMarks ?? "—"}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">
                                                            Not Submitted
                                                        </span>
                                                    )}
                                                </td>

                                                <td className="px-6 py-5">
                                                    <span
                                                        className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${status.color}`}
                                                    >
                                                        {status.label}
                                                    </span>
                                                </td>

                                                <td className="px-6 py-5">
                                                    {pdfUrl ? (
                                                        <a
                                                            href={pdfUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="font-semibold text-blue-600 hover:underline"
                                                        >
                                                            View PDF
                                                        </a>
                                                    ) : (
                                                        <span className="text-xs text-slate-400">
                                                            PDF URL unavailable
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}

                                    {detailsLoading && (
                                        <tr>
                                            <td
                                                colSpan={8}
                                                className="px-6 py-10 text-center text-slate-400"
                                            >
                                                Loading assigned answer sheets...
                                            </td>
                                        </tr>
                                    )}

                                    {!detailsLoading &&
                                        filteredTeacherSheets.length === 0 && (
                                            <tr>
                                                <td
                                                    colSpan={8}
                                                    className="px-6 py-10 text-center text-slate-400"
                                                >
                                                    No Answer Sheets Found
                                                </td>
                                            </tr>
                                        )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
