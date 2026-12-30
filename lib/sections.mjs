export function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function fenceOpen(line) {
  const match = String(line || "").match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (!match) return null;
  return { mark: match[1][0], size: match[1].length };
}

function fenceClose(line, fence) {
  const match = String(line || "").match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
  return Boolean(match && match[1][0] === fence.mark && match[1].length >= fence.size);
}

export function scanMarkdown(markdown) {
  const text = normalizeNewlines(markdown);
  const lines = text.split("\n");
  const headings = [];
  let fence = null;
  let offset = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fence) {
      if (fenceClose(line, fence)) fence = null;
    } else {
      const opened = fenceOpen(line);
      if (opened) fence = opened;
      else {
        const heading = line.match(/^##[ \t]+(.+?)[ \t]*$/);
        if (heading) headings.push({ title: heading[1].trim(), line: index, start: offset, headingEnd: offset + line.length });
      }
    }
    offset += line.length + (index < lines.length - 1 ? 1 : 0);
  }
  return { text, headings, malformedFence: Boolean(fence) };
}

export function locateSections(markdown, title) {
  const scan = scanMarkdown(markdown);
  const wanted = String(title || "").trim().toLowerCase();
  const matches = scan.headings.filter((heading) => heading.title.toLowerCase() === wanted);
  return matches.map((heading) => {
    const next = scan.headings.find((item) => item.start > heading.start);
    const bodyStart = heading.headingEnd + (scan.text[heading.headingEnd] === "\n" ? 1 : 0);
    const end = next ? next.start : scan.text.length;
    return {
      title: heading.title,
      start: heading.start,
      bodyStart,
      end,
      body: scan.text.slice(bodyStart, end),
    };
  });
}

export function inspectNoteBoundaries(markdown) {
  const scan = scanMarkdown(markdown);
  const privateSections = locateSections(markdown, "My notes");
  if (scan.malformedFence) {
    return {
      ok: false,
      reason: "A code fence is not closed. Review the note before regenerating or reusing it as an example.",
      privateSections,
    };
  }
  if (privateSections.length > 1) {
    return {
      ok: false,
      reason: "This note has more than one My notes section. Review it before regenerating or reusing it as an example.",
      privateSections,
    };
  }
  return { ok: true, reason: "", privateSections, absent: privateSections.length === 0 };
}

export function replaceSection(markdown, title, replacement) {
  const sections = locateSections(markdown, title);
  if (sections.length !== 1) return null;
  const section = sections[0];
  const text = normalizeNewlines(markdown);
  return `${text.slice(0, section.start)}${replacement}${text.slice(section.end)}`;
}

export function omitSections(markdown, titles) {
  const scan = scanMarkdown(markdown);
  const blocked = new Set((titles || []).map((title) => String(title).toLowerCase()));
  let text = scan.text;
  const hits = scan.headings.filter((heading) => blocked.has(heading.title.toLowerCase())).sort((a, b) => b.start - a.start);
  for (const heading of hits) {
    const next = scan.headings.find((item) => item.start > heading.start);
    const end = next ? next.start : text.length;
    text = `${text.slice(0, heading.start)}${text.slice(end)}`;
  }
  return text;
}
