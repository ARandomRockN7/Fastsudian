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

export function parseTranscript(text, sourceId, filename = "") {
  const raw = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lowerName = filename.toLowerCase();
  if (lowerName.endsWith(".srt") || (!raw.trimStart().startsWith("WEBVTT") && raw.includes("-->"))) {
    return parseSrt(raw, sourceId);
  }
  return parseVtt(raw, sourceId);
}

function parseVtt(raw, sourceId) {
  if (!raw.trimStart().startsWith("WEBVTT")) {
    const err = new Error("Transcript is not WebVTT or SRT.");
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
    cues.push({
      id: cueId(sourceId, cues.length),
      index: cues.length,
      start,
      end,
      text,
    });
  }
  return { format: "vtt", cues };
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
    cues.push({
      id: cueId(sourceId, cues.length),
      index: cues.length,
      start,
      end,
      text,
    });
  }
  if (!cues.length) {
    const err = new Error("No timed cues were found in the transcript.");
    err.status = 400;
    throw err;
  }
  return { format: "srt", cues };
}

export function cuesToVtt(cues) {
  const body = cues
    .map((cue, index) => {
      const stamp = (seconds) => {
        const totalMs = Math.round(seconds * 1000);
        const h = Math.floor(totalMs / 3600000);
        const m = Math.floor((totalMs % 3600000) / 60000);
        const s = Math.floor((totalMs % 60000) / 1000);
        const ms = totalMs % 1000;
        const pad = (n, w = 2) => String(n).padStart(w, "0");
        return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
      };
      return `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}

export function spanForRange(cues, start, end) {
  return cues.filter((cue) => cue.end > start && cue.start < end);
}
