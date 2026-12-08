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
const VALID_MARKER_KINDS = [ "main_question", "sub_part_only", ];

// ============================================================================
// DETECT QUESTION NUMBERS FROM WHOLE PAGE
// ============================================================================

export async function detectQuestionNumbersWithGemini({
    imagePath,
    imageWidth,
    imageHeight,
    pageContext = {},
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

        const prompt = `
You are analyzing the FULL PAGE image of a student's scanned handwritten
answer sheet.

Your task is to identify EVERY genuine handwritten question marker
that identifies the beginning or continuation of a student's answer.

You must distinguish between:
1. Main question numbers.
2. Sub-question numbers belonging to a main question.
3. Sub-part-only continuation from a previous page.
4. Ordinary numbers appearing inside normal answer text.

Analyze the COMPLETE PAGE visually before making any classification.

===============================================================================
1. QUESTION NUMBER LOCATIONS
===============================================================================

A student may write a question number ANYWHERE on the page.

Do NOT assume that question numbers only exist in the left-side
question-number column.

Possible locations:

1. Left-side question-number column.
2. Slightly left or right of that column.
3. Page header / top area.
4. Center of the page.
5. Right side of the page.
6. Inside the normal answer-writing area.
7. Between two answer paragraphs.
8. Immediately before a new answer, even if far from the left column.

Examples of valid question markers:

Q1
Q.1
Q. 1
Q. No. 1
Q No 1
Question 1
Ans 1
Answer 1
1
1.
1)

Also recognize Hindi or other language question labels when
they clearly identify the beginning of an answer.

The horizontal position of a question number must NOT be a
reason to ignore it.

Scan the COMPLETE PAGE from left to right and top to bottom.

===============================================================================
2. VALID MAIN QUESTION NUMBERS
===============================================================================

Main question numbers are integers from 1 to 150.

A two-digit number such as 13 is ONE question number.

Never split 13 into 1 and 3.

A main question can be written as:

Q1
Q.1
Question 1
Ans 1
Answer 1
1
1.

A standalone numeric marker can be a main question only when
the surrounding visual context supports that classification.

===============================================================================
3. SUB-PARTS
===============================================================================

A main question may contain sub-parts.

Common formats include:

Roman:
(i), (ii), (iii), (iv)

Alphabetical:
(a), (b), (c), (d)

Numeric:
(1), (2), (3), (4)

Other handwritten formats may also exist.

Examples:

1(i)
1(ii)
1(iii)

2(a)
2(b)
2(c)

For 1(i):

qNo = 1
subPart = "i"

For 2(b):

qNo = 2
subPart = "b"

The Arabic main question number and the sub-part must
be identified separately.

A sub-part must NOT be treated as a new main question.

===============================================================================
4. NUMERIC SUB-QUESTIONS UNDER A MAIN QUESTION
===============================================================================

IMPORTANT:

A student may write the MAIN QUESTION NUMBER using numeric digits
and also write its SUB-QUESTIONS using numeric digits.

This is a valid answer-sheet writing pattern.

The student may use numeric digits instead of Roman numerals
or alphabetical letters.

Example:

Q1. MCQs:

1. [Student answer]
2. [Student answer]
3. [Student answer]
4. [Student answer]
5. [Student answer]

In this situation:

Q1 is the MAIN QUESTION.

Numbers 1, 2, 3, 4, 5 are its NUMERIC SUB-QUESTIONS.

Return:

{
  "qNo": 1,
  "subPart": "1",
  "markerKind": "sub_part_only"
}

{
  "qNo": 1,
  "subPart": "2",
  "markerKind": "sub_part_only"
}

{
  "qNo": 1,
  "subPart": "3",
  "markerKind": "sub_part_only"
}

Continue similarly for all visible numeric sub-questions.

IMPORTANT:

Do not classify every standalone number as a new main question.

Use the main question heading, nearby instructions, visual grouping,
indentation, numbering style and answer continuity to identify
whether a numeric marker is a sub-question.

Numeric sub-question labels must be preserved exactly as strings.

===============================================================================
5. MULTIPLE MAIN QUESTIONS WITH NUMERIC SUB-QUESTIONS
===============================================================================

Example:

Q1. MCQs:

1. [Answer]
2. [Answer]
3. [Answer]

Q2. Fill in the blanks:

1. [Answer]
2. [Answer]
3. [Answer]
4. [Answer]

Correct interpretation:

Q1 is MAIN QUESTION 1.

Numbers 1, 2, 3 below Q1 are its sub-questions.

Q2 is a NEW MAIN QUESTION.

Numbers 1, 2, 3, 4 below Q2 are its sub-questions.

Return:

For the first group:

qNo = 1
subPart = "1", "2", "3"

For the second group:

qNo = 2
subPart = "1", "2", "3", "4"

When a new main question is clearly identified,
its number becomes the active main question number.

The numeric sub-question sequence may restart under a new main question.

IMPORTANT:

A new main question must be identified from its actual
main-question heading or clear independent structure.

A standalone numeric marker must not automatically be
treated as a new main question when it continues the
previous page's numeric sub-question sequence.

===============================================================================
6. PREVIOUS PAGE CONTINUATION CONTEXT
===============================================================================

Previous page context:

Active main question:
${pageContext.activeQNo ?? "NONE"}

Last detected sub-part:
${pageContext.lastSubPart ?? "NONE"}

IMPORTANT:

A question's sub-parts may continue from one page to the next.

This applies to:
1. Roman sub-parts.
2. Alphabetical sub-parts.
3. Numeric sub-questions.

Do NOT assume that a new page automatically starts a new main question.

-------------------------------------------------------------------------------
CASE A: ROMAN SUB-PART CONTINUATION
-------------------------------------------------------------------------------

Previous page ended with:

Q1 (xiii)

Current page starts with:

(xiv)
(xv)
(xvi)

Return:

qNo = previous active main question number
subPart = "xiv", "xv", "xvi"
markerKind = "sub_part_only"

-------------------------------------------------------------------------------
CASE B: ALPHABETICAL SUB-PART CONTINUATION
-------------------------------------------------------------------------------

Previous page ended with:

Q2 (c)

Current page starts with:

(d)
(e)
(f)

Return:

qNo = 2
subPart = "d", "e", "f"
markerKind = "sub_part_only"


-------------------------------------------------------------------------------
CASE C: NUMERIC SUB-QUESTION CONTINUATION — HIGH PRIORITY RULE
-------------------------------------------------------------------------------

This is a critical rule. Previous page context must be used
to identify numeric sub-question continuation.

Previous page context:

activeQNo = 1
lastSubPart = "7"

Current page starts with:

8. [Answer]
9. [Answer]
10. [Answer]
11. [Answer]

EXPECTED INTERPRETATION:

8, 9, 10 and 11 are numeric sub-questions continuing
under MAIN QUESTION 1.

Return:

For 8:
qNo = 1
subPart = "8"
markerKind = "sub_part_only"

For 9:
qNo = 1
subPart = "9"
markerKind = "sub_part_only"

For 10:
qNo = 1
subPart = "10"
markerKind = "sub_part_only"

For 11:
qNo = 1
subPart = "11"
markerKind = "sub_part_only"

IMPORTANT PRIORITY RULE:

When all these conditions are satisfied:

1. activeQNo is available.
2. lastSubPart is a numeric string.
3. The first numeric marker on the current page is
   exactly the next number after lastSubPart.
4. Subsequent markers follow the same numeric sequence.
5. There is no clearly identifiable new main-question heading.

THEN:

Treat the numeric sequence as continuation of the
previous main question.

DO NOT classify these markers as new main questions.

DO NOT change activeQNo.

DO NOT use left_column position alone as evidence
of a new main question.

DO NOT use high confidence alone as evidence
of a new main question.

All subsequent numeric markers belonging to the same
continuous group must remain sub-parts of the previous
active main question.

EXPLICIT NEW MAIN QUESTION OVERRIDE:

Previous context:
activeQNo = 1
lastSubPart = "7"

Current page visibly contains:

Q8
Question 8
Q. No. 8
Ans 8

AND the visual structure clearly identifies this as
a new independent main question.

Then return:

qNo = 8
subPart = null
markerKind = "main_question"

A standalone number "8" by itself must NOT override
the previous numeric continuation context.

IMPORTANT:

The fact that a marker is written in the left column
does not automatically make it a main question.

Use the visible heading, numbering sequence, indentation,
answer grouping and page continuity together.

-------------------------------------------------------------------------------
CASE D: NEW MAIN QUESTION OVERRIDES PREVIOUS CONTEXT
-------------------------------------------------------------------------------

Previous context:

activeQNo = 1

Current page clearly shows:

Q2

Return:

qNo = 2
subPart = null
markerKind = "main_question"

The newly identified main question becomes the active question.

Its subsequent sub-questions must be associated with Q2
when the visual structure supports that interpretation.

-------------------------------------------------------------------------------
CASE E: MAIN QUESTION WITH A VISIBLE SUB-PART
-------------------------------------------------------------------------------

If the student writes:

Q2 (a)

Return:

qNo = 2
subPart = "a"
markerKind = "main_question"

Similarly, if the student writes:

Q2 (1)

Return:

qNo = 2
subPart = "1"
markerKind = "main_question"

-------------------------------------------------------------------------------
STRICT CONTINUATION RULES
-------------------------------------------------------------------------------

1. Use previous page context only when it is relevant to the
   visible current-page detections.

2. A visible new main question overrides the previous activeQNo.

3. A visible sub-part-only continuation inherits the previous
   activeQNo when that context is valid.

4. Numeric continuation is equally important as Roman and
   alphabetical continuation.

5. Never treat a numeric sub-part as a main question merely
   because it is written using Arabic digits.

6. If activeQNo is NONE, do not invent a parent question number.

7. Preserve the exact visible sub-part label.

8. Do not blindly assign the previous question number to every
   number on the current page.

9. Use visual structure, headings, answer continuity and
   numbering sequence together.

===============================================================================
7. DISTINGUISH MAIN QUESTIONS FROM SUB-QUESTIONS
===============================================================================

Before classifying a numeric marker, inspect the complete
surrounding visual context.

Consider:

1. Whether a clear main question heading exists.
2. Whether the number appears immediately below that heading.
3. Whether multiple entries have consistent indentation.
4. Whether entries follow a continuous vertical sequence.
5. Whether each entry has its own answer-writing area.
6. Whether the numeric sequence restarts after a new main question.
7. Whether the previous page ended with a related sub-question.
8. Whether a clearly separate new main question has started.

A numeric sequence such as:

1, 2, 3, 4, 5

does NOT automatically represent five main questions.

It may represent five sub-questions under one main question.

However, do not blindly classify every number as a sub-question.
Use the complete visual context.

===============================================================================
8. OPTIONAL SUB-PART FIELD
===============================================================================

The subPart field is OPTIONAL.

If a main question has no visible sub-part:

subPart = null

If a Roman sub-part is visible:

subPart = "i", "ii", "iii", etc.

If an alphabetical sub-part is visible:

subPart = "a", "b", "c", etc.

If a numeric sub-question is visible:

subPart = "1", "2", "3", etc.

Always preserve the exact visible sub-part label as a STRING.

Never invent a sub-part label.

A valid main question does NOT need to have any sub-parts.

===============================================================================
9. IGNORE NORMAL NUMBERS INSIDE ANSWER TEXT
===============================================================================

Numbers can naturally occur inside handwritten answer text.

Examples:

"Question 1 was discussed..."

"1 kg = 1000 grams"

"There are 5 reasons..."

"Example 2..."

These numbers are NOT automatically question markers.

Only identify a number as a question marker when the surrounding
visual context indicates that it identifies the beginning of
an answer or a sub-question entry.

Consider:

- Position.
- Nearby words such as Q, Question, Ans, Answer.
- Question-number formatting.
- Whether it appears at the beginning of a new answer.
- Whether it visually separates one answer from another.
- Whether it appears in a question-number column.
- Whether it is part of an established sub-question sequence.

===============================================================================
10. PRINTED CONTENT
===============================================================================

The answer sheet may contain printed/template content.

IGNORE:

- Printed question numbers.
- Printed instructions.
- Printed headings.
- Printed page numbers.
- Printed table numbers.
- Printed borders.
- Printed lines.
- Printed boxes.
- Printed labels.
- Template text.
- Examiner markings.
- Red/black correction marks if they are not student question markers.

PRIORITIZE STUDENT HANDWRITING.

Student handwriting may be blue, black or another scan-altered color.

===============================================================================
11. QUESTION MARKER TYPE
===============================================================================

For every genuine question marker return one markerType:

"left_column"
"header"
"inline"

Meaning:

left_column:
Question number is in or near the left question-number column.

header:
Question number is in the top/header area.

inline:
Question number occurs inside the answer-writing area,
usually before the student starts the next answer.

===============================================================================
12. QUESTION NUMBER BOUNDING BOX
===============================================================================

For every detected question marker return its bounding box.

x:
left coordinate

y:
top coordinate

width:
width

height:
height

The bounding box should contain the handwritten question marker.

For:

1(i)

the main bounding box should primarily cover "1".

For:

Q1

the bounding box should cover the question marker/number area,
including Q only if necessary for accurate localization.

For a numeric sub-question such as:

4.

the bounding box should cover the numeric sub-question marker "4".

Do NOT create a huge bounding box covering the answer text.

===============================================================================
13. ANSWER REGION
===============================================================================

For every detected question marker, estimate the answer-writing
region associated with that entry.

Return:

answerX
answerY
answerWidth
answerHeight

The answer region should represent the area where the student's
answer for that question or sub-question is written.

IMPORTANT:

1. Do NOT unnecessarily include the question marker itself.

2. The answer region should generally begin immediately AFTER
   the question marker or below it.

3. Continue until the next relevant question/sub-question marker
   or the bottom of the page.

4. If the next marker exists, use it as the approximate boundary.

5. The answer region can include the normal left/right writing area.

6. Do not assume that the answer always starts immediately to
   the right of the question marker.

7. The student may begin writing below the marker.

8. For a sub-question, estimate the answer region for that
   individual sub-question, not the entire parent question.

===============================================================================
14. QUESTION ORDER AND DUPLICATES
===============================================================================

Return detections in visual top-to-bottom order.

Do NOT rely only on numeric sequence.

The student may skip questions.

The same main question number may appear multiple times
because of sub-parts or separate answer entries.

Do NOT blindly copy previous question numbers.

Do NOT deduplicate genuine separate occurrences.

Examples:

1(i)
1(ii)

must return both detections.

Numeric sub-questions:

Q1:
1
2
3

must return three separate detections with:

qNo = 1
subPart = "1", "2", "3"

If two separate answer entries genuinely contain the same
question/sub-part label, return both when they represent
separate answer locations.

===============================================================================
15. IMPORTANT DECISION RULE
===============================================================================

Before returning a detection, ask:

"Does this handwriting visually function as a marker identifying
the start of a main answer or a sub-question answer?"

If YES:
return it.

If it is merely a number occurring inside normal answer text:
DO NOT return it.

Do not ignore valid question markers because of their horizontal
position or because they use an unusual numbering format.

===============================================================================
16. OUTPUT
===============================================================================

Return ONLY JSON.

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

FIELD RULES:

qNo:
Integer from 1 to 150.

subPart:
String or null. Optional in meaning, but include the field
in the JSON response. Use null when no sub-part is visible.

markerKind:
"main_question" or "sub_part_only".

markerType:
"left_column", "header" or "inline".

Coordinates:
Numeric values normalized to the 0–1000 coordinate scale.

confidence:
Number between 0 and 1.

If no genuine question marker is visible:

{
  "questions": []
}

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