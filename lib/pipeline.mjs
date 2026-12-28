import { fetchOembed, parseYoutubeUrl } from "./youtube.mjs";
import { durationLabel, parseTranscript } from "./transcript.mjs";
import { filterStructuredNotes, structuredNote, transcriptNote } from "./note.mjs";
import { generateStructuredNotes, openaiConfigured } from "./openai.mjs";

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

export async function buildNote({ youtubeUrl, transcript, filename, previousMarkdown, watched }) {
  const { videoId, watchUrl } = parseYoutubeUrl(youtubeUrl);
  const parsed = parseTranscript(transcript, videoId, filename);
  let oembed = { title: "", channel: "", ok: false };
  try {
    oembed = await fetchOembed(watchUrl);
  } catch {
    oembed = { title: "", channel: "", ok: false };
  }
  const title = oembed.title || `YouTube ${videoId}`;
  const revisionMatch = String(previousMarkdown || "").match(/^revision:\s*(\d+)/m);
  const revision = revisionMatch ? Number(revisionMatch[1]) + 1 : 1;
  const meta = {
    title,
    channel: oembed.channel || "",
    videoId,
    watchUrl,
    duration: durationLabel(parsed.cues),
    watched: watched || todayStamp(),
    transcriptSource: filename
      ? `Uploaded ${filename}`
      : `Pasted transcript (${parsed.format})`,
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
      openai: "missing",
      message: "OPENAI_API_KEY is missing. The transcript note was exported without structured OpenAI notes.",
      stored: false,
    };
  }

  const raw = await generateStructuredNotes({
    apiKey: process.env.OPENAI_API_KEY,
    title,
    videoId,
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
    openai: "used",
    dropped: filtered.dropped,
    message: filtered.dropped.length
      ? `Structured notes written. ${filtered.dropped.length} unsupported claim(s) were dropped.`
      : "Structured notes written.",
    stored: false,
  };
}
