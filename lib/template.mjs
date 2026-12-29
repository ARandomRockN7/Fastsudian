import { timestampLink } from "./youtube.mjs";
import { durationLabel, formatClock, transcriptPlainText } from "./transcript.mjs";
import { DEFAULT_MY_NOTES, extractMyNotes, slugify, yamlEscape } from "./my-notes.mjs";
import { DEFAULT_NOTE_TEMPLATE } from "./brain.mjs";

export function timeRef(meta, seconds) {
  const clock = formatClock(seconds);
  if (meta.videoId) return `[${clock}](${timestampLink(meta.videoId, seconds)})`;
  return clock;
}

function firstSentences(text, count = 3) {
  const parts = String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, count).join(" ");
}

export function summarySentenceLimit(styleGuide) {
  const matches = [...String(styleGuide || "").matchAll(/summary is (\d+)(?:\s+to\s+(\d+))? sentences?/gi)];
  const match = matches.at(-1);
  if (!match) return 3;
  return Number(match[2] || match[1]) || 3;
}

export function fallbackFields(cues, styleGuide = "") {
  const sampleCues = [];
  const step = Math.max(1, Math.floor((cues || []).length / 6));
  for (let i = 0; i < (cues || []).length && sampleCues.length < 6; i += step) sampleCues.push(cues[i]);
  const summaryCount = Math.max(1, Math.min(4, summarySentenceLimit(styleGuide)));
  return {
    summary: firstSentences(transcriptPlainText(cues), summaryCount) || "Transcript saved. Add a summary after you read it.",
    key_ideas: sampleCues.map((cue) => ({ claim: cue.text, start_seconds: cue.start, quote: "" })),
    definitions: [],
    walkthrough: [],
    questions: ["Which lines should become permanent notes after you review the transcript?"],
    links: [],
  };
}

function renderKeyIdeas(items, meta) {
  if (!(items || []).length) return "- No key ideas were kept from this draft.";
  return items.map((item) => `- ${item.claim} ${timeRef(meta, item.start_seconds)}`).join("\n");
}

function renderDefinitions(items, meta) {
  if (!(items || []).length) return "No definition was stated in the transcript.";
  return items
    .map((item) => `- **${item.term}.** ${item.definition} ${timeRef(meta, item.start_seconds)}`)
    .join("\n");
}

function renderWalkthrough(items, meta) {
  if (!(items || []).length) return "No walkthrough steps were kept from this draft.";
  return items
    .map((item) => {
      const lines = [`### ${item.heading} — ${timeRef(meta, item.start_seconds)}`, "", item.body || ""];
      if (item.quote) lines.push("", `> "${item.quote}"`);
      return lines.join("\n");
    })
    .join("\n\n");
}

function renderQuestions(items) {
  if (!(items || []).length) return "- Which lines should become permanent notes after you review the transcript?";
  return items.map((item) => `- ${item}`).join("\n");
}

function renderTranscript(cues, meta) {
  return (cues || []).map((cue) => `- ${timeRef(meta, cue.start)} ${cue.text}`).join("\n");
}

function renderLinks(items) {
  if (!(items || []).length) return "- Suggested links stay empty until you add them.";
  return items.map((item) => `- [[${String(item).replace(/^\[\[|\]\]$/g, "")}]]`).join("\n");
}

function sourceLine(meta) {
  if (meta.watchUrl) return `[YouTube](${meta.watchUrl})`;
  return "pasted transcript. No YouTube link was provided.";
}

function sourceBlock(meta) {
  const lines = [];
  if (meta.watchUrl) lines.push(`- Video: ${meta.watchUrl}`);
  else lines.push("- Video: none. This note was made from a transcript only.");
  lines.push(`- Transcript source: ${meta.transcriptSource}`);
  return lines.join("\n");
}

function statusCallout({ openaiMissing, fallback }) {
  if (!openaiMissing) return "";
  if (fallback) {
    return "> [!warning] OpenAI key missing\n> `OPENAI_API_KEY` is not set on the server. This is the transcript-only fallback. Copy the compiled prompt into ChatGPT, then paste the result back to render a study note.\n";
  }
  return "> [!warning] OpenAI key missing\n> `OPENAI_API_KEY` is not set on the server. This note was rendered from the pasted ChatGPT result and the current template.\n";
}

function droppedBlock(dropped) {
  if (!(dropped || []).length) return "";
  const lines = [
    "## Dropped claims",
    "",
    "These claims were removed because the timestamp or quotation was not in the transcript.",
    "",
  ];
  for (const item of dropped) {
    lines.push(`- ${item.claim || item.term || "claim"} — ${item.reason}`);
  }
  return `${lines.join("\n")}\n`;
}

export function renderFromTemplate({
  template,
  meta,
  fields,
  cues,
  previousMarkdown,
  openaiMissing = false,
  fallback = false,
  dropped = [],
}) {
  const myNotes = previousMarkdown ? extractMyNotes(previousMarkdown) : DEFAULT_MY_NOTES;
  const title = meta.title || "Transcript notes";
  const values = {
    title: yamlEscape(title).slice(1, -1),
    short_title: title.replace(/[?!.]+$/g, "").trim() || title,
    source_url: meta.watchUrl || meta.transcriptSource || "pasted transcript",
    video_id: meta.videoId || "",
    channel: meta.channel || "",
    duration: meta.duration || durationLabel(cues),
    watched: meta.watched,
    transcript_source: meta.transcriptSource || "",
    revision: String(meta.revision || 1),
    status_callout: statusCallout({ openaiMissing, fallback }),
    source_line: sourceLine(meta),
    summary: fields.summary || "",
    key_ideas: renderKeyIdeas(fields.key_ideas, meta),
    definitions: renderDefinitions(fields.definitions, meta),
    walkthrough: renderWalkthrough(fields.walkthrough, meta),
    questions: renderQuestions(fields.questions),
    transcript: renderTranscript(cues, meta),
    my_notes: myNotes,
    links: renderLinks(fields.links),
    source_block: sourceBlock(meta),
  };

  let markdown = String(template || DEFAULT_NOTE_TEMPLATE);
  for (const [key, value] of Object.entries(values)) {
    markdown = markdown.replaceAll(`{{${key}}}`, String(value ?? ""));
  }
  markdown = markdown.replace(/\{\{[a-z0-9_]+\}\}/gi, "");
  if (dropped.length && !markdown.includes("## Dropped claims")) {
    markdown = markdown.replace("<!-- fastsudian:generated:end -->", `${droppedBlock(dropped)}\n<!-- fastsudian:generated:end -->`);
  }
  if (!/^## My notes\b/m.test(markdown)) {
    markdown = `${markdown.trim()}\n\n## My notes\n\n${myNotes}\n`;
  }
  if (!markdown.endsWith("\n")) markdown += "\n";
  return {
    markdown,
    filename: `${slugify(title)}.md`,
    title,
    myNotes,
  };
}

export function applyEditedMarkdown(markdown, previousMarkdown) {
  const text = String(markdown || "").replace(/\r\n/g, "\n");
  if (!previousMarkdown) return text;
  const myNotes = extractMyNotes(previousMarkdown);
  if (/^## My notes\b/m.test(text)) {
    return text.replace(/^## My notes[ \t]*\n[\s\S]*?(?=^## |\Z)/m, `## My notes\n\n${myNotes}\n\n`);
  }
  return `${text.trim()}\n\n## My notes\n\n${myNotes}\n`;
}
