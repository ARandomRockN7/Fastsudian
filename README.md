# Fastsudian

Personal hosted page that turns a transcript into one Obsidian Markdown note.

**Manual** is the main mode. Paste a transcript, or upload `.vtt` / `.srt`. A YouTube link is optional. Without a link, the note still writes, using the transcript title you type or the first transcript line.

**Style brain.** Edit the style guide, note template, and gold examples on the page. Fastsudian compiles a ChatGPT prompt from that brain and the transcript. Paste the ChatGPT JSON or Markdown back, and the preview renders through the template. If you skip ChatGPT, the transcript-only note is the fallback.

**Automated** is the later path. It calls TranscriptAPI only when `TRANSCRIPTAPI_API_KEY` is set on the server. If the key is missing, Automated says so and points you to Manual. This app does not scrape YouTube, youtubetotranscript.com, or any caption page.

YouTube oEmbed is used for the title when a YouTube link is present.

If `OPENAI_API_KEY` is set on the server, generation uses the same brain. Fine-tuning and reinforcement learning are not part of this app.

## Use

1. Open the deployed page.
2. Edit the template if you want different headings.
3. Stay on Manual. Paste the transcript. Add a YouTube link if you have one.
4. Write the transcript-only note, or compile the prompt, copy it into ChatGPT, and paste the result back.
5. Read the rendered preview, or switch to Source to edit it.
6. Download the `.md` note and open it in Obsidian.
7. Write under `## My notes`. Rebuilding the generated sections leaves that heading and its text in place.

## Design

The page can use any one of the 67 design skills copied from awesome-design-skills. Editorial is the default, and the choice stays in this browser. The copied skills, tokens, and example images are in `design/awesome-design-skills/`. Agent copies of each `SKILL.md` are in `.cursor/skills/`. A separate copy of the awesome-design-md collection is in `design/awesome-design-md/`. See `design/README.md`.

## Local

```bash
npm test
npm run dev
```

Then open `http://127.0.0.1:8787`.

## Out of scope

Brain Brawl is a different product and is not part of this app. This deploy does not call YouTube caption endpoints, `youtube-transcript-api`, yt-dlp, or a page scraper.
