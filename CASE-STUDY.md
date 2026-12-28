# Case study: first Knowledge Funnel release

Measured on the synthetic handoff samples. These figures are from the acceptance run on this workspace, not from a classroom deployment.

## Lecture sample

`navigation.mp4` is 19 seconds, 1280×720, 10 frames per second, and has no audio track. It was submitted with `navigation.vtt`.

- Processing time for that job: 3981 ms
- Transcript cues retained: 4
- Frames retained: 4, at 2.0 s, 6.5 s, 11.5 s, and 16.5 s
- Local pointer changes ignored: 2
- Unresolved items before export: 1, the vertical-axis answer, which is cited to the graph frame and left for review
- Missing links after ZIP extraction: 0
- Transcription cost: none, because the supplied transcript was used

A transcript-only session of the same VTT produced 0 screenshots and flagged the vertical-axis question as needing visual verification.

## Brain Brawl sample

`brain-brawl.txt` imported with `answer-rules.json`:

- Records: 5
- IDs preserved: 001, 002, 003, 004, 005
- Concepts: 3
- Decks: NS1 with 4 records, NS1_Bonus with 1
- Suggested group awaiting review: 001, 002, 003
- A second identical import left the count at 5 and kept an approved wording edit

## Limits seen in the same run

OCR read `Distance (nmi)` and `Time (h)` on the graph frame. On the conversion slide it read the division sign as `+`. The note keeps that machine reading labeled for checking against the image. No authorized spoken sample was available, so speech recognition was not measured.
