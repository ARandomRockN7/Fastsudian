import test from "node:test";
import assert from "node:assert/strict";
import { parseYoutubeUrl, timestampLink } from "../lib/youtube.mjs";
import { parseTranscript } from "../lib/transcript.mjs";
import { extractMyNotes } from "../lib/my-notes.mjs";
import { transcriptNote } from "../lib/note.mjs";
import { buildNote } from "../lib/pipeline.mjs";
import { missingTranscriptApiMessage } from "../lib/transcriptapi.mjs";
import { readFile } from "node:fs/promises";

test("reads a YouTube watch id", () => {
  const parsed = parseYoutubeUrl("https://www.youtube.com/watch?v=iG9CE55wbtY");
  assert.equal(parsed.videoId, "iG9CE55wbtY");
});

test("parses pasted Show transcript lines", () => {
  const parsed = parseTranscript("0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n", "iG9CE55wbtY");
  assert.equal(parsed.format, "pasted");
  assert.equal(parsed.cues.length, 2);
  assert.equal(parsed.cues[0].start, 2);
  assert.match(parsed.cues[0].text, /Good morning/);
});

test("parses VTT and SRT", () => {
  const vtt = parseTranscript("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello there.\n", "abc12345678", "clip.vtt");
  assert.equal(vtt.format, "vtt");
  assert.equal(vtt.cues[0].text, "Hello there.");
  const srt = parseTranscript("1\n00:00:01,000 --> 00:00:03,000\nHello there.\n", "abc12345678", "clip.srt");
  assert.equal(srt.format, "srt");
});

test("timestamp links keep the video id", () => {
  assert.equal(
    timestampLink("iG9CE55wbtY", 499),
    "https://www.youtube.com/watch?v=iG9CE55wbtY&t=499s",
  );
});

test("rebuild keeps My notes", () => {
  const cues = parseTranscript("0:02\nGood morning. How are you?\n", "iG9CE55wbtY").cues;
  const first = transcriptNote({
    meta: {
      title: "Do schools kill creativity?",
      channel: "TED",
      videoId: "iG9CE55wbtY",
      watchUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      duration: "0:04",
      watched: "2026-12-28",
      transcriptSource: "Pasted transcript (pasted)",
      revision: 1,
    },
    cues,
    openaiMissing: true,
  });
  const edited = first.markdown.replace(
    "Write here. A later rebuild of the generated sections should leave this heading and anything under it untouched.",
    "Keep this sentence after rebuild.",
  );
  const second = transcriptNote({
    meta: {
      title: "Do schools kill creativity?",
      channel: "TED",
      videoId: "iG9CE55wbtY",
      watchUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      duration: "0:04",
      watched: "2026-12-28",
      transcriptSource: "Pasted transcript (pasted)",
      revision: 2,
    },
    cues,
    previousMarkdown: edited,
    openaiMissing: true,
  });
  assert.equal(extractMyNotes(second.markdown), "Keep this sentence after rebuild.");
  assert.match(second.markdown, /iG9CE55wbtY&t=/);
  assert.match(second.markdown, /OPENAI_API_KEY/);
});

test("manual note works without a YouTube link", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "",
    title: "Classroom talk",
    transcript: "0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n",
  });
  assert.equal(note.title, "Classroom talk");
  assert.match(note.markdown, /## My notes/);
  assert.match(note.markdown, /No YouTube link was provided/);
  assert.equal(note.markdown.includes("youtube.com/watch"), false);
  assert.equal(note.videoId, "");
});

test("automated without a key points to Manual", async () => {
  await assert.rejects(
    () =>
      buildNote({
        mode: "automated",
        youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      }),
    (err) => {
      assert.equal(err.code, "missing_transcript_key");
      assert.match(err.message, /Manual/);
      assert.equal(err.message, missingTranscriptApiMessage());
      return true;
    },
  );
});

test("source does not fetch YouTube captions or ship Brain Brawl", async () => {
  const files = [
    "lib/youtube.mjs",
    "lib/pipeline.mjs",
    "lib/transcriptapi.mjs",
    "api/note.js",
    "api/oembed.js",
    "index.html",
    "app.js",
  ];
  const blob = (await Promise.all(files.map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")))).join("\n");
  assert.equal(blob.includes("youtube-transcript-api"), false);
  assert.equal(blob.includes("yt-dlp"), false);
  assert.equal(blob.includes("timedtext"), false);
  assert.equal(blob.includes("youtubetotranscript.com/transcript"), false);
  assert.equal(/brain brawl/i.test(blob), false);
  assert.equal(blob.includes("OPENAI_API_KEY="), false);
  assert.equal(blob.includes("TRANSCRIPTAPI_API_KEY="), false);
});
