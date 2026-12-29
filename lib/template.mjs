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
  return Number(match[1]) || 3;
}

function wordCount(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function cleanSpoken(text) {
  return String(text || "")
    .replace(/\((?:laughter|applause|music|audience)[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isFiller(text) {
  const value = cleanSpoken(text);
  if (!value) return true;
  if (/^\((?:laughter|applause|music|audience)[^)]*\)\.?$/i.test(value)) return true;
  if (/^(?:laughter|applause)\.?$/i.test(value)) return true;
  if (/^\(audience\)/i.test(value) && wordCount(value) <= 6) return true;
  if (
    /^(?:good morning|good afternoon|good evening|hello|hi there|how are you|thank you|thanks|it's been great)\b/i.test(value) &&
    wordCount(value) <= 8
  ) {
    return true;
  }
  return false;
}

function cueSentences(cues) {
  const sentences = [];
  let buffer = "";
  let start = 0;
  let cueRef = null;
  const flush = (text) => {
    const value = String(text || "").trim();
    if (value) sentences.push({ text: cleanSpoken(value) || value, start, cue: cueRef });
  };
  for (const cue of cues || []) {
    const piece = String(cue.text || "").trim();
    if (!piece) continue;
    if (!buffer) {
      start = cue.start;
      cueRef = cue;
    }
    buffer = buffer ? `${buffer} ${piece}` : piece;
    const parts = buffer.split(/(?<=[.!?])\s+/);
    if (/[.!?]["']?$/.test(buffer)) {
      for (const part of parts) flush(part);
      buffer = "";
      cueRef = null;
    } else if (parts.length > 1) {
      for (const part of parts.slice(0, -1)) flush(part);
      buffer = parts.at(-1) || "";
    }
  }
  if (buffer) flush(buffer);
  return sentences;
}

function substantiveSentences(cues) {
  const sentences = cueSentences(cues).filter((item) => !isFiller(item.text));
  const complete = sentences.filter(
    (item) => wordCount(item.text) >= 8 && /^[A-Z0-9"']/.test(item.text) && /[.!?]["']?$/.test(item.text),
  );
  if (complete.length) return complete;
  const meaty = sentences.filter((item) => wordCount(item.text) >= 8 && /^[A-Z0-9"']/.test(item.text));
  return meaty.length ? meaty : sentences;
}

function clipSentence(text, maxWords = 28) {
  const words = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= maxWords) return words.join(" ");
  return `${words.slice(0, maxWords).join(" ")}…`;
}

function pickSpread(items, count) {
  if (!items.length) return [];
  if (items.length <= count) return items;
  const picked = [];
  const used = new Set();
  for (let i = 0; i < count; i += 1) {
    const index = Math.round((i * (items.length - 1)) / Math.max(1, count - 1));
    if (used.has(index)) continue;
    used.add(index);
    picked.push(items[index]);
  }
  return picked;
}

function fallbackDefinitions(cues) {
  const found = [];
  const seen = new Set();
  for (const sentence of cueSentences(cues)) {
    const text = String(sentence.text || "");
    const defined = text.match(
      /\b([A-Za-z][A-Za-z'-]{2,30})\s*(?:--|—|,)?\s*(?:which I\s+)?define(?:s|d)? as\s+(.{8,120})/i,
    );
    const named = text.match(/\bdefine(?:s|d)?\s+([A-Za-z][A-Za-z'-]{2,30})\s+as\s+(.{8,120})/i);
    const stated = text.match(/\b([A-Za-z][A-Za-z'-]{2,30})\s+(?:is defined as|means|refers to)\s+(.{8,120})/i);
    const match = defined || named || stated;
    if (!match) continue;
    const term = match[1].trim();
    const key = term.toLowerCase();
    if (seen.has(key) || isFiller(term)) continue;
    seen.add(key);
    found.push({
      term,
      definition: match[2].replace(/[.?!]+$/, "").replace(/\s+--.*$/, "").trim(),
      start_seconds: sentence.start,
    });
    if (found.length >= 4) break;
  }
  return found;
}

function fallbackWalkthrough(cues) {
  const sentences = substantiveSentences(cues);
  if (!sentences.length) return [];
  const steps = Math.min(4, Math.max(1, Math.ceil(sentences.length / 6)));
  const size = Math.ceil(sentences.length / steps);
  const walkthrough = [];
  for (let i = 0; i < sentences.length; i += size) {
    const chunk = sentences.slice(i, i + size);
    const bodySentences = chunk.map((item) => item.text).slice(0, 4);
    if (!bodySentences.length) continue;
    const heading = clipSentence(bodySentences[0], 8).replace(/[.?!]+$/, "") || `From ${formatClock(chunk[0].start)}`;
    const quote = bodySentences.find((text) => wordCount(text) >= 8 && wordCount(text) <= 28) || "";
    walkthrough.push({
      heading,
      start_seconds: chunk[0].start,
      body: bodySentences.join(" "),
      quote,
    });
  }
  return walkthrough;
}

export function fallbackFields(cues, styleGuide = "") {
  const summaryCount = Math.max(1, Math.min(4, summarySentenceLimit(styleGuide)));
  const opening = substantiveSentences(cues);
  const summary =
    opening
      .slice(0, summaryCount)
      .map((item) => item.text)
      .join(" ") ||
    firstSentences(transcriptPlainText(cues), summaryCount) ||
    "Transcript saved. Add a summary after you read it.";
  const keyIdeas = pickSpread(opening, Math.min(8, Math.max(5, Math.min(opening.length, 8)))).map((item) => ({
    claim: clipSentence(item.text),
    start_seconds: item.start,
    quote: "",
  }));
  const key_ideas = keyIdeas.length
    ? keyIdeas
    : (cues || []).slice(0, 6).map((cue) => ({ claim: cue.text, start_seconds: cue.start, quote: "" }));
  const definitions = fallbackDefinitions(cues);
  const walkthrough = fallbackWalkthrough(cues);
  return {
    summary,
    key_ideas,
    definitions,
    walkthrough,
    questions: fallbackQuestions({ summary, keyIdeas: key_ideas, definitions, walkthrough }),
    links: [],
  };
}

export function fallbackQuestions({ summary, keyIdeas = [], definitions = [], walkthrough = [] }) {
  const questions = ["What is the speaker's main argument, in one or two sentences?"];
  if (definitions[0]?.term) {
    questions.push(`How does the note define ${definitions[0].term}?`);
  } else if (keyIdeas[0]?.claim) {
    questions.push("Which claim in Key ideas is the most important to remember later, and why?");
  }
  if (walkthrough[0]?.heading) {
    questions.push(`What happens in the walkthrough step "${walkthrough[0].heading}"?`);
  } else if (summary) {
    questions.push("Which sentence in the summary would you still want to remember a week later?");
  }
  return questions.slice(0, 3);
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
