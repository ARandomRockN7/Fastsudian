function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

export function summaryExcerpt(markdown) {
  const text = normalizeNewlines(markdown);
  const match = text.match(/^## (?:Summary|Overview)[ \t]*\n([\s\S]*?)(?=^## |\Z)/m);
  const body = (match ? match[1] : text).replace(/\s+/g, " ").trim();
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
    return `## ${title}\n\nTime: ${entry.savedAt || ""}\nBefore: ${before}\nAfter: ${after}\n`;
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
