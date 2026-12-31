// A sample SKILL.md for people who have none at hand. It is read by the same parser as a file from the disk.
export const sampleSkillName = 'video-wording-cleanup/SKILL.md';

export const sampleSkill = `---
name: video-wording-cleanup
description: Clean the spoken wording of a product video without cutting anything that must stay.
---

# Video wording cleanup

Use this skill when a product video has filler words, false starts or repeated takes.

## Inputs
- The source video (mp4 or mov).
- The transcript with times, as .srt (see \`examples/sofa-ep12.srt\`).
- The list of protected terms in \`protected-terms.csv\`.

## Rules
- Never cut inside a protected span: product names, prices, promotion dates and legal lines.
- Always keep at least 150 ms of silence around a cut.
- Do not change the order of sentences.
- A take is "bad" only when a better take of the same line exists.
- You must send every cut that touches a protected span to a person for review.

## Steps
1. Read the transcript and find repeated takes.
2. Mark the protected spans from \`protected-terms.csv\`.
3. List cut candidates and check each one against the spans.
4. Render with the cut list and check length and audio jumps.
5. Ask the editor to approve before export.

## Scripts
The helper \`scripts/render_cuts.py\` shows how the cut list is applied. It is reference only.

## Output
The cut video and \`cut-list.json\`, one entry per cut with the reason.
`;
