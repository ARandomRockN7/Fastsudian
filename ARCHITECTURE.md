# Architecture

```mermaid
flowchart LR
  browser[Browser review UI] --> api[HTTP API]
  api --> auth[Account sessions]
  api --> store[Private per-user files]
  api --> jobs[Resumable job worker]
  jobs --> ffmpeg[ffmpeg frame extraction]
  jobs --> ocr[Tesseract frame reading]
  jobs --> notes[Note renderer]
  api --> anki[Anki CSV import and export]
  notes --> zip[Portable ZIP export]
```

The browser never runs extraction. Upload creates a job record with checkpoints: probed, transcribed, frames, done. A retry resumes from the last checkpoint and rewrites the same frame names, so an interruption after frame extraction does not duplicate images.

Frame selection samples the video, treats a large change in the picture as a new teaching moment, and ignores small local changes such as pointer movement. Each kept frame stores its timestamp, transcript span, selection reason, and image path. A transcript-only session creates no screenshots.

Notes quote the transcript, embed kept frames, and label OCR text as a machine reading. Questions without a source answer stay unresolved at the point of use and again before export.

Brain Brawl import previews column mapping, including headerless files. Records keep their original IDs, deck paths, and answer text. Pipe-separated answers stay raw unless an answer-rules file supplies a grading mode. Suggested concept groups wait for review.
