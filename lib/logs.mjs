import { locateSections } from "./sections.mjs";

function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

export function oneLineReason(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function summaryExcerpt(markdown) {
  const text = normalizeNewlines(markdown);
  const sections = locateSections(text, "Summary");
  const overview = sections.length ? sections : locateSections(text, "Overview");
  const body = (overview.length ? overview[0].body : text).replace(/\s+/g, " ").trim();
  if (!body) return "(empty)";
  return body.length > 140 ? `${body.slice(0, 137)}...` : body;
}

export function editLogRows(entries) {
  return (entries || []).filter((entry) => entry && (entry.before || entry.after || entry.markdown));
}

export function editLogMarkdown(entries) {
  const rows = editLogRows(entries);
  if (!rows.length) return "# Edit log\n\nNo note edits yet.\n";
  const blocks = rows.map((entry) => {
    const title = String(entry.title || "Untitled note").trim() || "Untitled note";
    const before = entry.before || summaryExcerpt(entry.markdown);
    const after = entry.after || summaryExcerpt(entry.markdown);
    const reason = oneLineReason(entry.reason);
    const reasonLine = reason ? `Reason: ${reason}\n` : "";
    return `## ${title}\n\nTime: ${entry.savedAt || ""}\nBefore: ${before}\nAfter: ${after}\n${reasonLine}`;
  });
  return `# Edit log\n\n${blocks.join("\n")}`;
}

export function preferenceLogMarkdown(entries) {
  const rows = entries || [];
  if (!rows.length) return "# Preference log\n\nNo A/B picks yet.\n";
  const blocks = rows.map((entry) => {
    const title = String(entry.title || "Untitled note").trim() || "Untitled note";
    return `## ${title}\n\nTime: ${entry.savedAt || ""}\nWinner: Draft ${entry.winner || "?"}\n`;
  });
  return `# Preference log\n\n${blocks.join("\n")}`;
}

function logBlocks(text) {
  return normalizeNewlines(text)
    .split(/^## /m)
    .slice(1)
    .map((block) => block.trim())
    .filter(Boolean);
}

function field(block, name) {
  const match = block.match(new RegExp(`^${name}:\\s*(.*)$`, "m"));
  return match ? match[1].trim() : "";
}

export function parseEditLog(text) {
  const source = normalizeNewlines(text).trim();
  if (!/^# Edit log\b/m.test(source)) return null;
  if (!source.includes("\n## ") && source.includes("No note edits yet.")) return [];
  return logBlocks(source).map((block, index) => {
    const title = block.split("\n")[0].trim() || "Untitled note";
    return {
      id: `restored-edit-${index}-${field(block, "Time")}`,
      title,
      savedAt: field(block, "Time"),
      before: field(block, "Before"),
      after: field(block, "After"),
      reason: oneLineReason(field(block, "Reason")),
    };
  }).filter((entry) => entry.before || entry.after);
}

export function parsePreferenceLog(text) {
  const source = normalizeNewlines(text).trim();
  if (!/^# Preference log\b/m.test(source)) return null;
  if (!source.includes("\n## ") && source.includes("No A/B picks yet.")) return [];
  return logBlocks(source).map((block, index) => {
    const title = block.split("\n")[0].trim() || "Untitled note";
    const winner = (field(block, "Winner").match(/Draft\s+([AB])/i) || [])[1] || "";
    return {
      id: `restored-pref-${index}-${field(block, "Time")}`,
      title,
      savedAt: field(block, "Time"),
      winner: winner.toUpperCase(),
      loser: winner.toUpperCase() === "A" ? "B" : winner.toUpperCase() === "B" ? "A" : "",
    };
  }).filter((entry) => entry.winner);
}

export function localDateStamp(value = new Date(), timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  const day = parts.find((part) => part.type === "day")?.value || "";
  return year && month && day ? `${year}-${month}-${day}` : "";
}

export function formatLogTime(value, timeZone) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "";
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}
