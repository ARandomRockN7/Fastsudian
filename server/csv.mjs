/** RFC-style comma parser that keeps every field as text. */
export function parseCsv(text) {
  const input = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      row.push(field);
      field = "";
      if (row.some((cell) => cell.length > 0) || row.length > 1) rows.push(row);
      row = [];
      if (ch === "\r" && input[i + 1] === "\n") i += 2;
      else i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoted) {
    const err = new Error("CSV ended inside a quoted field.");
    err.status = 400;
    throw err;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0) || row.length > 1) rows.push(row);
  }
  return rows;
}

export function stringifyCsv(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
          return value;
        })
        .join(","),
    )
    .join("\n") + (rows.length ? "\n" : "");
}

const HEADER_ALIASES = {
  id: ["id", "index", "prompt_id", "prompt id", "source_id", "source id"],
  question: ["question", "front", "prompt"],
  answer: ["answer", "back"],
  deck: ["deck", "decks"],
  tags: ["tags", "tag"],
  source: ["source", "source_ids", "source ids"],
};

export function detectHeader(row) {
  const normalized = row.map((cell) => cell.trim().toLowerCase());
  const hits = normalized.filter((cell) =>
    Object.values(HEADER_ALIASES).some((aliases) => aliases.includes(cell)),
  );
  return hits.length >= 2;
}

export function suggestMapping(rows) {
  if (!rows.length) {
    return { header: false, columns: [], mapping: {} };
  }
  const header = detectHeader(rows[0]);
  const width = Math.max(...rows.map((row) => row.length));
  const columns = header
    ? rows[0].map((cell, index) => cell.trim() || `column_${index + 1}`)
    : Array.from({ length: width }, (_, index) => `column_${index + 1}`);
  const mapping = {};
  if (header) {
    rows[0].forEach((cell, index) => {
      const key = cell.trim().toLowerCase();
      for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(key) && mapping[field] == null) mapping[field] = index;
      }
    });
  } else if (width >= 4) {
    mapping.id = 0;
    mapping.question = 1;
    mapping.answer = 2;
    mapping.deck = 3;
    if (width >= 5) mapping.tags = 4;
    if (width >= 6) mapping.source = 5;
  } else if (width === 3) {
    mapping.question = 0;
    mapping.answer = 1;
    mapping.deck = 2;
  }
  return { header, columns, mapping, sample: rows.slice(header ? 1 : 0, header ? 4 : 3) };
}

export function cell(row, index) {
  if (index == null || index < 0) return "";
  return row[index] == null ? "" : String(row[index]);
}
