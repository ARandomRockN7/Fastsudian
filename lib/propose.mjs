import { normalizeBrain } from "./brain.mjs";
import { addGoldExample, nextGoldIndex } from "./gold.mjs";

function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

export function stripMyNotes(markdown) {
  return normalizeNewlines(markdown).replace(/^## My notes[ \t]*\n[\s\S]*?(?=^## |\Z)/m, "");
}

export function noteHeadings(markdown) {
  return [...stripMyNotes(markdown).matchAll(/^## (.+)$/gm)]
    .map((match) => match[1].trim())
    .filter((heading) => heading && heading !== "My notes" && heading !== "Dropped claims");
}

export function sectionBody(markdown, heading) {
  const escaped = String(heading || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = stripMyNotes(markdown).match(new RegExp(`^## ${escaped}[ \\t]*\\n([\\s\\S]*?)(?=^## |\\Z)`, "m"));
  return match ? match[1].trim() : "";
}

export function sentenceCount(text) {
  return String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

function summaryHeading(markdown, template) {
  const fromNote = noteHeadings(markdown).find((heading) => /summary|overview/i.test(heading));
  if (fromNote) return fromNote;
  const fromTemplate = [...String(template || "").matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  return fromTemplate.find((heading) => /\{\{summary\}\}/.test(sectionBody(template, heading)) || /summary|overview/i.test(heading)) || "Summary";
}

function headingRename(original, edited) {
  const before = noteHeadings(original);
  const after = noteHeadings(edited);
  if (before.length !== after.length) return null;
  const changes = [];
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] !== after[i]) changes.push({ from: before[i], to: after[i] });
  }
  if (changes.length === 1 && before.filter((heading, i) => heading !== after[i]).length === 1) {
    return changes[0];
  }
  const missing = before.filter((heading) => !after.includes(heading));
  const added = after.filter((heading) => !before.includes(heading));
  if (missing.length === 1 && added.length === 1) return { from: missing[0], to: added[0] };
  return null;
}

function headingReorder(original, edited) {
  const before = noteHeadings(original);
  const after = noteHeadings(edited);
  if (before.length !== after.length) return false;
  if (before.join("\n") === after.join("\n")) return false;
  return before.slice().sort().join("\n") === after.slice().sort().join("\n");
}

function compactGoldNote(markdown) {
  return String(markdown || "")
    .replace(/\r\n/g, "\n")
    .replace(/^## Transcript[ \t]*\n[\s\S]*?(?=^## |\Z)/m, "## Transcript\n\nThe full transcript is omitted from this gold example.\n\n")
    .trim();
}

function countGoldExamples(goldExamples) {
  const matches = String(goldExamples || "").match(/^Active example \d+:/gm);
  return matches ? matches.length : goldExamples.trim() ? 1 : 0;
}

function plainLine(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

function plainKeyIdeas(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))
    .slice(0, 4);
}

function latestGoldBlock(goldExamples) {
  const parts = String(goldExamples || "")
    .split(/(?=^Active example \d+:)/m)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || "";
}

export function templateHeadingCompare(proposal) {
  if (proposal?.from && proposal?.to) {
    return {
      current: proposal.from,
      proposed: proposal.to,
    };
  }
  return {
    current: "",
    proposed: "",
  };
}

export function goldExampleCompare(goldExamples, note) {
  const count = countGoldExamples(goldExamples);
  const latest = latestGoldBlock(goldExamples);
  const latestLabel = (latest.match(/^Active example \d+:\s*(.*)$/m) || [])[1] || "";
  const latestSummary = plainLine(sectionBody(latest, "Summary"));
  const current = count
    ? [
        `${count} gold example${count === 1 ? "" : "s"} saved.`,
        latestLabel ? `Latest: ${latestLabel}` : "",
        latestSummary ? `Summary: ${latestSummary}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "No gold examples are saved yet.";
  const summary = plainLine(sectionBody(note, "Summary") || sectionBody(note, "Overview"));
  const ideas = plainKeyIdeas(sectionBody(note, "Key ideas"));
  const proposed = [
    "Add this edited note as a gold example.",
    summary ? `Summary: ${summary}` : "",
    ideas.length ? `Key ideas:\n${ideas.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { current, proposed };
}

export function applyProposal(brain, proposal, editedText) {
  const current = normalizeBrain(brain);
  if (!proposal) return current;
  if (proposal.kind === "rule") {
    const line = String(editedText || proposal.rule || "").trim();
    if (!line) return current;
    const nextRule = current.styleGuide.includes(line) ? current.styleGuide : `${current.styleGuide.trim()}\n${line}`;
    return { ...current, styleGuide: nextRule };
  }
  if (proposal.kind === "template") {
    let template = current.noteTemplate;
    const nextHeading = String(editedText || proposal.to || "")
      .replace(/^##\s*/, "")
      .trim();
    if (proposal.from && nextHeading) {
      template = template.replace(new RegExp(`^## ${proposal.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"), `## ${nextHeading}`);
    } else if (editedText) {
      template = String(editedText);
    }
    return { ...current, noteTemplate: template };
  }
  if (proposal.kind === "example") {
    const note = compactGoldNote(editedText || proposal.note);
    if (!note) return current;
    const nextIndex = nextGoldIndex(current.goldExamples, current.goldLog);
    const label = String(proposal.label || "edited note kept as gold.").trim();
    const block = `Active example ${nextIndex}: ${label}\n\n${note}`;
    const capped = addGoldExample(current, block);
    return { ...current, goldExamples: capped.goldExamples, goldLog: capped.goldLog };
  }
  return current;
}

function excerptSentenceCount(text) {
  return sentenceCount(String(text || "").replace(/\s*\.\.\.\s*$/, "").trim());
}

export function shortSummaryComplaint(item) {
  if (!item) return false;
  if (item.kind === "short-summary") return true;
  if (!item.before || !item.after) return false;
  const before = excerptSentenceCount(item.before);
  const after = excerptSentenceCount(item.after);
  return after > 0 && after < before;
}

function repeatedShortSummary(editLog, editedSummary) {
  const rows = editLog || [];
  const saved = rows.filter((item) => item && (item.before || item.after || item.markdown));
  const currentAfter = String(editedSummary || "").replace(/\s+/g, " ").trim();
  let prior = saved.filter(shortSummaryComplaint);
  const last = saved[saved.length - 1];
  if (last && shortSummaryComplaint(last)) {
    const after = String(last.after || "").replace(/\s*\.\.\.\s*$/, "").replace(/\s+/g, " ").trim();
    if (after && (currentAfter.startsWith(after.slice(0, 40)) || after.startsWith(currentAfter.slice(0, 40)))) {
      prior = prior.filter((item) => item !== last);
    }
  }
  const accepted = rows.filter((item) => item?.kind === "short-summary" && !item.before && !item.after);
  return prior.length + accepted.length >= 1;
}

function latestEditReason(editLog, reason) {
  const typed = String(reason || "")
    .replace(/\s+/g, " ")
    .trim();
  if (typed) return typed;
  const rows = [...(editLog || [])].reverse();
  const latestEdit = rows.find((item) => item && (item.before || item.after || item.markdown));
  return latestEdit ? String(latestEdit.reason || "").replace(/\s+/g, " ").trim() : "";
}

function withEditReason(message, reason) {
  if (!reason) return message;
  const noted = /[.!?]$/.test(reason) ? reason : `${reason}.`;
  return `${message} You noted: “${noted}”`;
}

export function proposeBrainUpdate({ original, edited, brain, editLog = [], reason = "" }) {
  const before = stripMyNotes(original).trim();
  const after = stripMyNotes(edited).trim();
  if (!before || !after || before === after) {
    return {
      kind: "none",
      message: "No generated-section edit was found. My notes is ignored, so a style update was not proposed.",
    };
  }

  const current = normalizeBrain(brain);
  const noted = latestEditReason(editLog, reason);
  const rename = headingRename(original, edited);
  if (rename) {
    return {
      kind: "template",
      from: rename.from,
      to: rename.to,
      rule: "",
      note: "",
      message: withEditReason(
        `You renamed the heading “${rename.from}” to “${rename.to}”. Accepting this updates the note template. The brain stays unchanged until you confirm.`,
        noted,
      ),
    };
  }
  if (headingReorder(original, edited)) {
    return {
      kind: "template",
      from: "",
      to: "",
      rule: "",
      note: "",
      proposedTemplate: current.noteTemplate,
      message: withEditReason(
        "You reordered headings in the note. Review the template change, then accept or reject it. The brain stays unchanged until you confirm.",
        noted,
      ),
    };
  }

  const heading = summaryHeading(original, current.noteTemplate);
  const originalSummary = sectionBody(original, heading) || sectionBody(original, "Summary") || sectionBody(original, "Overview");
  const editedSummary = sectionBody(edited, heading) || sectionBody(edited, "Summary") || sectionBody(edited, "Overview");
  const originalCount = sentenceCount(originalSummary);
  const editedCount = sentenceCount(editedSummary);
  const shorterSummary = editedSummary && originalSummary && editedCount > 0 && editedCount < originalCount;
  const repeatedShorter = repeatedShortSummary(editLog, editedSummary);

  if (shorterSummary) {
    const rule = `The summary is ${editedCount} sentence${editedCount === 1 ? "" : "s"}.`;
    return {
      kind: "rule",
      from: "",
      to: "",
      rule,
      note: "",
      editKind: "short-summary",
      message: withEditReason(
        repeatedShorter
          ? `You shortened the summary again. Accepting this adds the rule “${rule}” to the style guide. The brain stays unchanged until you confirm.`
          : `You shortened the summary from ${originalCount} sentences to ${editedCount}. Accepting this adds the rule “${rule}” to the style guide. The brain stays unchanged until you confirm.`,
        noted,
      ),
    };
  }

  return {
    kind: "example",
    from: "",
    to: "",
    rule: "",
    note: edited.trim(),
    message: withEditReason(
      "This edited note can become a gold example. Accepting it adds the edited note to the gold examples. The brain stays unchanged until you confirm.",
      noted,
    ),
  };
}
