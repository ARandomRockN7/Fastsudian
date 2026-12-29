import { fetchOembed, parseYoutubeUrl } from "./youtube.mjs";
import { durationLabel, parseTranscript } from "./transcript.mjs";
import { filterStructuredNotes, structuredNote, transcriptNote } from "./note.mjs";
import { generateStructuredNotes, openaiConfigured } from "./openai.mjs";
import { compilePrompt, normalizeBrain, parseChatgptResult } from "./brain.mjs";
import { applyEditedMarkdown } from "./template.mjs";
import { slugify } from "./my-notes.mjs";
import {
  fetchTranscriptApi,
  missingTranscriptApiMessage,
  segmentsToCues,
  transcriptApiConfigured,
} from "./transcriptapi.mjs";

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

function fallbackTitle(transcript, provided) {
  const named = String(provided || "").trim();
  if (named) return named;
  const first = String(transcript || "")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !/^\d{1,2}:\d{2}/.test(line) && line !== "WEBVTT");
  return first ? first.slice(0, 80) : "Transcript notes";
}

async function loadTranscript({ automated, youtubeUrl, transcript, filename, title }) {
  if (automated && !transcriptApiConfigured()) {
    const err = new Error(missingTranscriptApiMessage());
    err.status = 400;
    err.code = "missing_transcript_key";
    throw err;
  }

  const parsedUrl = parseYoutubeUrl(youtubeUrl, { required: automated });
  const videoId = parsedUrl.videoId;
  const watchUrl = parsedUrl.watchUrl;
  const sourceId = videoId || "manual";

  let parsed;
  let transcriptSource;
  let apiMeta = {};
  if (automated) {
    const data = await fetchTranscriptApi(watchUrl || youtubeUrl);
    parsed = segmentsToCues(data.transcript, sourceId);
    transcriptSource = "TranscriptAPI";
    apiMeta = {
      title: data.metadata?.title || data.title || "",
      channel: data.metadata?.author_name || data.author_name || "",
      duration: data.lengthText || "",
    };
  } else {
    parsed = parseTranscript(transcript, sourceId, filename);
    transcriptSource = filename
      ? `Uploaded ${filename}`
      : parsed.format === "vtt"
        ? "VTT transcript"
        : parsed.format === "srt"
          ? "SRT transcript"
          : "Pasted transcript";
  }

  let oembed = { title: "", channel: "", ok: false };
  if (watchUrl) {
    try {
      oembed = await fetchOembed(watchUrl);
    } catch {
      oembed = { title: "", channel: "", ok: false };
    }
  }

  const named = String(title || "").trim();
  const noteTitle =
    named || oembed.title || apiMeta.title || fallbackTitle(transcript, "") || (videoId ? `YouTube ${videoId}` : "Transcript notes");
  return { parsed, transcriptSource, apiMeta, oembed, videoId, watchUrl, noteTitle };
}

export async function compileNotePrompt({
  mode = "manual",
  youtubeUrl,
  transcript,
  title,
  filename,
  brain,
}) {
  const automated = String(mode || "manual").toLowerCase() === "automated";
  const loaded = await loadTranscript({ automated, youtubeUrl, transcript, filename, title });
  const prompt = compilePrompt({
    brain,
    title: loaded.noteTitle,
    videoId: loaded.videoId,
    cues: loaded.parsed.cues,
  });
  return {
    prompt,
    title: loaded.noteTitle,
    videoId: loaded.videoId,
    cueCount: loaded.parsed.cues.length,
  };
}

export async function buildNote({
  mode = "manual",
  youtubeUrl,
  transcript,
  title,
  filename,
  previousMarkdown,
  watched,
  brain,
  chatgptResult,
}) {
  const automated = String(mode || "manual").toLowerCase() === "automated";
  const loaded = await loadTranscript({ automated, youtubeUrl, transcript, filename, title });
  const currentBrain = normalizeBrain(brain);
  const revisionMatch = String(previousMarkdown || "").match(/^revision:\s*(\d+)/m);
  const revision = revisionMatch ? Number(revisionMatch[1]) + 1 : 1;
  const meta = {
    title: loaded.noteTitle,
    channel: loaded.oembed.channel || loaded.apiMeta.channel || "",
    videoId: loaded.videoId,
    watchUrl: loaded.watchUrl,
    duration: loaded.apiMeta.duration || durationLabel(loaded.parsed.cues),
    watched: watched || todayStamp(),
    transcriptSource: loaded.transcriptSource,
    revision,
  };
  const prompt = compilePrompt({
    brain: currentBrain,
    title: loaded.noteTitle,
    videoId: loaded.videoId,
    cues: loaded.parsed.cues,
  });

  const pasted = String(chatgptResult || "").trim();
  if (pasted) {
    const parsedResult = parseChatgptResult(pasted);
    if (parsedResult.kind === "markdown") {
      const markdown = applyEditedMarkdown(parsedResult.markdown, previousMarkdown);
      return {
        markdown,
        filename: `${slugify(loaded.noteTitle)}.md`,
        title: loaded.noteTitle,
        myNotes: "",
        videoId: loaded.videoId,
        channel: meta.channel,
        cueCount: loaded.parsed.cues.length,
        mode: automated ? "automated" : "manual",
        openai: openaiConfigured() ? "unused" : "missing",
        prompt,
        source: "chatgpt-markdown",
        message: "Rendered the pasted ChatGPT Markdown. Switch to Source if you need to edit it.",
        stored: false,
      };
    }
    const filtered = filterStructuredNotes(parsedResult.fields, loaded.parsed.cues);
    const note = structuredNote({
      meta,
      cues: loaded.parsed.cues,
      notes: filtered.notes,
      dropped: filtered.dropped,
      previousMarkdown,
      template: currentBrain.noteTemplate,
      openaiMissing: !openaiConfigured(),
    });
    return {
      ...note,
      videoId: loaded.videoId,
      channel: meta.channel,
      cueCount: loaded.parsed.cues.length,
      mode: automated ? "automated" : "manual",
      openai: openaiConfigured() ? "unused" : "missing",
      dropped: filtered.dropped,
      prompt,
      source: "chatgpt",
      message: filtered.dropped.length
        ? `Rendered the pasted ChatGPT result through the template. ${filtered.dropped.length} unsupported claim(s) were dropped.`
        : "Rendered the pasted ChatGPT result through the template.",
      stored: false,
    };
  }

  if (!openaiConfigured()) {
    const note = transcriptNote({
      meta,
      cues: loaded.parsed.cues,
      previousMarkdown,
      openaiMissing: true,
      template: currentBrain.noteTemplate,
      styleGuide: currentBrain.styleGuide,
    });
    return {
      ...note,
      videoId: loaded.videoId,
      channel: meta.channel,
      cueCount: loaded.parsed.cues.length,
      mode: automated ? "automated" : "manual",
      openai: "missing",
      prompt,
      source: "fallback",
      message: "OpenAI key missing. Transcript-only note.",
      stored: false,
    };
  }

  const raw = await generateStructuredNotes({
    apiKey: process.env.OPENAI_API_KEY,
    title: loaded.noteTitle,
    videoId: loaded.videoId || "manual",
    cues: loaded.parsed.cues,
    brainPrompt: prompt,
  });
  const filtered = filterStructuredNotes(raw, loaded.parsed.cues);
  const note = structuredNote({
    meta,
    cues: loaded.parsed.cues,
    notes: filtered.notes,
    dropped: filtered.dropped,
    previousMarkdown,
    template: currentBrain.noteTemplate,
  });
  return {
    ...note,
    videoId: loaded.videoId,
    channel: meta.channel,
    cueCount: loaded.parsed.cues.length,
    mode: automated ? "automated" : "manual",
    openai: "used",
    dropped: filtered.dropped,
    prompt,
    source: "openai",
    message: filtered.dropped.length
      ? `Structured notes written from the style brain. ${filtered.dropped.length} unsupported claim(s) were dropped.`
      : "Structured notes written from the style brain.",
    stored: false,
  };
}
