import { timestampLink } from "./youtube.mjs";
import { durationLabel, formatClock, transcriptPlainText } from "./transcript.mjs";
import { DEFAULT_MY_NOTES, extractMyNotes, slugify, yamlEscape } from "./my-notes.mjs";

function yamlList(values) {
  return values.map((value) => `  - ${yamlEscape(value)}`).join("\n");
}

function firstSentences(text, count = 3) {
  const parts = String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, count).join(" ");
}

function timeRef(meta, seconds) {
  const clock = formatClock(seconds);
  if (meta.videoId) return `[${clock}](${timestampLink(meta.videoId, seconds)})`;
  return clock;
}

function cueNear(cues, seconds) {
  if (!cues.length) return null;
  let best = cues[0];
  let bestDelta = Math.abs(cues[0].start - seconds);
  for (const cue of cues) {
    const delta = Math.abs(cue.start - seconds);
    if (delta < bestDelta) {
      best = cue;
      bestDelta = delta;
    }
  }
  return best;
}

export function transcriptNote({ meta, cues, previousMarkdown, openaiMissing }) {
  const myNotes = previousMarkdown ? extractMyNotes(previousMarkdown) : DEFAULT_MY_NOTES;
  const title = meta.title || "Transcript notes";
  const excerpt = firstSentences(transcriptPlainText(cues), 3);
  const sampleCues = [];
  const step = Math.max(1, Math.floor(cues.length / 6));
  for (let i = 0; i < cues.length && sampleCues.length < 6; i += step) sampleCues.push(cues[i]);

  const lines = [];
  lines.push("---");
  lines.push(`title: ${yamlEscape(title)}`);
  lines.push("aliases:");
  lines.push(`  - ${yamlEscape(title.replace(/[?!.]+$/g, "").trim() || title)}`);
  lines.push(`source: ${yamlEscape(meta.watchUrl || meta.transcriptSource || "pasted transcript")}`);
  lines.push(`video_id: ${meta.videoId || ""}`);
  lines.push(`channel: ${yamlEscape(meta.channel || "")}`);
  lines.push(`duration: ${yamlEscape(meta.duration || durationLabel(cues))}`);
  lines.push(`watched: ${meta.watched}`);
  lines.push(`transcript_source: ${yamlEscape(meta.transcriptSource)}`);
  lines.push("tags:");
  lines.push(yamlList(meta.videoId ? ["youtube", "fastsudian"] : ["transcript", "fastsudian"]));
  lines.push(`revision: ${meta.revision || 1}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${title}`);
  lines.push("");
  if (openaiMissing) {
    lines.push("> [!warning] OpenAI key missing");
    lines.push("> `OPENAI_API_KEY` is not set on the server, so this note keeps the transcript in time order instead of structured study notes.");
    lines.push("");
  }
  if (meta.watchUrl) lines.push(`Source: [YouTube](${meta.watchUrl})`);
  else lines.push("Source: pasted transcript. No YouTube link was provided.");
  lines.push("");
  lines.push("<!-- fastsudian:generated:start -->");
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push(excerpt || "Transcript saved. Add a summary after you read it.");
  lines.push("");
  lines.push("## Key ideas");
  lines.push("");
  for (const cue of sampleCues) {
    lines.push(`- ${cue.text} ${timeRef(meta, cue.start)}`);
  }
  lines.push("");
  lines.push("## Transcript");
  lines.push("");
  for (const cue of cues) {
    lines.push(`- ${timeRef(meta, cue.start)} ${cue.text}`);
  }
  lines.push("");
  lines.push("## Questions to revisit");
  lines.push("");
  lines.push("- Which lines should become permanent notes after you review the transcript?");
  lines.push("");
  lines.push("<!-- fastsudian:generated:end -->");
  lines.push("");
  lines.push("## My notes");
  lines.push("");
  lines.push(myNotes);
  lines.push("");
  lines.push("## Source");
  lines.push("");
  if (meta.watchUrl) lines.push(`- Video: ${meta.watchUrl}`);
  else lines.push("- Video: none. This note was made from a transcript only.");
  lines.push(`- Transcript source: ${meta.transcriptSource}`);
  lines.push("");
  return {
    markdown: lines.join("\n"),
    filename: `${slugify(title)}.md`,
    title,
    myNotes,
  };
}

function normalizeWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function claimSupported(claim, cues, windowStart, windowEnd) {
  const start = Number(claim.start_seconds);
  if (!Number.isFinite(start)) return { ok: false, reason: "missing timestamp" };
  if (start < windowStart - 2 || start > windowEnd + 2) {
    return { ok: false, reason: "timestamp outside chunk" };
  }
  const cue = cueNear(cues, start);
  if (!cue || Math.abs(cue.start - start) > 20) {
    const inRange = cues.some((item) => start >= item.start - 1 && start <= (item.end || item.start) + 8);
    if (!inRange) return { ok: false, reason: "timestamp not in transcript" };
  }
  const quote = normalizeWords(claim.quote || "");
  if (quote) {
    const haystack = normalizeWords(cues.map((item) => item.text).join(" "));
    const snippet = quote.split(" ").slice(0, 12).join(" ");
    if (snippet && !haystack.includes(snippet) && !haystack.includes(quote)) {
      return { ok: false, reason: "quoted words not in transcript" };
    }
  }
  return { ok: true, cue };
}

export function structuredNote({ meta, cues, notes, dropped, previousMarkdown }) {
  const myNotes = previousMarkdown ? extractMyNotes(previousMarkdown) : DEFAULT_MY_NOTES;
  const title = meta.title || "Transcript notes";
  const lines = [];
  lines.push("---");
  lines.push(`title: ${yamlEscape(title)}`);
  lines.push("aliases:");
  lines.push(`  - ${yamlEscape(title.replace(/[?!.]+$/g, "").trim() || title)}`);
  lines.push(`source: ${yamlEscape(meta.watchUrl || meta.transcriptSource || "pasted transcript")}`);
  lines.push(`video_id: ${meta.videoId || ""}`);
  lines.push(`channel: ${yamlEscape(meta.channel || "")}`);
  lines.push(`duration: ${yamlEscape(meta.duration || durationLabel(cues))}`);
  lines.push(`watched: ${meta.watched}`);
  lines.push(`transcript_source: ${yamlEscape(meta.transcriptSource)}`);
  lines.push("tags:");
  lines.push(yamlList(meta.videoId ? ["youtube", "fastsudian"] : ["transcript", "fastsudian"]));
  lines.push(`revision: ${meta.revision || 1}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${title}`);
  lines.push("");
  if (meta.watchUrl) lines.push(`Source: [YouTube](${meta.watchUrl})`);
  else lines.push("Source: pasted transcript. No YouTube link was provided.");
  lines.push("");
  lines.push("<!-- fastsudian:generated:start -->");
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push(notes.summary || "");
  lines.push("");
  lines.push("## Key ideas");
  lines.push("");
  for (const idea of notes.key_ideas || []) {
    lines.push(`- ${idea.claim} ${timeRef(meta, idea.start_seconds)}`);
  }
  lines.push("");
  lines.push("## Definitions");
  lines.push("");
  if (!(notes.definitions || []).length) lines.push("No definition was stated in the transcript.", "");
  for (const item of notes.definitions || []) {
    lines.push(`- **${item.term}.** ${item.definition} ${timeRef(meta, item.start_seconds)}`);
  }
  lines.push("");
  lines.push("## Walkthrough");
  lines.push("");
  for (const step of notes.walkthrough || []) {
    lines.push(`### ${step.heading} — ${timeRef(meta, step.start_seconds)}`);
    lines.push("");
    lines.push(step.body || "");
    lines.push("");
    if (step.quote) {
      lines.push(`> "${step.quote}"`);
      lines.push("");
    }
  }
  lines.push("## Questions to revisit");
  lines.push("");
  for (const question of notes.questions || []) lines.push(`- ${question}`);
  lines.push("");
  if (dropped.length) {
    lines.push("## Dropped claims");
    lines.push("");
    lines.push("These model claims were removed because the timestamp or quotation was not in the transcript.");
    lines.push("");
    for (const item of dropped) {
      lines.push(`- ${item.claim || item.term || "claim"} — ${item.reason}`);
    }
    lines.push("");
  }
  lines.push("## Transcript");
  lines.push("");
  for (const cue of cues) {
    lines.push(`- ${timeRef(meta, cue.start)} ${cue.text}`);
  }
  lines.push("");
  lines.push("<!-- fastsudian:generated:end -->");
  lines.push("");
  lines.push("## My notes");
  lines.push("");
  lines.push(myNotes);
  lines.push("");
  lines.push("## Source");
  lines.push("");
  if (meta.watchUrl) lines.push(`- Video: ${meta.watchUrl}`);
  else lines.push("- Video: none. This note was made from a transcript only.");
  lines.push(`- Transcript source: ${meta.transcriptSource}`);
  lines.push("");
  return {
    markdown: lines.join("\n"),
    filename: `${slugify(title)}.md`,
    title,
    myNotes,
  };
}

export function filterStructuredNotes(raw, cues) {
  const dropped = [];
  const windowStart = cues[0]?.start ?? 0;
  const windowEnd = cues[cues.length - 1]?.end ?? windowStart;
  const keep = (item, label) => {
    const check = claimSupported(item, cues, windowStart, windowEnd);
    if (!check.ok) {
      dropped.push({ ...item, claim: item.claim || item.term || label, reason: check.reason });
      return false;
    }
    return true;
  };
  return {
    notes: {
      summary: String(raw.summary || "").trim(),
      key_ideas: (raw.key_ideas || []).filter((item) => keep(item, "key idea")),
      definitions: (raw.definitions || []).filter((item) => keep(item, "definition")),
      walkthrough: (raw.walkthrough || []).filter((item) => keep(item, "walkthrough")),
      questions: (raw.questions || []).map((item) => String(item).trim()).filter(Boolean),
    },
    dropped,
  };
}
