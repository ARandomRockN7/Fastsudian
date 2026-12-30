function parseClock(value) {
  const text = String(value).trim().replace(",", ".");
  const parts = text.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  const seconds = Number(parts.pop());
  const minutes = Number(parts.pop());
  const hours = parts.length ? Number(parts.pop()) : 0;
  if (![hours, minutes, seconds].every((n) => Number.isFinite(n))) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

function cueId(sourceId, index) {
  return `${sourceId}:cue:${String(index + 1).padStart(3, "0")}`;
}

function finishCues(cues, sourceId, format) {
  const cleaned = cues
    .map((cue, index) => ({
      id: cueId(sourceId, index),
      index,
      start: cue.start,
      end: cue.end,
      text: String(cue.text || "").replace(/\s+/g, " ").trim(),
      timed: cue.timed !== false,
    }))
    .filter((cue) => cue.text)
    .map((cue, index) => ({ ...cue, index, timed: cue.timed !== false }));
  for (let i = 0; i < cleaned.length; i += 1) {
    if (cleaned[i].timed === false) continue;
    if (cleaned[i].end == null || cleaned[i].end <= cleaned[i].start) {
      cleaned[i].end = cleaned[i + 1] ? cleaned[i + 1].start : cleaned[i].start + 2;
    }
  }
  if (!cleaned.length) {
    const err = new Error("No transcript lines were found. Paste the transcript or upload a VTT/SRT file.");
    err.status = 400;
    throw err;
  }
  return { format, cues: cleaned };
}

function parseVtt(raw, sourceId) {
  if (!raw.trimStart().startsWith("WEBVTT")) {
    const err = new Error("Transcript is not WebVTT.");
    err.status = 400;
    throw err;
  }
  const blocks = raw.split(/\n\n+/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trimEnd());
    const timeIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = lines[timeIndex].split("-->");
    const start = parseClock(startRaw);
    const end = parseClock((endRaw || "").trim().split(/\s+/)[0]);
    if (start == null || end == null) continue;
    const text = lines.slice(timeIndex + 1).join("\n").trim();
    cues.push({ start, end, text });
  }
  return finishCues(cues, sourceId, "vtt");
}

function parseSrt(raw, sourceId) {
  const blocks = raw.trim().split(/\n\n+/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timeIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = lines[timeIndex].split("-->");
    const start = parseClock(startRaw);
    const end = parseClock((endRaw || "").trim().split(/\s+/)[0]);
    if (start == null || end == null) continue;
    const text = lines.slice(timeIndex + 1).join("\n").trim();
    cues.push({ start, end, text });
  }
  return finishCues(cues, sourceId, "srt");
}

const STAMP_ONLY = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/;
const STAMP_PREFIX = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s+(.+)$/;

function stampToSeconds(match) {
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const ms = match[4] ? Number(match[4].padEnd(3, "0")) : 0;
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function parsePasted(raw, sourceId) {
  const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
  const cues = [];
  let pendingStart = null;
  let pendingText = [];

  const flush = () => {
    if (pendingStart == null) return;
    const text = pendingText.join(" ").trim();
    if (text) cues.push({ start: pendingStart, end: null, text });
    pendingStart = null;
    pendingText = [];
  };

  for (const line of lines) {
    const only = line.match(STAMP_ONLY);
    if (only) {
      flush();
      pendingStart = stampToSeconds(only);
      continue;
    }
    const prefixed = line.match(STAMP_PREFIX);
    if (prefixed) {
      flush();
      pendingStart = stampToSeconds(prefixed);
      pendingText = [prefixed[5]];
      flush();
      continue;
    }
    if (pendingStart != null) pendingText.push(line);
    else pendingText.push(line);
  }
  flush();

  if (cues.length) return finishCues(cues, sourceId, "pasted");

  const paragraphs = raw
    .split(/\n{2,}/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const untimed = (paragraphs.length ? paragraphs : [raw.replace(/\s+/g, " ").trim()]).map((text, index) => ({
    start: index,
    end: index,
    text,
    timed: false,
  }));
  return finishCues(untimed, sourceId, "plain");
}

export function parseTranscript(text, sourceId, filename = "") {
  const raw = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!raw) {
    const err = new Error("Paste a transcript in the Transcript box, or upload a VTT or SRT file. This app does not fetch YouTube captions.");
    err.status = 400;
    throw err;
  }
  const lowerName = String(filename || "").toLowerCase();
  if (lowerName.endsWith(".vtt") || raw.trimStart().startsWith("WEBVTT")) {
    return parseVtt(raw, sourceId);
  }
  if (lowerName.endsWith(".srt") || raw.includes("-->")) {
    return parseSrt(raw, sourceId);
  }
  return parsePasted(raw, sourceId);
}

export function transcriptPlainText(cues) {
  return cues.map((cue) => cue.text).join(" ");
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (h) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

export function durationLabel(cues) {
  if (!cues.length) return "";
  if (cues.every((cue) => cue.timed === false)) return "untimed";
  return formatClock(cues[cues.length - 1].end || cues[cues.length - 1].start);
}
