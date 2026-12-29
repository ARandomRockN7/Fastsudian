# Knowledge Funnel

First working release for lecture review and NJROTC Brain Brawl import.

Submit an MP4 with an optional WebVTT or SRT transcript, or a transcript alone. Review timed cues and selected frames, correct text, and export an Obsidian-ready note bundle. A separate import path reads comma-delimited Anki text for Brain Brawl practice records.

## Run

Requirements: Node.js 20+, `ffmpeg`, `ffprobe`, and `tesseract`.

```bash
npm install
cp .env.example .env
# set SESSION_SECRET in the environment, or let a local start create one under data/
npm start
```

Open `http://127.0.0.1:8787`. Create an account, then use Submit, Review, or Brain Brawl.

The header chooses one design skill at a time. The default is Editorial. The choice stays in the browser. The copied registry lives in `design/awesome-design-skills/`. Rebuild the screen themes with `python3 scripts/build-design-skills.py`.

A supplied transcript is used before any transcription service. If a video has no captions and `TRANSCRIPTION_PROVIDER` plus `TRANSCRIPTION_API_KEY` are unset, the job stops with that missing capability and keeps the upload. The only implemented provider name is `openai`.

## Checks

`TESTS.md` in the handoff package describes procedures, not shell commands. This repository runs those procedures with the sample files:

```bash
SAMPLES_DIR=/path/to/samples npm test
```

The check uses synthetic samples only. It does not call a paid transcription service.

## Export

Review can download Markdown or a ZIP containing:

- the main note, with title, aliases, source, tags, item counts, and revision
- the original timed transcript
- glossary, questions and worked answers, unresolved items, and a source index
- local frame images and the original media when a video was submitted

Links and embeds use relative paths. Writing into a folder leaves any file that is already there and saves the new copy beside it.

## Storage and access

Each account’s sources and decks live under `DATA_DIR`. Media links are signed, expire, and are served only to the signed-in owner. Delete removes the source and its derived files.

## Not in this release

The Obsidian plugin, PDF and slide ingestion, curriculum mapping, and migration from the absent ACX bank are later work. See `ARCHITECTURE.md` and `CASE-STUDY.md`.
