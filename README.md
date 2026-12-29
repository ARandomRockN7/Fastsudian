# Fastsudian

Personal hosted page that turns a transcript into one Obsidian Markdown note.

**Manual** is the main mode. Paste a transcript, or upload `.vtt` / `.srt`. A YouTube link is optional. Without a link, the note still writes, using the transcript title you type or the first transcript line.

**Automated** is the later path. It calls TranscriptAPI only when `TRANSCRIPTAPI_API_KEY` is set on the server. If the key is missing, Automated says so and points you to Manual. This app does not scrape YouTube, youtubetotranscript.com, or any caption page.

YouTube oEmbed is used for the title when a YouTube link is present.

## Use

1. Open the deployed page.
2. Stay on Manual.
3. Paste the transcript. Add a YouTube link if you have one.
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
