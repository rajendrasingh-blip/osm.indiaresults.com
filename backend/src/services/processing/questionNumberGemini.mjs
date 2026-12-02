import dotenv from "dotenv";
dotenv.config();

import fs from "fs/promises";

import {
    GoogleGenAI,
    Type,
} from "@google/genai";


const apiKey =
    process.env.GEMINI_API_KEY;

if (!apiKey) {
    throw new Error(
        "GEMINI_API_KEY is missing in .env"
    );
}


const ai =
    new GoogleGenAI({
        apiKey,
    });


const MODEL =
    process.env.GEMINI_MODEL ||
    "gemini-3.5-flash-lite";

const VALID_MARKER_KINDS = [
    "main_question",
    "sub_part_only",
];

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

Your task is to identify EVERY genuine MAIN QUESTION NUMBER that marks
the START of a student's answer on this page.

The student may write the question number in DIFFERENT locations.

IMPORTANT:
Do NOT assume that question numbers only exist in a question-number column.

A question number can appear in ANY of these three situations:

1. LEFT QUESTION-NUMBER COLUMN
   - Inside the question-number column
   - Slightly to the left of the column
   - Slightly to the right of the column
   - Minor alignment/position variation is allowed

2. PAGE HEADER / TOP AREA
   Examples:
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
   etc.

3. INSIDE THE ANSWER AREA
   After finishing one answer, the student may write the next
   question number somewhere in the middle or right side of the page
   before starting the next answer.

Examples:

Q1
[answer text...]

Q2
[answer text...]

or:

1
[answer text...]

2
[answer text...]

or:

Answer 1
[answer text...]

Answer 2
[answer text...]

or:

1(i)
[answer text...]

1(ii)
[answer text...]

2(a)
[answer text...]


===============================================================================
VALID QUESTION NUMBERS
===============================================================================

Main question numbers are integers from 1 to 150.

A two-digit number such as 13 is ONE question number.

Do not split 13 into 1 and 3.


===============================================================================
SUB-PARTS
===============================================================================

A question can contain a sub-part.

Examples:

1(i)
1(ii)
1(iii)

2(a)
2(b)
2(c)

The Arabic number is the MAIN question number.

The Roman numeral or alphabetic character is the SUB-PART.

For:

1(i)

return:

qNo = 1
subPart = "i"

For:

2(b)

return:

qNo = 2
subPart = "b"


===============================================================================
NUMERIC SUB-QUESTIONS UNDER A MAIN QUESTION
===============================================================================

IMPORTANT:

A student may write a MAIN QUESTION NUMBER using numeric digits
and then write multiple SUB-QUESTIONS under that main question
using numeric digits as well.

This is a valid answer-sheet writing pattern, even if the student
does not follow the usual Roman or alphabetical sub-part format.

The student may mistakenly or intentionally use numeric digits
for both main questions and sub-questions.

You MUST distinguish between:

1. A MAIN QUESTION NUMBER.
2. A NUMERIC SUB-QUESTION NUMBER belonging to that main question.

-------------------------------------------------------------------------------
CASE 1: NUMERIC SUB-QUESTIONS UNDER A MAIN QUESTION
-------------------------------------------------------------------------------

Example:

Q1. MCQs:

1. [Student answer]
2. [Student answer]
3. [Student answer]
4. [Student answer]
5. [Student answer]

In this situation:

Q1 is the MAIN QUESTION.

The numbers 1, 2, 3, 4, 5 are SUB-QUESTION NUMBERS
belonging to MAIN QUESTION 1.

Return:

Entry 1:
qNo = 1
subPart = "1"
markerKind = "sub_part_only"

Entry 2:
qNo = 1
subPart = "2"
markerKind = "sub_part_only"

Entry 3:
qNo = 1
subPart = "3"
markerKind = "sub_part_only"

Entry 4:
qNo = 1
subPart = "4"
markerKind = "sub_part_only"

Entry 5:
qNo = 1
subPart = "5"
markerKind = "sub_part_only"


-------------------------------------------------------------------------------
CASE 2: A NEW MAIN QUESTION STARTS, FOLLOWED BY NUMERIC SUB-QUESTIONS
-------------------------------------------------------------------------------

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

In this situation:

Q1 is the first MAIN QUESTION.

Numbers 1, 2, 3 under Q1 are its SUB-QUESTIONS.

Q2 is a NEW MAIN QUESTION.

The numeric sequence starts again under Q2.

Numbers 1, 2, 3, 4 under Q2 are its SUB-QUESTIONS.

Return:

For Q1:
qNo = 1
subPart = "1", "2", "3"

For Q2:
qNo = 2
subPart = "1", "2", "3", "4"

All numeric sub-question detections must have:

markerKind = "sub_part_only"


-------------------------------------------------------------------------------
CASE 3: NUMERIC SUB-QUESTIONS CONTINUE ON THE NEXT PAGE
-------------------------------------------------------------------------------

Example:

Previous page:

Q1. MCQs:

1. [Answer]
2. [Answer]
3. [Answer]

Current page:

4. [Answer]
5. [Answer]
6. [Answer]

If the current page visually contains numeric entries continuing
the previous main question, and no new main question is started:

qNo = previous active main question number

subPart = exact visible numeric label

markerKind = "sub_part_only"


-------------------------------------------------------------------------------
HOW TO DISTINGUISH A MAIN QUESTION FROM A NUMERIC SUB-QUESTION
-------------------------------------------------------------------------------

Do NOT classify a number as a MAIN QUESTION only because
it is written as a standalone numeric digit.

Before classifying a numeric marker, inspect the surrounding
visual context of the COMPLETE PAGE.

Consider these signals:

1. A main question may be written as Q1, Q.1, Question 1,
   Ans 1, or simply 1.

2. A main question may be followed by a heading or instruction,
   such as MCQs, Fill up, True/False, Short Answer, etc.

3. Numeric entries appearing below a clearly identified main
   question heading may be its sub-questions.

4. Numeric sub-questions may be written as:
   1.
   1)
   (1)
   1:
   or simply 1

5. Multiple numeric entries arranged vertically with similar
   formatting and continuous answer-writing structure may
   belong to the same main question.

6. If a clearly identifiable new main question starts, update
   the active main question number.

7. If numeric numbering restarts after a new main question,
   treat the new numeric entries as sub-questions of that
   newly identified main question when the visual structure
   supports this interpretation.

8. Use previous page context when the current page contains
   continuation entries without a new main question marker.

9. Preserve the exact visible numeric sub-question label
   as a STRING.

10. Never invent missing sub-question numbers.


-------------------------------------------------------------------------------
IMPORTANT: DO NOT CONFUSE NUMERIC SUB-QUESTIONS WITH NEW MAIN QUESTIONS
-------------------------------------------------------------------------------

A numeric sequence such as:

1, 2, 3, 4, 5

does NOT automatically mean five separate main questions.

If these entries visually belong to a previously identified
main question, detect them as its sub-questions.

However, do not blindly assign every subsequent numeric entry
to the previous main question.

If a clearly separate new main question is detected, it MUST
override the previous active main question context.

Use the complete page layout, headings, numbering style,
answer continuity and visual grouping to make this decision.


-------------------------------------------------------------------------------
SUB-PART FIELD RULE
-------------------------------------------------------------------------------

The subPart field is OPTIONAL.

If a main question has no visible sub-question:
subPart = null

If a Roman sub-part is visible:
subPart = "i", "ii", "iii", etc.

If an alphabetical sub-part is visible:
subPart = "a", "b", "c", etc.

If a numeric sub-question is clearly visible:
subPart = "1", "2", "3", etc.

Always preserve the actual visible sub-question label as a STRING.

Never invent a subPart when it is not visible.


===============================================================================
END OF NUMERIC SUB-QUESTION RULES
===============================================================================


===============================================================================
PREVIOUS PAGE CONTINUATION CONTEXT
===============================================================================

Previous page context:

Active main question:
${pageContext.activeQNo ?? "NONE"}

Last detected sub-part:
${pageContext.lastSubPart ?? "NONE"}


IMPORTANT CONTINUATION RULES:

The student follows the exact sub-part numbering format
given in the original question paper.

The format may be:

Alphabetical:
(a), (b), (c), (d), (e)

Roman:
(i), (ii), (iii), (iv), (v)

Other formats may also exist.


CASE 1: SUB-PART ONLY CONTINUATION

Suppose the previous page ended with:

Q1 (xiii)

And the current page starts with:

(xiv)
(xv)
(xvi)

The student has NOT written the main question number again.

In this case:

qNo = previous active main question number
subPart = exact visible sub-part
markerKind = "sub_part_only"


CASE 2: ALPHABETICAL CONTINUATION

Previous page:

Q2 (c)

Current page:

(d)
(e)
(f)

Return:

qNo = 2
subPart = "d"
markerKind = "sub_part_only"


CASE 3: NEW MAIN QUESTION

If the student clearly writes a new main question number,
that visible main question number MUST override previous context.

For example:

Previous context:
activeQNo = 1

Current page:
Q2

Return:

qNo = 2
subPart = null
markerKind = "main_question"


CASE 4: MAIN QUESTION WITH SUB-PART

If the student visibly writes:

Q2 (a)

Return:

qNo = 2
subPart = "a"
markerKind = "main_question"


STRICT RULES:

1. Never treat a sub-part label as a new main question number.

2. Never blindly assign the previous qNo to a clearly visible
   new main question.

3. Use previous context only when the current page visibly
   contains a sub-part-only continuation.

4. Preserve the exact visible sub-part label.

5. Do not assume Roman numbering or alphabetical numbering.
   Detect the actual format from the handwriting.

6. If active main question is NONE and a sub-part-only marker
   appears, do not invent a main question number.

7. Normal numbers inside answer text are not question markers.

IMPORTANT:

The sub-part itself must NEVER be treated as a main question number.

For example:

1(i)

must NOT become:

qNo = 1
qNo = 1

It is ONE answer-entry detection with:

qNo = 1
subPart = i


===============================================================================
VERY IMPORTANT - DO NOT FALSELY DETECT NORMAL TEXT
===============================================================================

The page contains handwritten answer text.

Numbers can naturally occur inside normal answer sentences.

For example:

"Question 1 was discussed..."

"1 kg = 1000 grams"

"There are 5 reasons..."

"Example 2..."

These numbers are NOT automatically question numbers.

Only identify a number as a QUESTION MARKER when the surrounding visual
context indicates that the student is starting or identifying an answer.

Consider:

- Position
- Nearby words such as Q, Q., Question, Ans, Answer
- Question-number formatting
- Whether the number appears at the beginning of an answer
- Nearby handwritten answer text
- Whether the number visually separates one answer from another
- Whether it appears in the left question-number region
- Whether it appears in the page header
- Whether it appears immediately before a new answer


===============================================================================
PRINTED CONTENT
===============================================================================

The answer sheet may contain printed/template content.

IGNORE:

- Printed question numbers
- Printed instructions
- Printed headings
- Printed page numbers
- Printed table numbers
- Printed borders
- Printed lines
- Printed boxes
- Printed labels
- Template text
- Examiner markings
- Red/black correction marks if they are not student question markers

PRIORITIZE STUDENT HANDWRITING.

The student handwriting may be blue, black or another scan-altered color.

===============================================================================
FULL PAGE QUESTION NUMBER SEARCH - VERY IMPORTANT
===============================================================================

The question number is MOST COMMONLY written in the left-side
question-number column or near that column.

HOWEVER, THIS IS NOT A FIXED RULE.

A student may write the question number ANYWHERE on the page.

Possible locations include:

1. Left-side question-number column.
2. Immediately beside the question-number column.
3. Center of the page.
4. Right side of the page.
5. Top/header area.
6. Between two answer paragraphs.
7. Inside the normal answer-writing area.
8. At the beginning of a new answer, even if it is far away
   from the left question-number column.

IMPORTANT EXAMPLE:

A student may write:

"प्रश्नोत्तर सं. 1 :-"

or:

"Question No. 1"

or simply:

"1"

in the CENTER or RIGHT SIDE of the page.

These are valid question markers if they visually identify
the beginning or identification of an answer.

DO NOT restrict question-number detection to the left column.

DO NOT assume that the left-side question-number column
must contain every question number.

Scan the COMPLETE PAGE from left to right and top to bottom.

The horizontal position of a handwritten question number
must NOT be a reason to ignore it.

Identify question numbers using handwriting, surrounding text,
visual formatting and answer-start context.

Do not confuse examiner marks, awarded marks or ordinary
numbers inside answer text with student question numbers.

===============================================================================
QUESTION NUMBER LOCATION
===============================================================================

For every genuine question marker, determine where it occurs.

Return one of:

"left_column"

"header"

"inline"


Meaning:

left_column:
Question number is in or near the left question-number column.

header:
Question number is in the top/header area of the page.

inline:
Question number occurs inside the answer-writing area, usually before
the student starts the next answer.


===============================================================================
QUESTION NUMBER BOUNDING BOX
===============================================================================

For every question marker return the bounding box of the MAIN QUESTION NUMBER.

x:
left coordinate

y:
top coordinate

width:
width

height:
height

The bounding box should contain the main Arabic question number.

For:

1(i)

the main bounding box should primarily cover "1".

For:

Q1

the bounding box should cover the question marker / number area,
including the Q only if necessary for accurate localization.

Do NOT create a huge bounding box covering the answer text.


===============================================================================
ANSWER REGION
===============================================================================

For every detected question marker, also estimate the answer-writing region
associated with that question.

The answer region should represent the area where the student's answer
for this question is written.

Return:

answerX
answerY
answerWidth
answerHeight

IMPORTANT:

Do NOT include the question marker itself unnecessarily.

The answer region should generally begin immediately AFTER the question
number/header marker and continue until the next question marker or the
bottom of the page.

If the next question marker exists, use it as the approximate boundary.

The answer region can include the normal left/right writing area of the page.

Do not assume that the answer always starts immediately to the right of
the question number.

The student may begin writing below the question marker.


===============================================================================
QUESTION ORDER
===============================================================================

Return detections in visual top-to-bottom order.

Do NOT rely only on numeric sequence.

Read every visible question marker independently.

Do NOT automatically assume:

1 -> 2 -> 3 -> 4

The student may skip questions.

The same main question number may appear more than once because of
sub-parts or repeated answer entries.

DO NOT blindly copy a previous question number.


===============================================================================
DUPLICATES
===============================================================================

Do not deduplicate genuine separate occurrences.

If the page genuinely contains:

1(i)
1(ii)

return both.

If two separate answer entries genuinely contain question number 1,
return both.


===============================================================================
IMPORTANT DECISION RULE
===============================================================================

Before returning a detection, ask:

"Does this handwriting visually function as a marker identifying the
start of a student's answer?"

If YES:
return it.

If it is merely a number occurring inside normal answer text:
DO NOT return it.


===============================================================================
OUTPUT
===============================================================================

Return ONLY JSON.

Format:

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

If no genuine question marker is visible:

{
  "questions": []
}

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