import { sentenceCount } from "./propose.mjs";

function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

function normalizeWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function templateHeadings(template) {
  return [...normalizeNewlines(template).matchAll(/^## (.+)$/gm)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

export function noteHeadings(markdown) {
  return [...normalizeNewlines(markdown).matchAll(/^## (.+)$/gm)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

export function summaryLengthRule(styleGuide) {
  const matches = [...String(styleGuide || "").matchAll(/summary is (\d+)(?:\s+to\s+(\d+))? sentences?/gi)];
  const match = matches.at(-1);
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] ? Number(match[2]) : min;
  if (!min || !max) return null;
  return {
    min,
    max,
    text: min === max ? `${min} sentence${min === 1 ? "" : "s"}` : `${min} to ${max} sentences`,
  };
}

function summaryBody(markdown) {
  const text = normalizeNewlines(markdown);
  const heading = noteHeadings(text).find((name) => /summary|overview/i.test(name)) || "Summary";
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`^## ${escaped}[ \\t]*\\n([\\s\\S]*?)(?=^## |\\Z)`, "m"));
  return match ? match[1].trim() : "";
}

function studyBody(markdown) {
  const text = normalizeNewlines(markdown);
  const start = text.indexOf("<!-- fastsudian:generated:start -->");
  const end = text.indexOf("<!-- fastsudian:generated:end -->");
  const generated = start >= 0 && end > start ? text.slice(start, end) : text;
  return generated.replace(/^## Transcript\b[\s\S]*?(?=^## |\Z)/m, "");
}

function extractQuotes(markdown) {
  const body = studyBody(markdown);
  const quotes = [];
  for (const match of body.matchAll(/^>\s*"([^"]+)"/gm)) quotes.push(match[1].trim());
  for (const match of body.matchAll(/^>\s*“([^”]+)”/gm)) quotes.push(match[1].trim());
  return [...new Set(quotes.filter(Boolean))];
}

function quoteInTranscript(quote, transcript) {
  const haystack = normalizeWords(transcript);
  const needle = normalizeWords(quote);
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  const snippet = needle.split(" ").slice(0, 12).join(" ");
  return Boolean(snippet) && haystack.includes(snippet);
}

export function evaluateNote({ markdown, template, transcript, styleGuide }) {
  const checks = [];
  const expected = templateHeadings(template);
  const actual = noteHeadings(markdown);
  const missing = expected.filter((heading) => !actual.includes(heading));
  const expectedOrder = expected.filter((heading) => actual.includes(heading));
  const actualOrder = actual.filter((heading) => expected.includes(heading));
  const orderOk = expectedOrder.join("\n") === actualOrder.join("\n");
  checks.push({
    id: "headings",
    label: "Headings match the template",
    ok: missing.length === 0 && orderOk && expected.length > 0,
    detail: missing.length
      ? `Missing: ${missing.join(", ")}`
      : orderOk
        ? `Found ${expected.join(", ")}`
        : "Template headings are present, but the order does not match.",
  });

  const timestampHits = [...normalizeNewlines(markdown).matchAll(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]|\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g)];
  checks.push({
    id: "timestamps",
    label: "Timestamps exist",
    ok: timestampHits.length > 0,
    detail: timestampHits.length ? `${timestampHits.length} timestamp(s) found` : "No timestamps were found in the note.",
  });

  const quotes = extractQuotes(markdown);
  const missingQuotes = quotes.filter((quote) => !quoteInTranscript(quote, transcript));
  checks.push({
    id: "quotes",
    label: "Quotes appear in the transcript",
    ok: missingQuotes.length === 0,
    detail: quotes.length
      ? missingQuotes.length
        ? `Not in the transcript: ${missingQuotes.slice(0, 3).join(" | ")}`
        : `${quotes.length} quote(s) found in the transcript`
      : "No quotes to check.",
  });

  const myNotes = /^## My notes\b/m.test(normalizeNewlines(markdown));
  checks.push({
    id: "my-notes",
    label: "My notes is present",
    ok: myNotes,
    detail: myNotes ? "Found ## My notes" : "The note is missing ## My notes.",
  });

  const rule = summaryLengthRule(styleGuide);
  if (rule) {
    const count = sentenceCount(summaryBody(markdown));
    const ok = count >= rule.min && count <= rule.max;
    checks.push({
      id: "summary-length",
      label: "Summary length matches the style rule",
      ok,
      detail: ok
        ? `Found ${count} sentence${count === 1 ? "" : "s"}; the rule asks for ${rule.text}.`
        : `The summary length does not match the rule. Found ${count} sentence${count === 1 ? "" : "s"}; the rule asks for ${rule.text}.`,
    });
  }

  return {
    ok: checks.every((check) => check.ok),
    checks,
  };
}
