
"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import * as pdfjsLib from "pdfjs-dist";

import {
  studentAnswerSheetApi,
  getCurrentAnswerSheetApi,
  saveMarkApi,
  getMarksApi,
  logoutApi,
  getAllExamApi,
  getQuestionsByExamIdAndSubjectApi,
} from "@/api/apiCall";

import {
  answerSheetStore,
  examStore,
  markStore,
} from "@/store/examStore";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  LogOut,
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";

type QuestionItem = {
  qNo: string;
  subPart: string;
  title: string;
  maxMarks: number;
};

type SelectedQuestion = {
  pageNumber: number;
  qNo: string;
  subPart: string;
  maxMarks: number;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
};

const normalizeId = (value: any) =>
  String(value?._id ?? value ?? "");

const normalizePart = (value: any) => {
  return String(value ?? "main")
    .trim()
    .toLowerCase() || "main";
};

const getPayload = (response: any) =>
  response?.data?.data ??
  response?.data ??
  response;


const normalizeMarksResponse = (response: any) => {
  const payload =
    response?.data?.data ??
    response?.data ??
    response;

  const documents = Array.isArray(payload)
    ? payload
    : payload?.data
      ? payload.data
      : [];

  return documents.flatMap((doc: any) => {
    const marks = doc?.marks || {};

    const entries =
      marks instanceof Map
        ? Array.from(marks.entries())
        : Object.entries(marks);

    return entries.map(([key, mark]: any) => ({
      ...mark,

      _id: `${doc._id}_${key}`,

      markKey: key,

      answerSheetId: doc.answerSheetId,

      examId: doc.examId,
    }));
  });
};


const getQuestionKey = (qNo: any, subPart: any) =>
  `${String(qNo)}-${normalizePart(subPart)}`;

export default function ExaminerAnswerSheet() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const pdfViewerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<any>(null);

  const [data, setData] = useState<any>(null);
  const [pdf, setPdf] = useState<any>(null);

  const [allPdfData, setAllPdfData] = useState<any[]>([]);

  const [currentPage, setCurrentPage] = useState(1);

  const [selectedQuestion, setSelectedQuestion] =
    useState<SelectedQuestion | null>(null);

  const [loading, setLoading] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [saving, setSaving] = useState(false);

  const [allMarkData, setAllMarkData] = useState<any[]>([]);
  const [draftMarks, setDraftMarks] = useState<Record<string, string>>({});

  const [pageInput, setPageInput] = useState("1");

  const [filterBoard, setFilterBoard] = useState("");
  const [filterExam, setFilterExam] = useState("");
  const [filterClass, setFilterClass] = useState("");
  const [filterSubject, setFilterSubject] = useState("");

  const answerId = answerSheetStore(
    (state) => state.answerId
  );

  const setAnswerId = answerSheetStore(
    (state) => state.setAnswerId
  );

  const examList =
    examStore((state) => state.exam) || [];

  // --------------------------------------------------
  // FILTER OPTIONS
  // --------------------------------------------------

  const readyPdfs = useMemo(
    () =>
      allPdfData.filter(
        (item: any) =>
          item.processingStatus === "ready"
      ),
    [allPdfData]
  );

  const boardOptions = useMemo(
    () =>
      [...new Set(
        readyPdfs
          .map((item: any) => item.board)
          .filter(Boolean)
      )],
    [readyPdfs]
  );

  const examOptions = useMemo(
    () =>
      examList.filter((exam: any) =>
        readyPdfs.some(
          (item: any) =>
            String(item.examId) ===
            String(exam._id) &&
            (!filterBoard ||
              item.board === filterBoard)
        )
      ),
    [examList, readyPdfs, filterBoard]
  );

  const classOptions = useMemo(
    () =>
      [...new Set(
        readyPdfs
          .filter((item: any) =>
            (!filterBoard ||
              item.board === filterBoard) &&
            (!filterExam ||
              String(item.examId) === filterExam)
          )
          .map((item: any) => item.className)
          .filter(Boolean)
      )],
    [readyPdfs, filterBoard, filterExam]
  );

  const subjectOptions = useMemo(
    () =>
      [...new Set(
        readyPdfs
          .filter((item: any) =>
            (!filterBoard ||
              item.board === filterBoard) &&
            (!filterExam ||
              String(item.examId) === filterExam) &&
            (!filterClass ||
              String(item.className) === filterClass)
          )
          .map((item: any) => item.subject)
          .filter(Boolean)
      )],
    [
      readyPdfs,
      filterBoard,
      filterExam,
      filterClass,
    ]
  );

  const filteredPdfs = useMemo(
    () =>
      readyPdfs.filter((item: any) =>
        (!filterBoard ||
          item.board === filterBoard) &&
        (!filterExam ||
          String(item.examId) === filterExam) &&
        (!filterClass ||
          String(item.className) === filterClass) &&
        (!filterSubject ||
          item.subject === filterSubject)
      ),
    [
      readyPdfs,
      filterBoard,
      filterExam,
      filterClass,
      filterSubject,
    ]
  );

  // --------------------------------------------------
  // QUESTION DATA
  // --------------------------------------------------

  const questionItems: QuestionItem[] = useMemo(() => {
    const questions =
      data?.examQuestions?.questions ??
      data?.questions?.questions ??
      data?.questions ??
      data?.exam?.questions ??
      [];

    if (!Array.isArray(questions)) {
      return [];
    }

    return questions.flatMap((question: any) => {
      const qNo = String(question.qNo);

      // Questions having sub questions
      if (
        Array.isArray(question.subQuestions) &&
        question.subQuestions.length > 0
      ) {
        return question.subQuestions.map(
          (sub: any) => ({
            qNo,
            subPart: normalizePart(sub.subPart),
            title: sub.title || "",
            maxMarks: Number(sub.maxMarks || 0),
          })
        );
      }

      // Questions without sub questions
      return [
        {
          qNo,
          subPart: "main",
          title: question.title || "",
          maxMarks: Number(question.maxMarks || 0),
        },
      ];
    });
  }, [data]);

  // --------------------------------------------------
  // INITIAL DATA
  // --------------------------------------------------

  useEffect(() => {
    getAllExamApi();
    fetchAnswerSheetData();
  }, []);

  const fetchAnswerSheetData = async () => {
    try {
      const response = await studentAnswerSheetApi();
      const result = getPayload(response);

      const list = Array.isArray(result)
        ? result
        : result?.answerSheets || [];

      setAllPdfData(list);
    } catch (error) {
      console.error(
        "Failed to load answer sheets",
        error
      );
    }
  };

  // --------------------------------------------------
  // FILTER RESET
  // --------------------------------------------------

  const resetSelectedSheet = () => {
    setAnswerId("");
    setData(null);
    setPdf(null);
    setCurrentPage(1);
    setSelectedQuestion(null);
    setDraftMarks({});
    setAllMarkData([]);
  };

  const handleBoardChange = (value: string) => {
    setFilterBoard(value);
    setFilterExam("");
    setFilterClass("");
    setFilterSubject("");
    resetSelectedSheet();
  };

  const handleExamChange = (value: string) => {
    setFilterExam(value);
    setFilterClass("");
    setFilterSubject("");
    resetSelectedSheet();
  };

  const handleClassChange = (value: string) => {
    setFilterClass(value);
    setFilterSubject("");
    resetSelectedSheet();
  };

  const handleSubjectChange = (value: string) => {
    setFilterSubject(value);
    resetSelectedSheet();
  };

  const onChangeAnswerSheet = (
    event: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const value = event.target.value;

    setData(null);
    setPdf(null);
    setCurrentPage(1);
    setSelectedQuestion(null);
    setDraftMarks({});
    setAllMarkData([]);
    setAnswerId(value);
  };

  // --------------------------------------------------
  // LOAD SELECTED ANSWER SHEET + QUESTIONS
  // --------------------------------------------------

  useEffect(() => {
    if (!answerId) {
      setData(null);
      setPdf(null);
      return;
    }

    let cancelled = false;

    const loadExaminerData = async () => {
      try {
        setLoading(true);

        // Load selected AnswerSheet and its CoordinateMap
        const answerResponse =
          await getCurrentAnswerSheetApi(answerId);

        const answerResult =
          getPayload(answerResponse);

        const answerSheet =
          answerResult?.answerSheet ??
          answerResult;

        if (!answerSheet) {
          throw new Error(
            "Answer sheet data not found"
          );
        }

        const examId =
          normalizeId(answerSheet.examId);

        const subject =
          answerSheet.subject;

        // Load questions for selected exam and subject
        const questionResponse =
          await getQuestionsByExamIdAndSubjectApi(
            examId,
            subject
          );

        const questionResult =
          getPayload(questionResponse);

        const examQuestions =
          questionResult?.examQuestions ??
            questionResult?.questions?.questions
            ? questionResult.examQuestions ??
            questionResult.questions
            : questionResult;

        const exam =
          answerResult?.exam ??
          examList.find(
            (item: any) =>
              String(item._id) === examId
          );

        const coordinateMap =
          answerResult?.coordinateMap ??
          answerSheet?.coordinateMap ??
          answerSheet?.coordinateMapId;

        if (cancelled) return;

        if (!coordinateMap?.pages) {
          console.warn(
            "CoordinateMap pages are not available in getCurrentAnswerSheetApi response"
          );
        }

        setData({
          answerSheet,
          exam,
          examQuestions,
          coordinateMap,
        });

        setCurrentPage(1);
        setSelectedQuestion(null);
        setDraftMarks({});

        // Load saved marks for selected answer sheet
        const marksResponse = await getMarksApi({
          answerSheetId: answerId,
        });

        if (!cancelled) {
          setAllMarkData(
            normalizeMarksResponse(marksResponse)
          );
        }

      } catch (error) {
        console.error(
          "Failed to load examiner data",
          error
        );

        if (!cancelled) {
          setData(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadExaminerData();

    return () => {
      cancelled = true;
    };
  }, [answerId]);

  // --------------------------------------------------
  // LOAD PDF
  // --------------------------------------------------

  useEffect(() => {
    if (!answerId || !data?.answerSheet) {
      setPdf(null);
      return;
    }

    let cancelled = false;
    let loadingTask: any = null;

    const loadPdf = async () => {
      try {
        const pdfjs =
          await import(
            "pdfjs-dist/legacy/build/pdf.mjs"
          );

        pdfjs.GlobalWorkerOptions.workerSrc =
          "/pdf.worker.mjs";

        const pdfUrl =
          `${process.env.NEXT_PUBLIC_API_URL}/answer-sheet/${answerId}/pdf`;

        loadingTask = pdfjs.getDocument({
          url: pdfUrl,
        });

        const loadedPdf =
          await loadingTask.promise;

        if (!cancelled) {
          setPdf(loadedPdf);
        }
      } catch (error) {
        console.error(
          "Failed to load PDF",
          error
        );
      }
    };

    loadPdf();

    return () => {
      cancelled = true;

      if (loadingTask) {
        loadingTask.destroy();
      }
    };
  }, [answerId, data?.answerSheet]);

  // --------------------------------------------------
  // RENDER PDF PAGE
  // --------------------------------------------------

  useEffect(() => {
    if (!pdf) return;

    renderPage();

    const handleResize = () => {
      renderPage();
    };

    window.addEventListener(
      "resize",
      handleResize
    );

    return () => {
      window.removeEventListener(
        "resize",
        handleResize
      );

      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdf, currentPage]);

  const renderPage = async () => {
    if (!pdf) return;

    const canvas = canvasRef.current;
    const viewer = pdfViewerRef.current;

    if (!canvas || !viewer) return;

    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }

      setRendering(true);

      const page = await pdf.getPage(currentPage);

      const originalViewport =
        page.getViewport({ scale: 1 });

      const availableWidth =
        Math.max(viewer.clientWidth - 40, 200);

      const scale = Math.min(
        availableWidth / originalViewport.width,
        1.5
      );

      const viewport =
        page.getViewport({ scale });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      canvas.style.width =
        `${viewport.width}px`;

      canvas.style.height =
        `${viewport.height}px`;

      const context =
        canvas.getContext("2d");

      if (!context) return;

      context.clearRect(
        0,
        0,
        canvas.width,
        canvas.height
      );

      const renderTask = page.render({
        canvasContext: context,
        viewport,
      });

      renderTaskRef.current = renderTask;

      await renderTask.promise;

      if (renderTaskRef.current === renderTask) {
        renderTaskRef.current = null;
      }
    } catch (error: any) {
      if (
        error?.name !==
        "RenderingCancelledException"
      ) {
        console.error(
          "Page rendering failed",
          error
        );
      }
    } finally {
      setRendering(false);
    }
  };

  // --------------------------------------------------
  // COORDINATE HELPERS
  // --------------------------------------------------

  const coordinatePages =
    data?.coordinateMap?.pages || [];

  const currentPageData =
    coordinatePages.find(
      (page: any) =>
        Number(page.pageNumber) === currentPage
    );

  const findQuestionItem = (
    qNo: string,
    subPart: string
  ) =>
    questionItems.find(
      (item) =>
        String(item.qNo) === String(qNo) &&
        normalizePart(item.subPart) ===
        normalizePart(subPart)
    );

  const findRegion = (
    qNo: string,
    subPart: string
  ) => {
    const matchingPages = coordinatePages;

    for (const page of matchingPages) {
      const exactRegion = page.regions?.find(
        (region: any) =>
          String(region.qNo) === String(qNo) &&
          normalizePart(region.subPart) ===
          normalizePart(subPart)
      );

      if (exactRegion) {
        return {
          page,
          region: exactRegion,
        };
      }
    }

    // CoordinateMap may only contain qNo,
    // without subPart. Use the parent region as fallback.
    for (const page of matchingPages) {
      const parentRegion = page.regions?.find(
        (region: any) =>
          String(region.qNo) === String(qNo)
      );

      if (parentRegion) {
        return {
          page,
          region: parentRegion,
        };
      }
    }

    return null;
  };

  const getRegionCoordinates = (
    region: any,
    page: any
  ) => {
    if (region?.region) {
      return {
        x:
          (Number(region.region.x1) +
            Number(region.region.x2)) /
          2,

        y:
          (Number(region.region.y1) +
            Number(region.region.y2)) /
          2,
      };
    }

    return {
      x: 0,
      y:
        (Number(region?.yTop || 0) +
          Number(region?.yBottom || 0)) /
        2,
    };
  };

  // --------------------------------------------------
  // RIGHT CLICK - SELECT QUESTION
  // --------------------------------------------------

  const handleContextMenu = (
    event: React.MouseEvent<HTMLCanvasElement>
  ) => {
    event.preventDefault();

    if (!data?.coordinateMap?.pages) {
      return;
    }

    const page =
      data.coordinateMap.pages.find(
        (item: any) =>
          Number(item.pageNumber) === currentPage
      );

    if (!page) return;

    const rect =
      event.currentTarget.getBoundingClientRect();

    const displayX =
      event.clientX - rect.left;

    const displayY =
      event.clientY - rect.top;

    const actualX =
      displayX * (page.width / rect.width);

    const actualY =
      displayY * (page.height / rect.height);

    const region =
      page.regions?.find((item: any) => {
        if (!item.region) {
          return (
            actualY >= item.yTop &&
            actualY <= item.yBottom
          );
        }

        return (
          actualX >= item.region.x1 &&
          actualX <= item.region.x2 &&
          actualY >= item.region.y1 &&
          actualY <= item.region.y2
        );
      });

    if (!region) {
      setSelectedQuestion(null);
      return;
    }

    const qNo = String(region.qNo);

    const subPart =
      normalizePart(region.subPart);

    const question =
      findQuestionItem(qNo, subPart);

    const parentQuestion =
      (
        data?.examQuestions?.questions ??
        data?.questions?.questions ??
        data?.questions ??
        data?.exam?.questions ??
        []
      ).find(
        (item: any) =>
          String(item.qNo) === qNo
      );

    const maxMarks = Number(
      region.maxMarks ??
      question?.maxMarks ??
      parentQuestion?.maxMarks ??
      0
    );

    const coordinates =
      getRegionCoordinates(region, page);

    setSelectedQuestion({
      pageNumber: currentPage,
      qNo,
      subPart,
      maxMarks,
      x: coordinates.x || actualX,
      y: coordinates.y || actualY,
      screenX: event.clientX,
      screenY: event.clientY,
    });
  };

  // --------------------------------------------------
  // SAVE MARK
  // --------------------------------------------------

  const saveMark = async (
    awardedMarks: number
  ) => {
    if (!selectedQuestion || !answerId) {
      return;
    }

    if (
      awardedMarks < 0 ||
      awardedMarks > selectedQuestion.maxMarks
    ) {
      return;
    }

    try {
      setSaving(true);

      const params = {
        answerSheetId: answerId,
        pageNumber: selectedQuestion.pageNumber,
        qNo: selectedQuestion.qNo,
        subPart: selectedQuestion.subPart,
        awardedMarks,
        maxMarks: selectedQuestion.maxMarks,
        x: selectedQuestion.x,
        y: selectedQuestion.y,
      };

      await saveMarkApi(params);

      setSelectedQuestion(null);

      const marksResponse = await getMarksApi({
        answerSheetId: answerId,
      });

      setAllMarkData(
        normalizeMarksResponse(marksResponse)
      );
    } catch (error) {
      console.error(
        "Failed to save marks",
        error
      );
    } finally {
      setSaving(false);
    }
  };

  // --------------------------------------------------
  // SAVE QUESTION MARK FROM LEFT PANEL
  // --------------------------------------------------

  const finalSaveMark = async (
    awardedMarks: string,
    question: QuestionItem
  ) => {
    if (!answerId || !question) return;

    const key = getQuestionKey(
      question.qNo,
      question.subPart
    );

    if (awardedMarks === "") {
      setDraftMarks((prev) => ({
        ...prev,
        [key]: "",
      }));
      return;
    }

    const numericMarks = Number(awardedMarks);

    if (
      !Number.isFinite(numericMarks) ||
      numericMarks < 0 ||
      numericMarks > question.maxMarks
    ) {
      return;
    }

    const existingMark = allMarkData.find(
      (item: any) =>
        String(item.qNo) ===
        String(question.qNo) &&
        normalizePart(item.subPart) ===
        normalizePart(question.subPart)
    );

    const coordinateInfo = findRegion(
      question.qNo,
      question.subPart
    );

    const region =
      coordinateInfo?.region;

    const page =
      coordinateInfo?.page;

    const coordinates =
      region && page
        ? getRegionCoordinates(region, page)
        : null;

    const params = {
      answerSheetId: answerId,

      pageNumber:
        existingMark?.pageNumber ??
        page?.pageNumber ??
        1,

      qNo: question.qNo,

      subPart: question.subPart,

      awardedMarks: numericMarks,

      maxMarks: question.maxMarks,

      x:
        existingMark?.x ??
        coordinates?.x ??
        0,

      y:
        existingMark?.y ??
        coordinates?.y ??
        0,
    };

    try {
      setSaving(true);

      await saveMarkApi(params);

      const marksResponse = await getMarksApi({
        answerSheetId: answerId,
      });

      setAllMarkData(
        normalizeMarksResponse(marksResponse)
      );

      setDraftMarks((prev) => {
        const updated = { ...prev };
        delete updated[key];
        return updated;
      });
    } catch (error) {
      console.error(
        "Failed to save marks",
        error
      );
    } finally {
      setSaving(false);
    }
  };

  // --------------------------------------------------
  // LOGOUT
  // --------------------------------------------------

  const handleLogout = async () => {
    try {
      const response = await logoutApi();

      if (!response.success) {
        throw new Error("Logout failed");
      }

      window.location.replace("/");
    } catch (error) {
      console.error(error);
    }
  };

  // --------------------------------------------------
  // PAGE INPUT
  // --------------------------------------------------

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const totalPages = Number(
    data?.answerSheet?.totalPages ||
    pdf?.numPages ||
    1
  );

  const handlePageInput = () => {
    const page = Number(pageInput);

    if (
      Number.isInteger(page) &&
      page >= 1 &&
      page <= totalPages
    ) {
      setCurrentPage(page);
    } else {
      setPageInput(String(currentPage));
    }
  };

  // --------------------------------------------------
  // EXAM OPTIONS
  // --------------------------------------------------

  const examDropdownOptions =
    examOptions.length
      ? examOptions
      : [
        ...new Map(
          readyPdfs
            .filter((item: any) =>
              !filterBoard ||
              item.board === filterBoard
            )
            .map((item: any) => [
              String(item.examId),
              {
                _id: String(item.examId),
                name: `Exam ${String(
                  item.examId
                ).slice(-5)}`,
              },
            ])
        ).values(),
      ];

  // --------------------------------------------------
  // UI
  // --------------------------------------------------

  console.log(questionItems, 'questionItems');

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-slate-100">

      <header className="h-[68px] shrink-0 bg-slate-900 text-white px-6 flex items-center justify-between shadow-md">

        <div className="flex items-center gap-3">

          <div className="h-10 w-10 rounded-xl bg-blue-600 flex items-center justify-center">
            <FileText size={22} />
          </div>

          <div>
            <h1 className="text-lg font-bold tracking-wide">
              On-Screen Marking
            </h1>

            <p className="text-xs text-slate-400">
              Examiner Evaluation Workspace
            </p>
          </div>

        </div>

        <div className="flex items-center gap-5">

          <div className="text-right">
            <p className="text-sm font-semibold">
              {data?.exam?.name || "Select Examination"}
            </p>

            <p className="text-xs text-slate-400">
              {data?.answerSheet?.subject ||
                "Subject not selected"}
            </p>
          </div>

          <div className="h-8 w-px bg-slate-700" />

        </div>

      </header>

      {/* FILTER SECTION */}

      <div className="shrink-0 bg-white border-b border-slate-200 px-5 py-4 shadow-sm">
        <div className="grid grid-cols-5 gap-3">
          <select
            value={filterBoard}
            onChange={(e) =>
              handleBoardChange(e.target.value)
            }
            className="w-full rounded-lg cursor-pointer border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            <option value="">All Boards</option>

            {boardOptions.map((board: any) => (
              <option key={board} value={board} >
                {board}
              </option>
            ))}
          </select>

          {/* EXAM */}

          <select
            value={filterExam}
            onChange={(e) =>
              handleExamChange(e.target.value)
            }
            className="w-full rounded-lg cursor-pointer border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            <option value="">All Examinations</option>

            {examDropdownOptions.map(
              (exam: any) => (
                <option
                  key={exam._id}
                  value={exam._id}
                >
                  {exam.name}
                </option>
              )
            )}
          </select>

          {/* CLASS */}

          <select
            value={filterClass}
            onChange={(e) =>
              handleClassChange(e.target.value)
            }
            className="w-full rounded-lg cursor-pointer border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            <option value="">All Classes</option>

            {classOptions.map((cls: any) => (
              <option key={cls} value={cls}>
                Class {cls}
              </option>
            ))}
          </select>

          {/* SUBJECT */}

          <select
            value={filterSubject}
            onChange={(e) =>
              handleSubjectChange(e.target.value)
            }
            className="w-full rounded-lg cursor-pointer border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            <option value="">All Subjects</option>

            {subjectOptions.map(
              (subject: any) => (
                <option
                  key={subject}
                  value={subject}
                >
                  {subject}
                </option>
              )
            )}
          </select>

          {/* ANSWER SHEET */}

          <select
            value={answerId || ""}
            onChange={onChangeAnswerSheet}
            className="w-full rounded-lg cursor-pointer border border-blue-300 bg-blue-50 px-3 py-2.5 text-sm font-medium text-blue-800 outline-none focus:ring-2 focus:ring-blue-100"
          >
            <option value="">Select PDF</option>

            {filteredPdfs.map((item: any) => (
              <option
                key={item._id}
                value={item._id}
              >
                {item.originalFileName}
              </option>
            ))}
          </select>

        </div>

      </div>

      {/* MAIN WORKSPACE */}

      <div className="flex flex-1 min-h-0 w-full overflow-hidden">

        {/* LEFT QUESTION PANEL */}

        <div className="w-[30%] shrink-0 min-w-0 flex flex-col bg-white border-r border-slate-200">

          <div className="px-4 py-4 border-b bg-slate-50">

            <div className="flex items-center justify-between">

              <div>
                <h2 className="font-bold text-slate-800 text-base">
                  Question Marking
                </h2>

                <p className="text-xs text-slate-500 mt-1">
                  Enter marks for each question
                </p>
              </div>

              <span className="text-xs font-semibold bg-blue-100 text-blue-700 px-3 py-1.5 rounded-full">
                {questionItems.length} Questions
              </span>

            </div>

          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4">

            {!answerId && (
              <div className="text-center text-sm text-slate-400 py-10">
                Select an answer sheet to start marking.
              </div>
            )}

            {loading && (
              <div className="flex justify-center py-8">
                <Loader2 className="animate-spin text-blue-600" />
              </div>
            )}

            {!loading && answerId &&
              questionItems.length === 0 && (
                <div className="text-center text-sm text-slate-400 py-10">
                  No questions found for this subject.
                </div>
              )}

            <div
              className="grid gap-3"
              style={{
                gridTemplateColumns:
                  "repeat(auto-fill, minmax(105px, 1fr))",
              }}
            >

              {questionItems.map(
                (question, index) => {
                  const key = getQuestionKey(
                    question.qNo,
                    question.subPart
                  );

                  const savedMark =
                    allMarkData.find(
                      (item: any) =>
                        String(item.qNo) ===
                        String(question.qNo) &&
                        normalizePart(item.subPart) ===
                        normalizePart(question.subPart)
                    );

                  const value =
                    draftMarks[key] !== undefined
                      ? draftMarks[key]
                      : savedMark
                        ? String(savedMark.awardedMarks)
                        : "";

                  const isCompleted =
                    !!savedMark &&
                    draftMarks[key] === undefined;

                  return (
                    <div
                      key={`${key}-${index}`}
                      className={`
                        group relative rounded-xl border p-3
                        transition-all duration-200
                        hover:-translate-y-0.5 hover:shadow-md
                        ${isCompleted
                          ? "border-emerald-200 bg-emerald-50/70 hover:border-emerald-400"
                          : "border-orange-200 bg-orange-50/70 hover:border-orange-400"
                        }
                      `}
                    >

                      <div className="flex items-center justify-between mb-3">

                        <span className="text-sm font-bold text-gray-800">
                          Q {question.qNo}

                          {question.subPart !== "main" && (
                            <span className="text-gray-500 font-medium">
                              {" "}({question.subPart})
                            </span>
                          )}
                        </span>

                        {isCompleted ? (
                          <span className="flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-white">
                            <Check size={13} />
                          </span>
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-orange-500" />
                        )}

                      </div>

                      <input
                        type="text"
                        inputMode="decimal"
                        value={value}
                        disabled={!answerId || saving}
                        onChange={(e) => {
                          const val = e.target.value;

                          if (
                            val !== "" &&
                            !/^\d*\.?\d*$/.test(val)
                          ) {
                            return;
                          }

                          if (
                            val !== "" &&
                            Number(val) >
                            question.maxMarks
                          ) {
                            return;
                          }

                          setDraftMarks((prev) => ({
                            ...prev,
                            [key]: val,
                          }));
                        }}
                        onBlur={() => {
                          if (
                            draftMarks[key] !== undefined &&
                            draftMarks[key] !== ""
                          ) {
                            finalSaveMark(
                              draftMarks[key],
                              question
                            );
                          }
                        }}
                        className={`w-full text-center rounded-lg border bg-white py-2.5 text-lg font-bold outline-none transition-all ${isCompleted
                          ? "border-emerald-200 text-emerald-700 focus:border-emerald-500"
                          : "border-orange-200 text-orange-700 focus:border-orange-500"
                          }`}
                        placeholder="0"
                      />

                      <div className="flex items-center justify-between mt-2">

                        <span className="text-[10px] font-medium text-gray-500">
                          MAX: {question.maxMarks}
                        </span>

                        <span
                          className={`text-[10px] font-semibold ${isCompleted
                            ? "text-emerald-600"
                            : "text-orange-600"
                            }`}
                        >
                          {isCompleted
                            ? "Saved"
                            : "Pending"}
                        </span>

                      </div>

                    </div>
                  );
                }
              )}

            </div>

          </div>

          <div className="h-16 shrink-0 border-t border-gray-200 bg-white px-4 flex items-center justify-center gap-2">

            <button
              onClick={handleLogout}
              className="mr-auto flex cursor-pointer shrink-0 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-600 transition hover:border-red-300 hover:bg-red-100 active:scale-95"
            >
              <LogOut size={18} />
              Logout
            </button>

          </div>

        </div>

        {/* RIGHT PDF PANEL */}

        <div className="w-[70%] min-w-0 flex flex-col bg-slate-200">
          <div
            ref={pdfViewerRef}
            className="flex-1 min-h-0 overflow-auto p-5 flex justify-center items-start"
          >

            {answerId && !pdf && (
              <div className="flex items-center gap-2 text-sm text-slate-500 mt-10">
                <Loader2
                  size={18}
                  className="animate-spin"
                />
                Loading answer sheet...
              </div>
            )}

            {!answerId && (
              <div className="text-sm text-slate-500 mt-10">
                Select an answer sheet to view PDF.
              </div>
            )}

            <div
              ref={pageContainerRef}
              style={{
                position: "relative",
                display: "inline-block",
                background: "#fff",
                boxShadow:
                  "0 2px 10px rgba(0,0,0,.2)",
                lineHeight: 0,
              }}
            >

              <canvas
                ref={canvasRef}
                onContextMenu={handleContextMenu}
              />

              {/* SAVED MARKS */}

              {allMarkData
                .filter(
                  (mark: any) =>
                    Number(mark.pageNumber) ===
                    currentPage
                )
                .map((mark: any) => {
                  if (!currentPageData) {
                    return null;
                  }

                  const canvas = canvasRef.current;

                  if (!canvas) return null;

                  const rect =
                    canvas.getBoundingClientRect();

                  const left =
                    (Number(mark.x) /
                      currentPageData.width) *
                    rect.width;

                  const top =
                    (Number(mark.y) /
                      currentPageData.height) *
                    rect.height;

                  return (
                    <div
                      key={mark._id ||
                        `${mark.qNo}-${mark.subPart}`}
                      style={{
                        position: "absolute",
                        left: `${left}px`,
                        top: `${top}px`,
                        transform:
                          "translate(-50%, -50%)",
                        background: "#fff",
                        border: "2px solid red",
                        borderRadius: 5,
                        padding: "10px 28px",
                        fontSize: 14,
                        fontWeight: 700,
                        color: "red",
                        zIndex: 10,
                        pointerEvents: "none",
                        lineHeight: 1.2,
                      }}
                    >
                      {mark.awardedMarks}/{mark.maxMarks}
                    </div>
                  );
                })}

            </div>

          </div>

          {/* PDF PAGINATION */}

          <div className="h-16 shrink-0 border-t border-slate-200 bg-white px-4 flex items-center justify-center relative">

            {/* Left: Total Pages */}
            <div className="absolute left-4 flex items-center gap-1 text-sm font-semibold">
              <span className="text-xs font-medium">
                Total Pages
              </span>
              <span className="text-xs font-semibold">
                / {totalPages}
              </span>
            </div>

            {/* Center: Pagination */}
            <div className="flex justify-center items-center gap-3">

              <button
                disabled={!pdf || currentPage <= 1}
                onClick={() =>
                  setCurrentPage((page) => Math.max(1, page - 1))
                }
                className="flex items-center gap-2 rounded-lg cursor-pointer border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-100 transition"
              >
                <ChevronLeft size={16} />
                Previous
              </button>

              <div className="flex items-center gap-1 overflow-x-auto max-w-[45%]">
                {Array.from(
                  { length: totalPages },
                  (_, index) => index + 1
                )
                  .filter(
                    (page) =>
                      page >= currentPage - 2 &&
                      page <= currentPage + 2
                  )
                  .map((page) => (
                    <button
                      key={page}
                      onClick={() => setCurrentPage(page)}
                      className={`min-w-9 h-9 rounded-lg cursor-pointer border text-sm font-semibold transition ${currentPage === page
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-blue-50"
                        }`}
                    >
                      {page}
                    </button>
                  ))}
              </div>

              <input
                type="number"
                min={1}
                max={totalPages}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handlePageInput();
                }}
                className="w-14 rounded-lg cursor-pointer border-2 border-red-300 px-2 py-2 text-center text-sm outline-none focus:border-red-500"
              />

              <button
                disabled={!pdf || currentPage >= totalPages}
                onClick={() =>
                  setCurrentPage((page) => Math.min(totalPages, page + 1))
                }
                className="flex items-center gap-2 rounded-lg cursor-pointer border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-100 transition"
              >
                Next
                <ChevronRight size={16} />
              </button>

            </div>
          </div>
        </div>

      </div>

      {/* MARK POPUP */}

      {selectedQuestion && (
        <div
          style={{
            position: "fixed",
            left: Math.min(
              selectedQuestion.screenX,
              window.innerWidth - 260
            ),
            top: Math.min(
              selectedQuestion.screenY,
              window.innerHeight - 230
            ),
            transform: "translateY(5px)",
            background: "#fff",
            border: "1px solid #ccc",
            borderRadius: 8,
            boxShadow:
              "0 5px 25px rgba(0,0,0,.25)",
            padding: 15,
            zIndex: 1000,
            minWidth: 230,
          }}
        >

          <div className="font-bold text-base mb-2">
            Question {selectedQuestion.qNo}

            {selectedQuestion.subPart !== "main" &&
              ` (${selectedQuestion.subPart})`}
          </div>

          <div className="text-sm text-slate-600 mb-3">
            Maximum Marks:{" "}
            <strong>
              {selectedQuestion.maxMarks}
            </strong>
          </div>

          <div className="flex flex-wrap gap-2">

            {Array.from(
              {
                length:
                  Math.floor(
                    selectedQuestion.maxMarks * 2
                  ) + 1,
              },
              (_, index) => index / 2
            ).map((mark) => (
              <button
                key={mark}
                disabled={saving}
                onClick={() => saveMark(mark)}
                className="min-w-9 h-9 rounded-md border border-slate-300 text-sm font-semibold hover:bg-blue-600 hover:text-white hover:border-blue-600 disabled:opacity-50 transition"
              >
                {mark}
              </button>
            ))}

          </div>

          <button
            onClick={() =>
              setSelectedQuestion(null)
            }
            className="w-full mt-3 rounded-lg border border-slate-300 py-2 text-sm hover:bg-slate-100"
          >
            Cancel
          </button>

        </div>
      )}

      {/* LOADING */}

      {rendering && (
        <div className="fixed right-5 top-20 bg-white px-4 py-3 rounded-lg shadow-lg text-sm font-medium text-slate-700 z-50 flex items-center gap-2">
          <Loader2
            size={16}
            className="animate-spin text-blue-600"
          />
          Loading PDF page...
        </div>
      )}

    </div>
  );
}
