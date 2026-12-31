---
name: lecture-tidy
description: Tidy a recorded classroom lecture so that students can follow it at home: take out long dead air, false starts the teacher repeated at once, and coughs between sentences, while every sentence that teaches, every question from the room and every worked example stays whole and in its place. Use for a first tidy of a new recording and for a second pass on points a reviewer named by time.
---

# Lecture Tidy

The goal is a recording a student can follow without waiting, not a short one. A tidy that saves four minutes and loses one sentence of the lesson has failed. Length saved is never a measure of success.

## Before touching the recording

- Write down which file this is, which version, and what the teacher or reviewer asked for. When a reviewer gives times, note which export the times belong to; change only those points.
- Mark what must never move: worked examples on the board, questions from students and the answers to them, silent time the teacher gives the class to think or to write, and any part the teacher marked as "keep as is". Waiting for the class is part of the lesson, even when nothing is said.
- Keep a short checkpoint beside the work: the brief, the version of the recording, the protected spans, what is still to be reviewed and the next action. Read it again after any break before going on.

## Finding what may go

1. Look at the streams of the file first: how long it is, whether sound and picture have the same length, the rate of frames and the rate of samples. A file whose sound and picture differ by more than a frame is reported before anything is changed.
2. Find quiet spans by the level of the sound: a span is a candidate only when it is quieter than the room tone for longer than a set time. A first preset is 1.2 s for ordinary talk; keep about 0.3 s of the pause on each side so that sentences do not run into each other.
3. A false start is a candidate only when the teacher says the same words again at once and the second take is whole. Compare both takes from their beginning to their end; when neither is whole, keep the original and mark it for review.
4. A cough or a dropped object between two sentences may go when it does not touch a word. When it lies over a word, keep it and note the time.
5. Never decide a removal by the picture alone. The teacher turning to the board, walking or changing a slide is no reason to remove anything.

## Deciding

- Every candidate is checked against the protected spans. A candidate inside a protected span is dropped, whatever it is.
- Every removal is written down with its start, its end, the reason and who decided it. Automatic candidates are proposals: a threshold alone never approves a removal.
- Look at the total time removed in each part of the lesson. Many removals close together, or one very long one, are looked at again in context before the export.
- When nobody can listen to a doubtful candidate, leave it in and mark it for review.

## Making the export

- Keep sound and picture on exactly the same kept spans, at their real frame and sample times. Do not change speed, framing or quality.
- Write a new version; the input and every earlier export stay as they were.
- Check the export: its length is the input's length less the removed time, within one frame; sound and picture still have the same length; the first and the last word are there.

## A second pass

- A second pass starts from the reviewer's list and nothing else. Turn each time in the export back into a time in the input through the record of removals, look at both sides of the place, and change only what was named.
- When a fix of one point would move another point the reviewer did not name, stop and ask before going on.
- A second pass writes its own version and its own record of removals; the record says which rows were added, which were taken back and why.
- When the reviewer's point cannot be found at the time given, say so in the delivery with the time that was looked at. Never guess a nearby place and change it instead.

## Review and delivery

- A person watches the whole export once at normal speed, from the first word to the last, and listens at every join. Waveforms, lists and stills support this review; they never replace it.
- Problems found in review are fixed in a new version, and that version is watched again.
- Deliver the file name, its version, its length, the list of removals and every time still marked for review. While a review is pending, the export is called a draft.
- When the request is only to change these instructions, leave the recording alone.

See [the review steps](references/review-steps.md) for the record of each removal, the names of files and how a reviewer gives times.
