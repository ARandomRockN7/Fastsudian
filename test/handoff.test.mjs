import test from "node:test";
import assert from "node:assert/strict";
import { extractMyNotes, myNotesState } from "../lib/my-notes.mjs";
import { inspectNoteBoundaries } from "../lib/sections.mjs";
import { compactStudyExample } from "../lib/gold.mjs";
import { parseTranscript } from "../lib/transcript.mjs";
import { buildNote } from "../lib/pipeline.mjs";
import { POST } from "../api/note.js";

test("section lookup keeps fences, CRLF, nested headings, and a cleared private section", () => {
  const note = "## My notes\r\n\r\n  keep indent\r\n### Detail\r\nZone Z\r\n\r\n## Links\r\n\r\n[[Keep]]\r\n";
  assert.equal(extractMyNotes(note), "  keep indent\n### Detail\nZone Z");
  assert.equal(myNotesState("## My notes\n\n## Links\n").status, "cleared");
  assert.equal(myNotesState("## Summary\nNone").status, "absent");
  const fenced = "## Summary\n\n```\n## My notes\nnot private\n```\n\n## My notes\n\nReal note\n";
  assert.equal(extractMyNotes(fenced), "Real note");
  assert.equal(inspectNoteBoundaries("## My notes\n\nOne\n\n## My notes\n\nTwo\n").ok, false);
  assert.equal(inspectNoteBoundaries("## Summary\n\n```\nunclosed\n").ok, false);
});

test("plain paragraphs stay untimed and a geometry definition stays grounded", async () => {
  const parsed = parseTranscript("A triangle has three sides.\n\nThe angles add to 180 degrees.", "manual");
  assert.equal(parsed.format, "plain");
  assert.equal(parsed.cues.every((cue) => cue.timed === false), true);
  const note = await buildNote({
    mode: "manual",
    title: "Geometry",
    transcript: "0:04\nA right angle measures 90 degrees.\n0:10\nHypotenuse: the side opposite the right angle.\n",
    intent: "transcript",
  });
  assert.match(note.markdown, /paragraph|0:04|0:10/);
  assert.match(note.markdown, /Hypotenuse/);
  assert.equal(note.markdown.includes("0:00"), false);
  assert.equal(note.message, "Transcript only.");
  assert.equal(note.openai, "unused");
});

test("blank paste and unknown intent are rejected without replacing a note", async () => {
  const blank = await POST(new Request("http://127.0.0.1/api/note", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "manual",
      title: "Geometry",
      transcript: "0:04\nA right angle measures 90 degrees.\n",
      intent: "paste",
      chatgptResult: "   ",
    }),
  }));
  assert.equal(blank.status, 400);
  const unknown = await POST(new Request("http://127.0.0.1/api/note", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "manual",
      transcript: "0:04\nA right angle measures 90 degrees.\n",
      intent: "surprise",
    }),
  }));
  assert.equal(unknown.status, 400);
});

test("advanced tools start closed and phones have Source and Note navigation", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(html, /<details id="brain-wrap"/);
  assert.match(html, /<details id="eval-wrap">/);
  assert.match(html, /<details id="edit-log-wrap">/);
  assert.match(html, /<details id="preference-log-wrap">/);
  assert.match(html, /<details id="more-actions-wrap">/);
  assert.match(html, /<details id="chatgpt-wrap"/);
  assert.match(html, /<details id="rebuild-wrap">/);
  assert.match(html, /id="build-btn">Write note</);
  assert.equal(/<details[^>]*\sopen/.test(html), false);
  assert.match(html, /id="phone-source-btn"/);
  assert.match(html, /id="phone-note-btn"/);
  assert.match(html, />Source</);
  assert.match(html, />Note</);
  assert.match(css, /--target: 44px/);
  assert.match(css, /body\[data-phone-pane="source"\] \.preview-section \{ display: none; \}/);
  assert.match(app, /setPhonePane/);
  assert.match(app, /Back to claim|backToClaimBtn/);
  assert.match(app, /Couldn’t save in this browser. Download your note./);
});

test("a gold example omits private notes and an ambiguous note is left out", () => {
  const kept = compactStudyExample("## Summary\n\nKeep this.\n\n## Transcript\n\nOLD\n\n## My notes\n\nPRIVATE\n");
  assert.match(kept, /Keep this/);
  assert.equal(kept.includes("PRIVATE"), false);
  assert.equal(kept.includes("OLD"), false);
  assert.equal(compactStudyExample("## My notes\n\nA\n\n## My notes\n\nB\n"), "");
});
