export const DEFAULT_MY_NOTES = "Write here. A later rebuild of the generated sections should leave this heading and anything under it untouched.";

export function extractMyNotes(markdown) {
  const text = String(markdown || "").replace(/\r\n/g, "\n");
  const match = text.match(/^## My notes[ \t]*\n([\s\S]*?)(?=^## |\Z)/m);
  if (!match) return DEFAULT_MY_NOTES;
  const body = match[1].replace(/\s+$/g, "").replace(/^\s+/g, "");
  return body || DEFAULT_MY_NOTES;
}

export function yamlEscape(value) {
  return JSON.stringify(String(value ?? ""));
}

export function slugify(value, fallback = "note") {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return slug || fallback;
}
