import { fetchOembed, parseYoutubeUrl } from "./youtube.mjs";
import { durationLabel, parseTranscript } from "./transcript.mjs";
import { filterStructuredNotes, structuredNote, transcriptNote } from "./note.mjs";
import { generateStructuredNotes, openaiConfigured } from "./openai.mjs";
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

export async function buildNote({
  mode = "manual",
  youtubeUrl,
  transcript,
  title,
  filename,
  previousMarkdown,
  watched,
}) {
  const automated = String(mode || "manual").toLowerCase() === "automated";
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
    transcriptSource = filename ? `Uploaded ${filename}` : `Pasted transcript (${parsed.format})`;
  }

  let oembed = { title: "", channel: "", ok: false };
  if (watchUrl) {
    try {
      oembed = await fetchOembed(watchUrl);
    } catch {
      oembed = { title: "", channel: "", ok: false };
    }
  }

  const noteTitle =
    oembed.title || apiMeta.title || fallbackTitle(transcript, title) || (videoId ? `YouTube ${videoId}` : "Transcript notes");
  const revisionMatch = String(previousMarkdown || "").match(/^revision:\s*(\d+)/m);
  const revision = revisionMatch ? Number(revisionMatch[1]) + 1 : 1;
  const meta = {
    title: noteTitle,
    channel: oembed.channel || apiMeta.channel || "",
    videoId,
    watchUrl,
    duration: apiMeta.duration || durationLabel(parsed.cues),
    watched: watched || todayStamp(),
    transcriptSource,
    revision,
  };

  if (!openaiConfigured()) {
    const note = transcriptNote({
      meta,
      cues: parsed.cues,
      previousMarkdown,
      openaiMissing: true,
    });
    return {
      ...note,
      videoId,
      channel: meta.channel,
      cueCount: parsed.cues.length,
      mode: automated ? "automated" : "manual",
      openai: "missing",
      message: "OPENAI_API_KEY is missing. The transcript note was exported without structured OpenAI notes.",
      stored: false,
    };
  }

  const raw = await generateStructuredNotes({
    apiKey: process.env.OPENAI_API_KEY,
    title: noteTitle,
    videoId: videoId || "manual",
    cues: parsed.cues,
  });
  const filtered = filterStructuredNotes(raw, parsed.cues);
  const note = structuredNote({
    meta,
    cues: parsed.cues,
    notes: filtered.notes,
    dropped: filtered.dropped,
    previousMarkdown,
  });
  return {
    ...note,
    videoId,
    channel: meta.channel,
    cueCount: parsed.cues.length,
    mode: automated ? "automated" : "manual",
    openai: "used",
    dropped: filtered.dropped,
    message: filtered.dropped.length
      ? `Structured notes written. ${filtered.dropped.length} unsupported claim(s) were dropped.`
      : "Structured notes written.",
    stored: false,
  };
}
