# Fastsudian

Personal hosted page that turns a YouTube link plus a transcript you paste or upload into one Obsidian Markdown note.

YouTube captions are not fetched. Copy the transcript from YouTube's Show transcript panel, or upload a `.vtt` or `.srt` file.

## Use

1. Open the deployed page.
2. Paste a YouTube link.
3. Paste the transcript, or upload WebVTT/SRT.
4. Download the `.md` note and open it in Obsidian.
5. Write under `## My notes`. Rebuilding the generated sections leaves that heading and its text in place.

If `OPENAI_API_KEY` is set on the server, the note is structured study notes. If the key is missing, the app still exports a timed transcript note and says the key is missing.

## Local

```bash
npm test
npm run dev
```

Then open `http://127.0.0.1:8787`.

## Out of scope

Brain Brawl is a different product and is not part of this app. This deploy does not call YouTube caption endpoints, `youtube-transcript-api`, yt-dlp, or a page scraper.
