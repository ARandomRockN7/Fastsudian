import { inspectNoteBoundaries } from "./sections.mjs";

export const DEFAULT_MY_NOTES = "Write here. A later rebuild of the generated sections should leave this heading and anything under it untouched.";

function sectionBody(markdown) {
  const inspection = inspectNoteBoundaries(markdown);
  if (!inspection.privateSections.length) return null;
  return inspection.privateSections[0].body.replace(/^\n+/, "").replace(/\n+$/, "");
}

export function extractMyNotes(markdown) {
  const body = sectionBody(markdown);
  if (body == null) return DEFAULT_MY_NOTES;
  if (!body.trim()) return "";
  return body;
}

export function myNotesState(markdown) {
  const inspection = inspectNoteBoundaries(markdown);
  if (!inspection.ok) return { status: "review", reason: inspection.reason, body: "" };
  if (!inspection.privateSections.length) return { status: "absent", reason: "", body: DEFAULT_MY_NOTES };
  const body = inspection.privateSections[0].body.replace(/^\n+/, "").replace(/\n+$/, "");
  if (!body.trim()) return { status: "cleared", reason: "", body: "" };
  return { status: "present", reason: "", body };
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
