# Review steps for a lecture tidy

This page holds the details that the skill leaves out: how a removal is recorded, how files are named, how a reviewer gives times, and what a finished delivery holds.

## The record of each removal

Each removal is one row, written before the export is made:

| field | what it holds |
|---|---|
| start | the time in the input where the removal begins, in seconds with three decimals |
| end | the time in the input where it ends |
| reason | one of: quiet, false start, cough, other (with words) |
| source | automatic candidate, or a person's own choice |
| decided | who said yes, and when |
| doubt | empty, or the words of what nobody could check |

Rows never overlap. A row inside a protected span is not allowed; when a person wants one anyway, they write the reason in the doubt column and a second person agrees.

The protected spans are their own list, written before any candidate is looked at: start, end, what it is (example, question, thinking time, keep as is) and who marked it.

## Names of files

- The input keeps its own name and is never written over.
- Each export is named after the input with the version added: `algebra-week3-v1.mp4`, then `-v2`, and so on. A version that was delivered is never changed; a fix is a new version.
- The record of removals and the protected spans are kept beside the export with the same version in their names, so that every export can be traced to the decisions it was made from.

## How a reviewer gives times

A reviewer names the export they watched and gives each point as a time in that export, with a word of what is wrong: "v2 12:41 the answer to the question is cut", "v2 30:05 a long wait is left". Times in an export are not times in the input; they are turned back into input times through the record of removals before anything is changed. When a point falls on a join, both sides of the join are looked at.

Only the points named are changed. A second pass that changes other places as well makes the review useless, because the reviewer no longer knows what they are looking at.

## Measures that are looked at, and how

- The length of the export against the length of the input less the sum of the removals: the difference must be smaller than one frame.
- The length of the sound stream against the length of the picture stream in the export: the difference must be smaller than one frame.
- The number of removals per ten minutes, and the longest removal. These are not targets. A part with many more removals than the others, or a removal longer than ten seconds, is looked at again by a person.
- The first and the last second of the export hold speech when the input did.

None of these measures is a reason to remove more. A tidy with few removals is a good tidy when the lesson was already easy to follow.

## The review at normal speed

The person who reviews:

1. opens the export named in the delivery, not another one;
2. watches it from the first word to the last at normal speed, with sound;
3. listens at every join for a clipped word, a doubled word, a jump in the room tone or a jump in the picture;
4. writes down each problem with its time in this export;
5. says, in the delivery, that the whole export was watched, by whom and when.

A review that skipped parts says which parts. Until the whole export was watched, the delivery is a draft.

## What a finished delivery holds

- the name and version of the export, and of the input it came from;
- the length of both;
- the list of removals with their reasons;
- the protected spans;
- every time still marked for review, or the words "nothing marked";
- the name of the reviewer and the time of the review.

A delivery without the reviewer's name is a draft, whatever else it holds.

## Examples of rows

A few rows as they would stand in a record, so that the form is clear:

| start | end | reason | source | decided | doubt |
|---|---|---|---|---|---|
| 61.240 | 63.910 | quiet | automatic candidate | reviewer, 09:12 | |
| 402.005 | 404.480 | false start | a person's own choice | reviewer, 09:20 | |
| 1210.330 | 1211.050 | cough | automatic candidate | reviewer, 09:31 | the cough ends close to the next word |

The third row keeps its doubt even after it was decided, so that the person who watches the export listens at that join with care.

## Common mistakes

- Removing the time the teacher gave the class to think, because it is quiet. Thinking time is protected; it is in the list before any candidate is looked at.
- Removing the first take of a false start when the second take lost a number or a word. Compare both takes whole.
- Letting many short removals pile up in one part until the teacher seems to rush. Look at each part of the lesson as a whole.
- Changing points the reviewer did not name during a second pass.
- Calling an export finished because the measures are right. The measures say nothing about whether a word was lost.

## When something cannot be done

When the sound of the input is broken (a dropout, a missing part, a hum that covers words), do not try to repair it inside the tidy. Keep the time, mark it, and say in the delivery that the input has a problem there. When the teacher's words cannot be understood even by listening again, keep them as they are and mark the time; never put other words in their place.

When the reviewer cannot be found, the export stays a draft. There is no review by a program in the place of a person.
