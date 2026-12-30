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
      links: (raw.links || []).map((item) => String(item).trim()).filter(Boolean),
    },
    dropped,
  };
}
