function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(text) {
  let html = escapeHtml(text);
  html = html.replace(/\[\[([^\]]+)\]\]/g, "<span class=\"wikilink\">[[$1]]</span>");
  html = html.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  return html;
}

function parseFrontmatter(markdown) {
  const text = String(markdown || "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) return { props: [], body: text };
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) return { props: [], body: text };
  const yaml = text.slice(4, end);
  const props = [];
  let current = null;
  for (const line of yaml.split("\n")) {
    const list = line.match(/^\s+-\s+(.*)$/);
    if (list && current) {
      current.value = current.value ? `${current.value}, ${list[1]}` : list[1];
      continue;
    }
    const pair = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!pair) continue;
    current = { key: pair[1], value: pair[2].replace(/^"|"$/g, "") };
    props.push(current);
  }
  return { props, body: text.slice(end + 5) };
}

function sectionBody(markdown, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(markdown || "")
    .replace(/\r\n/g, "\n")
    .match(new RegExp(`^## ${escaped}[ \\t]*\\n([\\s\\S]*?)(?=^## |\\Z)`, "m"));
  return match ? match[1].trim() : "";
}

export function renderCompareHtml(markdown) {
  const summary = sectionBody(markdown, "Summary");
  const keyIdeas = sectionBody(markdown, "Key ideas");
  return [
    "<h2>Summary</h2>",
    summary ? `<p>${inline(summary.replace(/\n+/g, " "))}</p>` : "<p>No summary was kept.</p>",
    "<h2>Key ideas</h2>",
    renderNoteHtml(`## Key ideas\n\n${keyIdeas || "- No key ideas were kept."}`).replace(/^<h2>Key ideas<\/h2>\n?/, ""),
  ].join("\n");
}

export function renderNoteHtml(markdown) {
  const { props, body } = parseFrontmatter(markdown);
  const lines = body.split("\n");
  const html = [];
  if (props.length) {
    html.push('<details class="properties-fold" open>');
    html.push("<summary>Properties</summary>");
    html.push('<dl class="properties">');
    for (const prop of props) {
      html.push(`<div><dt>${escapeHtml(prop.key)}</dt><dd>${escapeHtml(prop.value)}</dd></div>`);
    }
    html.push("</dl>");
    html.push("</details>");
  }

  let i = 0;
  let inList = false;
  let inQuote = false;
  let inTranscript = false;
  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };
  const closeQuote = () => {
    if (inQuote) {
      html.push("</blockquote>");
      inQuote = false;
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("<!--")) {
      i += 1;
      continue;
    }
    if (line.startsWith("# ")) {
      closeList();
      closeQuote();
      html.push(`<h1>${inline(line.slice(2))}</h1>`);
    } else if (line.startsWith("## Transcript")) {
      closeList();
      closeQuote();
      if (inTranscript) html.push("</details>");
      html.push("<details class=\"transcript-fold\"><summary>Transcript</summary>");
      inTranscript = true;
    } else if (line.startsWith("## ")) {
      closeList();
      closeQuote();
      if (inTranscript) {
        html.push("</details>");
        inTranscript = false;
      }
      html.push(`<h2>${inline(line.slice(3))}</h2>`);
    } else if (line.startsWith("### ")) {
      closeList();
      closeQuote();
      html.push(`<h3>${inline(line.slice(4))}</h3>`);
    } else if (line.startsWith("> [!warning]")) {
      closeList();
      closeQuote();
      html.push(`<aside class="callout warning"><strong>${inline(line.replace("> [!warning]", "").trim() || "Warning")}</strong><p class="warning-short">Transcript-only note.</p>`);
      i += 1;
      while (i < lines.length && lines[i].startsWith(">")) {
        html.push(`<p class="warning-detail">${inline(lines[i].replace(/^>\s?/, ""))}</p>`);
        i += 1;
      }
      html.push("</aside>");
      continue;
    } else if (line.startsWith(">")) {
      closeList();
      if (!inQuote) {
        html.push("<blockquote>");
        inQuote = true;
      }
      html.push(`<p>${inline(line.replace(/^>\s?/, ""))}</p>`);
    } else if (/^\s*[-*]\s+/.test(line)) {
      closeQuote();
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inline(line.replace(/^\s*[-*]\s+/, ""))}</li>`);
    } else if (!line.trim()) {
      closeList();
      closeQuote();
    } else {
      closeList();
      closeQuote();
      html.push(`<p>${inline(line)}</p>`);
    }
    i += 1;
  }
  closeList();
  closeQuote();
  if (inTranscript) html.push("</details>");
  return html.join("\n");
}
