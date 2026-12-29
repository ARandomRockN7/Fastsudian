import { cell, parseCsv, stringifyCsv, suggestMapping } from "./csv.mjs";

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function previewImport(text, mappingOverride) {
  const rows = parseCsv(text);
  const suggested = suggestMapping(rows);
  const mapping = { ...suggested.mapping, ...(mappingOverride || {}) };
  return {
    header: suggested.header,
    columns: suggested.columns,
    mapping,
    rowCount: suggested.header ? Math.max(0, rows.length - 1) : rows.length,
    sample: suggested.sample,
  };
}

function splitPipe(answer) {
  return String(answer)
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function importRecords({ text, mapping, rules, previous }) {
  const rows = parseCsv(text);
  const preview = previewImport(text, mapping);
  const dataRows = preview.header ? rows.slice(1) : rows;
  const records = [];
  const seen = new Set();
  for (const row of dataRows) {
    if (row.every((value) => String(value).trim() === "")) continue;
    const id = cell(row, preview.mapping.id).trim();
    const question = cell(row, preview.mapping.question);
    const answer = cell(row, preview.mapping.answer);
    const deck = cell(row, preview.mapping.deck);
    const tags = cell(row, preview.mapping.tags);
    const source = cell(row, preview.mapping.source);
    if (!id) {
      const err = new Error("A record is missing its source ID. Import stopped so nothing is dropped silently.");
      err.status = 400;
      throw err;
    }
    if (seen.has(id)) {
      const err = new Error(`Duplicate ID ${id} in this file. Import stopped for review.`);
      err.status = 400;
      throw err;
    }
    seen.add(id);
    const rule = rules && rules[id] ? rules[id] : null;
    const parts = splitPipe(answer);
    const flags = [];
    if (!rule && parts.length > 1) flags.push("ambiguous_pipe");
    if (rule?.requires_visual) flags.push("requires_visual");
    records.push({
      id,
      question,
      answer,
      deck,
      tags,
      source,
      raw: { question, answer, deck, tags, source },
      rule: rule
        ? {
            concept: rule.concept || null,
            mode: rule.mode || "single",
            requiresVisual: Boolean(rule.requires_visual),
            visualSource: rule.source || null,
            timeSeconds: rule.time_seconds ?? null,
          }
        : null,
      flags,
      approvedEdit: previous?.records?.find((item) => item.id === id)?.approvedEdit || null,
    });
  }

  const conflicts = [];
  if (previous?.records) {
    for (const record of records) {
      const old = previous.records.find((item) => item.id === record.id);
      if (!old) continue;
      const changed =
        old.raw.question !== record.raw.question ||
        old.raw.answer !== record.raw.answer ||
        old.raw.deck !== record.raw.deck;
      if (changed) {
        conflicts.push({
          id: record.id,
          before: old.raw,
          after: record.raw,
        });
      }
    }
  }

  const groups = suggestGroups(records);
  return { preview, records, conflicts, groups };
}

export function suggestGroups(records) {
  const buckets = new Map();
  for (const record of records) {
    const key = record.rule?.concept
      ? `concept:${record.rule.concept}`
      : `answer:${normalizeText(record.answer)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(record.id);
  }
  return [...buckets.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({
      key,
      concept: key.startsWith("concept:") ? key.slice("concept:".length) : null,
      recordIds: ids,
      status: "suggested",
    }));
}

export function applyApprovedEdits(records) {
  return records.map((record) => {
    if (!record.approvedEdit) return record;
    return {
      ...record,
      question: record.approvedEdit.question ?? record.question,
      answer: record.approvedEdit.answer ?? record.answer,
      deck: record.approvedEdit.deck ?? record.deck,
    };
  });
}

export function exportAnki(collection) {
  const records = applyApprovedEdits(collection.records);
  const rows = [["id", "question", "answer", "deck", "tags"]];
  for (const record of records) {
    rows.push([record.id, record.question, record.answer, record.deck, record.tags || ""]);
  }
  const text = `#separator:Comma\n#html:false\n#columns:id,question,answer,deck,tags\n${stringifyCsv(rows)}`;
  const metadata = {
    mapping: { id: 0, question: 1, answer: 2, deck: 3, tags: 4 },
    records: records.map((record) => ({
      id: record.id,
      deck: record.deck,
      rule: record.rule,
      flags: record.flags,
      concept: record.rule?.concept || null,
      approvedEdit: record.approvedEdit,
    })),
    groups: collection.groups,
    note: "Answer rules live in this metadata file. Ordinary flashcards cannot preserve ordered or alternative grading.",
  };
  return { text, metadata };
}

export function gradeAnswer(record, response) {
  const rule = record.rule;
  const given = String(response ?? "").trim();
  if (!rule) {
    return { ok: null, reason: "No explicit answer rule is stored. Raw answer preserved." };
  }
  if (rule.mode === "any_of") {
    const options = splitPipe(record.raw.answer).map((item) => item.toLowerCase());
    return { ok: options.includes(given.toLowerCase()), reason: "any listed alternative is sufficient" };
  }
  if (rule.mode === "all_in_order") {
    const expected = splitPipe(record.raw.answer);
    const actual = splitPipe(given.includes("|") ? given : given);
    const normalizedGiven = given.split("|").map((part) => part.trim());
    const ok =
      normalizedGiven.length === expected.length &&
      expected.every((part, index) => part.toLowerCase() === (normalizedGiven[index] || "").toLowerCase());
    return { ok, reason: "every part is required, in order" };
  }
  return {
    ok: given.toLowerCase() === String(record.raw.answer).trim().toLowerCase(),
    reason: "single exact answer",
  };
}

export function deckCounts(records) {
  const counts = {};
  for (const record of records) {
    const leaf = String(record.deck || "").split("::").pop() || "(none)";
    counts[leaf] = (counts[leaf] || 0) + 1;
  }
  return counts;
}
