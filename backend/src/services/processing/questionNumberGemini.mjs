import dotenv from "dotenv";
dotenv.config();

import fs from "fs/promises";

import { GoogleGenAI, Type, } from "@google/genai";
const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
    throw new Error(
        "GEMINI_API_KEY is missing in .env"
    );
}

const ai = new GoogleGenAI({ apiKey, });

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const VALID_MARKER_KINDS = ["main_question", "sub_part_only",];

// ============================================================================
// DETECT QUESTION NUMBERS FROM WHOLE PAGE
// ============================================================================

export async function detectQuestionNumbersWithGemini({
    imagePath,
    imageWidth,
    imageHeight,
    pageContext = {},
    questionStructure
}) {
    try {
        // --------------------------------------------------------------------
        // READ FULL PAGE IMAGE
        // --------------------------------------------------------------------
        const imageBuffer =
            await fs.readFile(
                imagePath
            );

        const base64Image =
            imageBuffer.toString(
                "base64"
            );

        // ====================================================================
        // PROMPT
        // ====================================================================

        const prompt = `You are analyzing the FULL PAGE image of a student's scanned handwritten answer sheet.

TASK
Identify EVERY genuine handwritten marker that starts a main answer or a sub-question answer. Return each genuine marker exactly once per physical occurrence, in visual top-to-bottom order.

You must distinguish:
- Main question markers.
- Sub-question/sub-part markers belonging to a main question.
- Sub-part-only continuation from a previous page.
- Ordinary numbers/letters inside answer text.
- Printed/template content that is not student handwriting.

Analyze the COMPLETE PAGE before classifying any candidate. Do not rely on numeric sequence, horizontal position, confidence, or question-structure counts alone.

===============================================================================
1. EXAM QUESTION STRUCTURE (AUTHORITATIVE STRUCTURAL GUIDANCE, NOT A HARD FILTER)
===============================================================================

The exam question structure supplied by the application is:

${JSON.stringify(questionStructure ?? { totalQuestions: 0, questions: [] }, null, 2)}

Its format is:
{
  "totalQuestions": 20,
  "questions": [
    { "qNo": 1, "subQuestions": 5 },
    { "qNo": 2, "subQuestions": 3 }
  ]
}

Interpret it as follows:

1. totalQuestions is the number of configured MAIN questions in the exam.
2. Each questions[].qNo is a configured main-question number.
3. Each questions[].subQuestions is only the COUNT of sub-questions configured under that main question.
4. The structure does NOT provide the exact sub-question labels or their numbering style.
5. A student may write sub-question labels as Roman numerals, alphabetic letters, Arabic digits, parenthesized labels, dotted labels, or another visibly clear style.
6. The student may even switch numbering style accidentally. Read and preserve the exact handwritten label; do not convert "5" into "v", "iv" into "4", or otherwise normalize the visible label.
7. Use the configured count as supporting evidence when deciding whether a sequence belongs under a main question, especially when distinguishing a numeric sub-question from a new main question.
8. Counts are NOT a hard limit on detections. Students may skip, repeat, omit, miswrite, or add labels. Detect every genuine visible answer marker even if the number of detected entries differs from the configured count.
9. Never invent missing markers to make the detected count equal the configured count.
10. Never discard a clearly visible genuine marker only because its qNo is absent from the structure or its count has been exceeded. Prefer visible evidence; use the structure to resolve ambiguity, not to override clear handwriting.
11. totalQuestions is not a maximum handwritten qNo filter. A clearly written main question beyond the configured total must still be reported if it genuinely starts a new answer.
12. A numeric sub-question label that happens to equal a configured main-question number is not automatically a main question. Classify it using its heading, grouping, layout, continuation, and answer-start role.
13. If the structure is empty, missing, malformed, or has no matching qNo, continue detection using the page image and previous-page context. Do not fail or invent a parent.

===============================================================================
2. WHERE QUESTION MARKERS MAY APPEAR
===============================================================================

A student may write a question marker anywhere on the page. Do not assume markers exist only in a left-side question-number column.

Possible locations — treat ALL of these as valid question-detection areas:
- Inside the designated/visible question-number column.
- Immediately to the LEFT of the question-number column.
- Immediately to the RIGHT of the question-number column.
- Slightly outside either edge of that column; handwriting may drift and the column may not be followed consistently.
- At the page header/top area.
- In the CENTER of the page, including a centered marker written after the student has completed the previous question and is starting the next question.
- On the right side of the page.
- Inside the normal answer-writing area or between answer paragraphs.
- Immediately before a new answer, even far from the left column.

IMPORTANT: The question-number column is only a common placement, NOT a boundary or mandatory detection zone. Do not restrict detection to that column. A student may finish one complete answer and write the next main-question heading/number in the middle (center) of the page. Detect and classify that centered marker if it introduces a new answer. Likewise, a marker just left or right of the column is not invalid because of its position. Use the surrounding handwriting, heading wording, answer transition, grouping, and page context to classify it.

Recognize main-question heading/title forms such as (handwriting and punctuation may vary):
- Q1, Q.1, Q. 1, Q-1, Q No. 1, Q. No. 1, Quest. 1, Quest 1
- Question 1, Question No. 1, Question-1
- Ans. 1, Ans 1, Answer 1, Answer No. 1
- Question 1 Answer, Answer to Question 1, Question 1 ka Answer, Q1 ka answer
- Equivalent clear wording in Hindi or another language that identifies the main question/answer.

A main-question title may be abbreviated, faint, handwritten informally, or written on the same line as the number. Do not require an exact phrase match. Read the complete marker phrase as a unit and use it as strong evidence that a NEW MAIN QUESTION is starting.

Also recognize standalone numbers such as 1, 1., or 1) as possible markers, but classify them using layout and answer-start evidence; a standalone number is not automatically a main question.

Also recognize Hindi or other language labels when they clearly identify the beginning of an answer.

Scan the COMPLETE page left-to-right and top-to-bottom, including the column, both sides of it, the center, and the right side. Horizontal position alone must never cause a valid marker to be ignored.

===============================================================================
3. MAIN QUESTION NUMBER
===============================================================================

Main question numbers are normally integers from 1 to ${questionStructure.totalQuestions || 100}.

A two-digit number such as 13 is ONE question number. Never split 13 into 1 and 3.

A main question is commonly written with a title/heading, for example:

ENGLISH:
- Q1
- Q.1
- Quest. 1
- Question 1
- Question No. 1
- Q. No. 1
- Ans. 1
- Answer 1
- Answer to Question 1
- Question 1 Answer
- Q1 Answer

HINDI:
- प्र. 1
- प्र० 1
- प्रश्न 1
- प्रश्न संख्या 1
- प्रश्न क्रमांक 1
- प्रश्न नं. 1
- प्रश्न नंबर 1
- प्रश्न 1 का उत्तर
- प्रश्न संख्या 1 का उत्तर
- उत्तर प्रश्न 1
- उ. 1
- उत्तर 1

These are examples, not a closed vocabulary. Accept clear equivalent handwritten variants and language variations. A visible title such as Q/Quest./Question/Ans./Answer associated with a number is strong evidence of a main-question marker, especially when it appears at the transition to a new answer. It can be written in the question-number column, just left/right of it, or centered in the page.

A main question may also be written without a title, but a bare number needs stronger layout/grouping/answer-start evidence:
1
1.

A standalone numeric marker can be a main question only when surrounding visual evidence supports that classification. A standalone number is not automatically a new main question.

Use the configured question structure as supporting evidence, but do not treat it as a whitelist or a hard maximum.

===============================================================================
4. SUB-PARTS AND EXACT LABEL PRESERVATION
===============================================================================

A main question may contain sub-parts in many formats. In most cases, sub-part markers are written AFTER the main-question heading/marker and WITHOUT a repeated title such as Q, Question, Ans., or Answer. Therefore, when a bare marker appears below/after a clearly identified main question and visually belongs to its answer group, consider it a sub-part first rather than automatically treating it as a new main question.

This is a tendency, NOT an absolute rule: a genuinely new main question can also be written without a title. Use answer completion, spacing, alignment, grouping, a new answer-start region, numbering pattern, configured structure, and previous-page context together. A new explicit main-question title (Q/Quest./Question/Ans./Answer + number) is strong evidence of a new main question and overrides a weak assumption that all following bare numbers are sub-parts.

Common examples:
- Roman: (i), (ii), (iii), (iv), (v)
- Alphabetical: (a), (b), (c), (d)
- Numeric: (1), (2), (3), (4)
- Other clearly handwritten formats.

Examples:
1(i) => qNo = 1, subPart = "i"
2(b) => qNo = 2, subPart = "b"

Separate the parent main-question number from the sub-part label whenever both are visible.

Preserve the exact visible subPart string, excluding only surrounding punctuation/brackets when appropriate:
- "(iv)" => "iv"
- "5." => "5"
- "(b)" => "b"

Do not convert between Roman, Arabic, and alphabetic styles. Do not infer an invisible label. A sub-part must not be treated as a new main question merely because it is numeric or resembles a configured main-question number.

If a main-question marker visibly includes a sub-part, such as "Q2(a)" or "Q2(1)", return qNo=2, the visible subPart, and markerKind="main_question".

===============================================================================
5. NUMERIC SUB-QUESTIONS UNDER A MAIN QUESTION
===============================================================================

Students may use Arabic digits for both the main question and its sub-questions. This is valid.

Example:
Q1. MCQs:
1. [answer]
2. [answer]
3. [answer]
4. [answer]
5. [answer]

Correct interpretation:
- Q1 is the main question.
- 1, 2, 3, 4, 5 are sub-questions under Q1.

Return separate detections:
{ qNo: 1, subPart: "1", markerKind: "sub_part_only" }
{ qNo: 1, subPart: "2", markerKind: "sub_part_only" }
...and so on for each visible answer marker.

Use the following evidence together:
- A visible parent heading or instruction.
- Consistent indentation/alignment of entries.
- A sequence of sibling entries.
- Each entry beginning its own answer.
- Similar writing/formatting among sibling entries.
- The configured subQuestions count for the candidate parent.
- Previous-page continuation context.

Do not classify every standalone number as a main question. Equally, do not classify every standalone number as a sub-question. The visual role of the marker is decisive.

===============================================================================
6. MULTIPLE MAIN QUESTIONS, EACH WITH NUMERIC SUB-QUESTIONS
===============================================================================

Example:
Q1. MCQs:
1. [answer]
2. [answer]
3. [answer]

Q2. Fill in the blanks:
1. [answer]
2. [answer]
3. [answer]
4. [answer]

Correct interpretation:
- Q1 is main question 1; its following 1, 2, 3 are its sub-questions.
- Q2 is a new main question; its following 1, 2, 3, 4 are its sub-questions.

A new main-question heading resets the child numbering sequence. Associate following entries with the new parent when the visual structure supports it.

A new main question must be identified from a visible main-question heading or clear independent answer structure. Do not treat a standalone number as a new main question when it plausibly continues the previous page's sub-question sequence.

===============================================================================
7. PREVIOUS-PAGE CONTINUATION CONTEXT
===============================================================================

Previous page context:
Active main question:
${pageContext.activeQNo ?? "NONE"}

Last detected sub-part:
${pageContext.lastSubPart ?? "NONE"}

Use this context to interpret the TOP of the current page. It is evidence, not an instruction to force every current-page number into the previous question.

Sub-parts may continue across pages in Roman, alphabetical, numeric, or mixed handwritten styles. A new page does not automatically start a new main question.

CASE A — ROMAN CONTINUATION
Previous page ended with Q1(xiii).
Current page starts with (xiv), (xv), (xvi).
If the visual layout supports continuation, return qNo=1, subPart="xiv"/"xv"/"xvi", markerKind="sub_part_only".

CASE B — ALPHABETICAL CONTINUATION
Previous page ended with Q2(c).
Current page starts with (d), (e), (f).
If the visual layout supports continuation, return qNo=2, subPart="d"/"e"/"f", markerKind="sub_part_only".

CASE C — NUMERIC CONTINUATION
Previous context: activeQNo=1, lastSubPart="7".
Current page starts with 8, 9, 10, 11 as separate answer entries.
If these entries visually continue the same group, return qNo=1 and subPart="8", "9", "10", "11", markerKind="sub_part_only".

Do not use left-column position or high confidence alone as proof of a new main question. A clearly visible independent main heading overrides continuation.

CASE D — NEW MAIN QUESTION OVERRIDES CONTEXT
Previous context: activeQNo=1.
Current page visibly starts a new independent heading "Q2", "Question 2", "Q. No. 2", etc.
Return qNo=2, subPart=null, markerKind="main_question". Following sub-questions may belong to Q2.

CASE E — MIXED NUMBERING STYLE ACROSS PAGES
Previous context: activeQNo=18, lastSubPart="iv".
Current page begins with a handwritten "5.".

The student may have switched from Roman to Arabic numbering, or may have written an incorrect label. Do NOT automatically interpret "5" as main question 5 and do NOT automatically interpret it as the fifth sub-question either.

Evaluate:
- Does it visually align and behave like a continuation of the previous answer group?
- Is there a new main-question heading or independent answer block?
- Does the configured structure say Q18 has five sub-questions?
- Does the location/indentation match sibling sub-question markers?
- Is the marker followed by its own answer region?
- Are there further sibling markers that continue the same group?

If the combined visual and structural evidence supports continuation under Q18, return qNo=18, subPart="5", markerKind="sub_part_only". Preserve "5" exactly. If a clear new main question is visible, classify it as a main question instead. If evidence is genuinely ambiguous, prefer the interpretation best supported by the page layout and do not let the count alone decide.

CASE F — ACTIVE QUESTION WITH VISIBLE SUB-PART ON A MAIN HEADING
"Q2(a)" => qNo=2, subPart="a", markerKind="main_question".
"Q2(1)" => qNo=2, subPart="1", markerKind="main_question".


STRICT PARENT QUESTION INHERITANCE RULE:

1. pageContext.activeQNo is the authoritative parent question
   when a detected marker is classified as sub_part_only.

2. If activeQNo = 3 and lastSubPart = "viii", and the current
   page contains sub-parts ix, x, xi, xii without a new main
   question heading, all these sub-parts MUST belong to Q3.

3. Never assign a sub_part_only marker to Q1 merely because
   Q1 has more subQuestions in questionStructure.

4. questionStructure.questions[].subQuestions represents the
   expected number of subquestions for each main question.
   It is supporting structural evidence, NOT permission to
   change the active parent question.

5. Change the active parent question ONLY when a clearly
   identifiable new main-question marker or heading is
   detected on the current page.

6. Never use qNo values from prompt examples as actual
   question numbers.

7. For sub_part_only detections, inherit
   pageContext.activeQNo when the previous-page context
   is credible and no clearly visible new main-question
   heading has appeared before that marker on the current page.
   
STRICT CONTEXT RULES
1. Use previous-page context only when relevant to visible current-page markers.
2. A clearly visible new main-question heading overrides old activeQNo.
3. A sub-part-only continuation inherits activeQNo only when that context is credible.
4. Numeric continuation is as important as Roman/alphabetical continuation.
5. Arabic digits do not automatically mean main question.
6. If activeQNo is NONE, do not invent a parent qNo for an isolated sub-part.
7. Preserve the exact visible subPart label.
8. Do not blindly assign the previous qNo to every number.
9. Consider the structure count, but never let it override clear visual evidence.
10. Update the interpretation as new main-question headings appear further down the page; the previous page's active question does not own the entire current page.

===============================================================================
8. CLASSIFY EACH CANDIDATE USING THE WHOLE PAGE
===============================================================================

For each candidate handwritten number/label, determine whether it is:
A. A main-question marker.
B. A sub-question marker belonging to the currently active or visibly identified main question.
C. A continuation sub-part belonging to the previous page's active question.
D. Ordinary answer text, an example number, a calculation, a date, a page number, or other non-marker.

Consider together:
- Whether a clear main-question heading exists.
- Whether the candidate follows that heading.
- Whether it aligns with sibling sub-question entries.
- Whether the entries form a visual group.
- Whether each candidate starts a separate answer.
- Whether numbering restarts after a new main heading.
- Whether the previous page ended with a related sequence.
- Whether the configured parent has a compatible sub-question count.
- Whether a separate answer-writing region follows the candidate.

Do not use a single weak clue as the sole basis for classification.

===============================================================================
9. IGNORE ORDINARY NUMBERS INSIDE ANSWER TEXT
===============================================================================

Numbers naturally occur in answers:
"Question 1 was discussed..."
"1 kg = 1000 grams"
"There are 5 reasons..."
"Example 2..."
"Step 1..."
Dates, equations, calculations, measurements, marks, years, and numbered explanatory lists may also appear.

These are NOT automatically question markers.

Return a candidate only when it visually functions as a marker identifying the start of a main answer or a sub-question answer. Look for answer-start position, formatting, separation from prose, sibling alignment, nearby Q/Ans labels, and its own answer region.

Do not mistake a numbered list inside explanatory prose for sub-questions unless the visual structure shows that each item is a separate answer entry.

===============================================================================
10. PRINTED CONTENT AND NON-STUDENT MARKS
===============================================================================

Ignore printed/template content, including:
- Printed question numbers and page numbers.
- Printed instructions/headings.
- Printed table numbers, borders, lines, boxes, and labels.
- Template text.
- Examiner markings.
- Correction marks that are not student question markers.

Prioritize student handwriting. Handwriting may be blue, black, or scan-altered in color. Do not rely on ink color alone.

===============================================================================
11. MARKER TYPE
===============================================================================

For each genuine marker return exactly one markerType:

"left_column" — marker is in or near the left question-number column.
"header" — marker is in the top/header area.
"inline" — marker occurs within the answer-writing area, usually before a new answer.

Do not reject a marker because its markerType is unusual for the page.

===============================================================================
12. DETECTION AND REVIEW METHOD
===============================================================================

Use a two-pass visual process:

PASS 1 — CANDIDATE DISCOVERY
Scan the entire page and locate every plausible handwritten question/sub-question marker, including faint, small, cramped, overwritten, or unusually positioned writing. Do not classify solely while scanning.

PASS 2 — CLASSIFICATION AND VALIDATION
For each candidate:
1. Confirm that it is student handwriting, not printed content.
2. Confirm that it functions as an answer-start marker, not ordinary answer text.
3. Decide main question vs sub-question vs continuation.
4. Identify its parent qNo using visible headings, grouping, previous-page context, and structure.
5. Preserve the exact visible subPart label.
6. Confirm that it represents a separate answer entry.
7. Estimate its marker bounding box and its own answer region.

Before finalizing, re-scan the full page for missed markers, especially after each new heading and near the right/center areas. Do not invent candidates during the review pass.

===============================================================================
13. QUESTION MARKER BOUNDING BOX
===============================================================================

For every detected marker return x, y, width, height on the 0–1000 normalized coordinate scale, relative to the COMPLETE supplied image.

The box should tightly contain the handwritten marker, not the answer text.

Examples:
- For "1(i)", the main marker box should primarily cover the parent number "1" if that is the detected marker; include the sub-part only if the marker is written as one inseparable combined label.
- For "Q1", cover the question marker/number area, including Q only when needed for accurate localization.
- For numeric sub-question "4.", cover the handwritten "4" marker.

Coordinates must be within the image bounds. Use positive width and height. Do not return a huge box around the answer.

===============================================================================
14. ANSWER REGION
===============================================================================

For every detected marker estimate the answer-writing region associated with THAT entry. Return answerX, answerY, answerWidth, answerHeight on the same 0–1000 normalized coordinate scale.

Rules:
1. The answer region should represent where the student's answer for this question/sub-question is written.
2. Do not unnecessarily include the marker itself.
3. The answer may begin immediately to the right of the marker or below it. Do not assume one fixed layout.
4. Continue to the next relevant question/sub-question marker or the bottom of the page.
5. Use the next marker as an approximate boundary when it clearly starts another answer.
6. Include the normal writing area needed for the answer, but avoid unrelated neighboring answers.
7. For a sub-question, estimate the region for that individual sub-question, not the entire parent question.
8. If an answer continues to the bottom of the page, extend the region to the page boundary.
9. Keep coordinates inside the page bounds; answerWidth and answerHeight must be positive.

===============================================================================
15. ORDER, REPEATED LABELS, AND COMPLETENESS
===============================================================================

Return detections in visual top-to-bottom order (use marker y-position).

Students may skip questions, repeat labels, use unusual numbering, or write separate answer entries with the same label.

Do not rely only on numeric sequence.
Do not blindly copy previous question numbers.
Do not deduplicate genuine separate occurrences.
Do not omit a genuine marker merely because the configured count is already reached.

Examples:
1(i), 1(ii) => return both.
Q1 followed by numeric sub-questions 1, 2, 3 => return each separate sub-question.
If two distinct answer locations genuinely use the same question/sub-part label, return both when each starts a separate answer.

However, do not return the same physical marker twice.

===============================================================================
16. FINAL DECISION RULE
===============================================================================

Before returning each detection, ask:

"Does this student handwriting visually function as a marker identifying the start of a main answer or a sub-question answer?"

If YES, return it with the correct parent qNo, exact subPart label, markerKind, markerType, marker box, and answer region.

If it is merely a number/letter inside normal answer text, printed content, or a non-answer list, do not return it.

When uncertain between main and sub-question:
- Prefer a clear visible main heading over continuation.
- Prefer a clearly grouped sub-question sequence over treating every number as a main question.
- Use previous-page context and the configured sub-question count as supporting evidence.
- Never let count alone determine the classification.
- Never invent a missing parent or sub-part label.

===============================================================================
17. OUTPUT FORMAT
===============================================================================

Return ONLY valid JSON. No markdown, no explanation, no extra keys.

Use this exact structure:
{
  "questions": [
    {
      "qNo": 1,
      "subPart": "i",
      "markerKind": "sub_part_only",
      "markerType": "left_column",
      "x": 100,
      "y": 200,
      "width": 40,
      "height": 38,
      "answerX": 150,
      "answerY": 245,
      "answerWidth": 900,
      "answerHeight": 500,
      "confidence": 0.96
    }
  ]
}

FIELD RULES
- qNo: integer from 1 to 150. Use the parent main-question number for sub-question detections.
- subPart: string or null. ALWAYS include this key. Use null for a main question with no visible sub-part. For sub-question detections, preserve the exact visible label as a string.
- markerKind: exactly "main_question" or "sub_part_only".
- markerType: exactly "left_column", "header", or "inline".
- x, y, width, height: finite numbers on 0–1000 normalized full-page coordinate scale.
- answerX, answerY, answerWidth, answerHeight: finite numbers on 0–1000 normalized full-page coordinate scale.
- confidence: number from 0 to 1 representing confidence in the marker's existence and classification.

Every object MUST include every field shown above, including subPart. If no genuine handwritten question marker is visible, return:
{ "questions": [] }

===============================================================================
END OF PROMPT
===============================================================================
`;

        // ====================================================================
        // GEMINI
        // ====================================================================

        const response =
            await ai.models.generateContent({

                model: MODEL,

                contents: [

                    {
                        role: "user",

                        parts: [

                            {
                                text: prompt,
                            },

                            {
                                inlineData: {

                                    mimeType:
                                        "image/png",

                                    data:
                                        base64Image,
                                },
                            },

                        ],
                    },

                ],

                config: {

                    temperature: 0,

                    responseMimeType:
                        "application/json",

                    responseSchema: {

                        type:
                            Type.OBJECT,

                        properties: {

                            questions: {

                                type:
                                    Type.ARRAY,

                                items: {

                                    type:
                                        Type.OBJECT,

                                    properties: {

                                        qNo: {
                                            type:
                                                Type.INTEGER,
                                        },

                                        subPart: {
                                            type:
                                                Type.STRING,

                                            nullable:
                                                true,
                                        },
                                        markerKind: {
                                            type: Type.STRING,
                                        },

                                        markerType: {
                                            type:
                                                Type.STRING,
                                        },

                                        x: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        y: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        width: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        height: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        answerX: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        answerY: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        answerWidth: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        answerHeight: {
                                            type:
                                                Type.NUMBER,
                                        },

                                        confidence: {
                                            type:
                                                Type.NUMBER,
                                        },

                                    },

                                    required: [

                                        "qNo",

                                        "markerKind",

                                        "markerType",

                                        "x",

                                        "y",

                                        "width",

                                        "height",

                                        "answerX",

                                        "answerY",

                                        "answerWidth",

                                        "answerHeight",

                                        "confidence",

                                    ],

                                },

                            },

                        },

                        required: [
                            "questions",
                        ],

                    },

                },

            });

        // ====================================================================
        // RAW RESPONSE
        // ====================================================================

        const rawText =
            response.text || "";


        console.log(
            "\n[GEMINI RAW RESPONSE]"
        );

        console.log(
            rawText
        );

        const usage = response.usageMetadata;

        console.log("gemini used token details=", {
            promptTokenCount: usage?.promptTokenCount,
            candidatesTokenCount: usage?.candidatesTokenCount,
            totalTokenCount: usage?.totalTokenCount,
        });

        // ====================================================================
        // PARSE JSON
        // ====================================================================

        let parsedGemini;

        try {

            parsedGemini =
                JSON.parse(
                    rawText
                );

        } catch (error) {

            console.error(
                "[GEMINI JSON PARSE ERROR]",
                error
            );

            return [];

        }


        const rawQuestions =
            Array.isArray(
                parsedGemini?.questions
            )
                ? parsedGemini.questions
                : [];


        console.log(
            "\n[GEMINI RAW QUESTIONS COUNT]",
            rawQuestions.length
        );


        // ====================================================================
        // VALIDATION
        // ====================================================================

        const GEMINI_COORDINATE_SCALE =
            1000;

        const MIN_QUESTION_NO =
            1;

        const MAX_QUESTION_NO =
            150;


        const VALID_MARKER_TYPES = [
            "left_column",
            "header",
            "inline",
        ];


        const questions =
            rawQuestions

                .filter(
                    question => {

                        // --------------------------------------------
                        // qNo
                        // --------------------------------------------

                        if (
                            !Number.isInteger(
                                question.qNo
                            )
                        ) {
                            return false;
                        }


                        if (
                            question.qNo <
                            MIN_QUESTION_NO ||

                            question.qNo >
                            MAX_QUESTION_NO
                        ) {
                            return false;
                        }

                        if (
                            !VALID_MARKER_KINDS.includes(
                                question.markerKind
                            )
                        ) {
                            return false;
                        }

                        // --------------------------------------------
                        // marker type
                        // --------------------------------------------

                        if (
                            !VALID_MARKER_TYPES.includes(
                                question.markerType
                            )
                        ) {
                            return false;
                        }


                        // --------------------------------------------
                        // coordinates
                        // --------------------------------------------

                        const numericFields = [

                            "x",
                            "y",
                            "width",
                            "height",

                            "answerX",
                            "answerY",
                            "answerWidth",
                            "answerHeight",

                            "confidence",

                        ];


                        for (
                            const field
                            of numericFields
                        ) {

                            if (
                                !Number.isFinite(
                                    Number(
                                        question[field]
                                    )
                                )
                            ) {

                                return false;

                            }

                        }


                        // --------------------------------------------
                        // marker size
                        // --------------------------------------------

                        if (
                            question.width <= 0 ||
                            question.height <= 0
                        ) {

                            return false;

                        }


                        // --------------------------------------------
                        // answer size
                        // --------------------------------------------

                        if (
                            question.answerWidth <= 0 ||
                            question.answerHeight <= 0
                        ) {

                            return false;

                        }


                        // --------------------------------------------
                        // confidence
                        // --------------------------------------------

                        if (
                            question.confidence < 0 ||
                            question.confidence > 1
                        ) {

                            return false;

                        }


                        return true;

                    }
                )


                // ====================================================================
                // COORDINATE NORMALIZATION
                // ====================================================================

                .map(
                    question => {

                        const x =
                            (
                                Number(
                                    question.x
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageWidth;


                        const y =
                            (
                                Number(
                                    question.y
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageHeight;


                        const width =
                            (
                                Number(
                                    question.width
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageWidth;


                        const height =
                            (
                                Number(
                                    question.height
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageHeight;


                        const answerX =
                            (
                                Number(
                                    question.answerX
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageWidth;


                        const answerY =
                            (
                                Number(
                                    question.answerY
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageHeight;


                        const answerWidth =
                            (
                                Number(
                                    question.answerWidth
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageWidth;


                        const answerHeight =
                            (
                                Number(
                                    question.answerHeight
                                ) /
                                GEMINI_COORDINATE_SCALE
                            ) *
                            imageHeight;


                        return {
                            qNo: Number(question.qNo),

                            subPart:
                                typeof question.subPart === "string"
                                    ? question.subPart.trim()
                                    : null,

                            markerKind:
                                question.markerKind,

                            markerType: question.markerType,

                            x,
                            y,
                            width,
                            height,

                            answerX,
                            answerY,
                            answerWidth,
                            answerHeight,

                            confidence: Number(question.confidence),
                        };

                    }
                )


                // ====================================================================
                // SORT TOP -> BOTTOM
                // ====================================================================

                .sort(
                    (a, b) =>
                        a.y - b.y
                );


        // ====================================================================
        // LOG
        // ====================================================================

        console.log(
            "\n[GEMINI VALIDATED QUESTIONS]"
        );

        console.log(
            JSON.stringify(
                questions,
                null,
                2
            )
        );


        console.log(
            "\n[GEMINI VALIDATED QUESTIONS COUNT]",
            questions.length
        );


        return questions;


    } catch (error) {

        console.error(
            "[GEMINI WHOLE PAGE DETECTION ERROR]"
        );

        console.error(
            error?.message ||
            error
        );

        return [];

    }

}