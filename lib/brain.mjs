import { GOLD_ACTIVE_LIMIT, goldBlocks } from "./gold.mjs";

export const MODEL_NAME = "gpt-6-luna";

export const DEFAULT_STYLE_GUIDE = `Write for yourself, a week later, when the video is no longer fresh.

1. The summary is 2 to 4 sentences. It states the speaker’s main argument. It does not open with “In this video” or “The speaker discusses.”
2. Each key idea is one sentence, in your study voice, plus one timestamp link. Aim for 5 to 8 key ideas on a 20-minute talk. A 3-hour lecture can have more, still one sentence each.
3. A definition appears only when the transcript states the term. Keep the speaker’s wording when the wording is the definition. Otherwise paraphrase and keep a short quote only if the quote is the point.
4. The walkthrough follows time order. Each step has a short heading, 2 to 4 sentences, and at most one quote. A quote is at most two sentences and must appear in the transcript.
5. Questions to revisit are questions you could actually answer later. Two or three is enough. Do not ask the model to invent homework.
6. Every claim that depends on the video carries a timestamp that exists in the transcript. If the timestamp is missing, drop the claim.
7. Prefer the transcript’s words for names, numbers, and titles. If the caption looks misheard, keep the caption wording and flag it in Questions to revisit.
8. Do not add facts from outside the transcript. Background you already know belongs in My notes.
9. Use Obsidian Markdown: headings, lists, block quotes, callouts, and [[wikilinks]]. Do not use HTML for ordinary note text.
10. Callouts are for status, such as a missing key or a hand-written sample. Study content stays in ordinary headings.
11. Tone is plain and specific. Short sentences. No pep talk, no “delve,” no closing pep paragraph.
12. The full transcript may stay at the bottom for checking quotes. The study sections come first.`;

export const DEFAULT_NOTE_TEMPLATE = `---
title: "{{title}}"
aliases:
  - "{{short_title}}"
source: "{{source_url}}"
video_id: {{video_id}}
channel: "{{channel}}"
duration: "{{duration}}"
watched: {{watched}}
transcript_source: "{{transcript_source}}"
tags:
  - youtube
  - fastsudian
revision: {{revision}}
---

# {{title}}

{{status_callout}}
Source: {{source_line}}

<!-- fastsudian:generated:start -->

## Summary

{{summary}}

## Key ideas

{{key_ideas}}

## Definitions

{{definitions}}

## Walkthrough

{{walkthrough}}

## Questions to revisit

{{questions}}

## Transcript

{{transcript}}

<!-- fastsudian:generated:end -->

## My notes

{{my_notes}}

## Links

{{links}}

## Source

{{source_block}}
`;

export const DEFAULT_GOLD_EXAMPLES = `Active example 1: hand-written sample for “Do schools kill creativity?”
This sample is the target shape. It is not ChatGPT output.

## Summary

Robinson argues that schools rank subjects in a fixed order, treat academic ability as the whole of intelligence, and miss talents that do not fit that order. He wants education to treat creativity as seriously as literacy, and to educate the whole person.

## Key ideas

- Every education system he has seen puts mathematics and languages at the top, then the humanities, with the arts at the bottom. [8:19]
- He defines creativity as "the process of having original ideas that have value." [12:48]
- Intelligence is diverse, dynamic, and distinct. The Gillian Lynne story is his example of a talent school nearly treated as a disorder. [14:43]

## Definitions

- **Hierarchy of subjects.** His claim that school systems share one ranking, with math and languages above the arts. [8:19]

## Walkthrough

### Subject hierarchy — [8:19]

> "every education system on earth has the same hierarchy of subjects."

He says math is important and dance is too, and that no system teaches dance every day the way it teaches mathematics.

## Questions to revisit

- Where does a subject I care about sit in the hierarchy he describes?
- Which of his claims are observations from his own career, and which are arguments I should check against other sources?`;

export const SAMPLE_CHATGPT_RESULT = `{
  "summary": "Robinson argues that schools rank subjects in a fixed order, treat academic ability as the whole of intelligence, and miss talents that do not fit that order. He wants education to treat creativity as seriously as literacy.",
  "key_ideas": [
    {
      "claim": "Every education system he has seen puts mathematics and languages at the top, then the humanities, with the arts at the bottom.",
      "start_seconds": 499,
      "quote": ""
    },
    {
      "claim": "He defines creativity as the process of having original ideas that have value.",
      "start_seconds": 768,
      "quote": "the process of having original ideas that have value"
    }
  ],
  "definitions": [
    {
      "term": "Hierarchy of subjects",
      "definition": "His claim that school systems share one ranking, with math and languages above the arts.",
      "start_seconds": 499,
      "quote": ""
    }
  ],
  "walkthrough": [
    {
      "heading": "Subject hierarchy",
      "start_seconds": 499,
      "body": "He says math is important and dance is too, and that no system teaches dance every day the way it teaches mathematics.",
      "quote": "every education system on earth has the same hierarchy of subjects."
    }
  ],
  "questions": [
    "Where does a subject I care about sit in the hierarchy he describes?",
    "Which of his claims should I check against other sources?"
  ]
}`;

export function defaultBrain() {
  return {
    styleGuide: DEFAULT_STYLE_GUIDE,
    noteTemplate: DEFAULT_NOTE_TEMPLATE,
    goldExamples: DEFAULT_GOLD_EXAMPLES,
    goldLog: "",
    model: MODEL_NAME,
  };
}

export function normalizeBrain(input = {}) {
  const defaults = defaultBrain();
  return {
    styleGuide: String(input.styleGuide || defaults.styleGuide).trim() || defaults.styleGuide,
    noteTemplate: String(input.noteTemplate || defaults.noteTemplate).trim() || defaults.noteTemplate,
    goldExamples: String(input.goldExamples || defaults.goldExamples).trim() || defaults.goldExamples,
    goldLog: String(input.goldLog || "").trim(),
    model: String(input.model || defaults.model).trim() || defaults.model,
  };
}

export function transcriptWithTimestamps(cues) {
  return (cues || [])
    .map((cue) => `[${Number(cue.start).toFixed(1)}s] ${cue.text}`)
    .join("\n");
}

export function compilePrompt({ brain, title, videoId, cues }) {
  const current = normalizeBrain(brain);
  const activeGold = goldBlocks(current.goldExamples).slice(-GOLD_ACTIVE_LIMIT).join("\n\n") || current.goldExamples;
  return `# Identity
You write Obsidian study notes for one student. The note should be easy to reread a week later.
Model pin: ${current.model}

# Instructions
Follow the style rules and the note template exactly.
Return JSON with this shape:
{
  "summary": "string",
  "key_ideas": [{ "claim": "string", "start_seconds": 0, "quote": "string" }],
  "definitions": [{ "term": "string", "definition": "string", "start_seconds": 0, "quote": "string" }],
  "walkthrough": [{ "heading": "string", "start_seconds": 0, "body": "string", "quote": "string" }],
  "questions": ["string"]
}
Do not invent timestamps or quotations.
If the transcript does not support a definition, return an empty definitions list.
Put outside knowledge nowhere in the generated fields.
Markdown is also accepted if JSON is awkward, using the template headings.

# Style rules
${current.styleGuide}

# Template
${current.noteTemplate}

# Examples
${activeGold}

# Transcript
Title: ${title || "Transcript notes"}
Video: ${videoId || "none"}
${transcriptWithTimestamps(cues)}
`;
}

function stripFence(text) {
  const trimmed = String(text || "").trim();
  const match = trimmed.match(/^```(?:json|markdown|md)?\s*([\s\S]*?)```$/i);
  return match ? match[1].trim() : trimmed;
}

function sectionBody(markdown, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(markdown || "").match(new RegExp(`^## ${escaped}[ \\t]*\\n([\\s\\S]*?)(?=^## |\\Z)`, "m"));
  return match ? match[1].trim() : "";
}

function parseClockToSeconds(value) {
  const text = String(value || "").trim();
  const parts = text.split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function timestampFromText(text) {
  const link = String(text || "").match(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]\([^)]+\)/);
  if (link) return parseClockToSeconds(link[1]);
  const plain = String(text || "").match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
  return plain ? parseClockToSeconds(plain[1]) : null;
}

function markdownToFields(markdown) {
  const summary = sectionBody(markdown, "Summary") || sectionBody(markdown, "Overview");
  const keyIdeas = sectionBody(markdown, "Key ideas")
    .split("\n")
    .map((line) => line.replace(/^\s*[-*]\s+/, "").trim())
    .filter(Boolean)
    .map((line) => ({
      claim: line.replace(/\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\([^)]+\)\s*$/, "").replace(/\s+\d{1,2}:\d{2}(?::\d{2})?\s*$/, "").trim(),
      start_seconds: timestampFromText(line) ?? 0,
      quote: "",
    }));
  const definitions = sectionBody(markdown, "Definitions")
    .split("\n")
    .map((line) => line.replace(/^\s*[-*]\s+/, "").trim())
    .filter((line) => line && !/^no definition/i.test(line))
    .map((line) => {
      const term = (line.match(/\*\*(.+?)\*\*/) || [])[1] || line.split(".")[0];
      return {
        term: String(term || "").trim(),
        definition: line.replace(/\*\*(.+?)\*\*[:.]?\s*/, "").replace(/\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\([^)]+\)\s*$/, "").trim(),
        start_seconds: timestampFromText(line) ?? 0,
        quote: "",
      };
    });
  const walkthrough = [];
  const walkBody = sectionBody(markdown, "Walkthrough");
  const steps = walkBody.split(/^### /m).map((part) => part.trim()).filter(Boolean);
  for (const step of steps) {
    const [first, ...rest] = step.split("\n");
    const quote = (rest.join("\n").match(/^>\s*"?(.+?)"?\s*$/m) || [])[1] || "";
    walkthrough.push({
      heading: first.replace(/\s+[—-]\s+.*$/, "").trim(),
      start_seconds: timestampFromText(first) ?? 0,
      body: rest.filter((line) => !line.startsWith(">")).join("\n").trim(),
      quote,
    });
  }
  const questions = sectionBody(markdown, "Questions to revisit")
    .split("\n")
    .map((line) => line.replace(/^\s*[-*]\s+/, "").trim())
    .filter(Boolean);
  if (!summary && !keyIdeas.length && !walkthrough.length) return null;
  return { summary, key_ideas: keyIdeas, definitions, walkthrough, questions };
}

export function parseChatgptResult(raw) {
  const text = stripFence(raw);
  if (!text) {
    const err = new Error("Paste the ChatGPT result first.");
    err.status = 400;
    throw err;
  }
  if (text.startsWith("{")) {
    try {
      return { kind: "json", fields: JSON.parse(text) };
    } catch {
      const err = new Error("The pasted ChatGPT result looks like JSON, but it did not parse.");
      err.status = 400;
      throw err;
    }
  }
  const fields = markdownToFields(text);
  if (fields) return { kind: "markdown-fields", fields, markdown: text };
  return { kind: "markdown", markdown: text };
}
