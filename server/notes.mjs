import { formatTimestamp, slugify } from "./util.mjs";
import { spanForRange } from "./transcript.mjs";

function isQuestion(text) {
  return /\?/.test(text);
}

function definitionFrom(text) {
  const match = text.match(/^(?:a|an)\s+(.{2,40}?)\s+is\s+(.+)$/i);
  if (!match) return null;
  return { term: match[1].trim(), definition: match[2].trim() };
}

function followingAnswer(cues, index) {
  const next = cues[index + 1];
  if (!next) return null;
  if (isQuestion(next.text)) return null;
  return next;
}

function axisQuestion(text) {
  return /vertical axis|axis measure/i.test(text);
}

export function buildSections({ source, cues, frames }) {
  const kept = frames.filter((frame) => frame.kept);
  return cues.map((cue, index) => {
    const midpoint = (cue.start + cue.end) / 2;
    const frame = kept.find((item) => midpoint >= item.segmentStart && midpoint < item.segmentEnd)
      || kept.find((item) => cue.start >= item.segmentStart && cue.start < item.segmentEnd);
    const answer = isQuestion(cue.text) ? followingAnswer(cues, index) : null;
    const unresolved = [];
    if (isQuestion(cue.text) && !answer) {
      if (axisQuestion(cue.text) && !frame) {
        unresolved.push("This question asks about a visual axis. No screenshot is available, so the answer needs visual verification.");
      } else if (!frame || !frame.visualText) {
        unresolved.push("The transcript asks a question and does not state the answer in the following cue.");
      } else if (axisQuestion(cue.text)) {
        unresolved.push("The vertical-axis answer is taken from a machine reading of the cited frame and still needs review.");
      }
    }
    return {
      id: cue.id,
      cueId: cue.id,
      start: cue.start,
      end: cue.end,
      quote: cue.text,
      frameId: frame ? frame.id : null,
      answerCueId: answer ? answer.id : null,
      unresolved,
      userEdited: false,
      interpretation: "",
    };
  });
}

function frameById(frames, id) {
  return frames.find((frame) => frame.id === id) || null;
}

export function renderNote({ source, cues, frames, sections, revision }) {
  const kept = frames.filter((frame) => frame.kept);
  const glossary = [];
  for (const cue of cues) {
    const found = definitionFrom(cue.text);
    if (found) glossary.push({ ...found, cueId: cue.id, start: cue.start });
  }
  const questions = cues.filter((cue) => isQuestion(cue.text));
  const unresolved = sections.flatMap((section) =>
    section.unresolved.map((text) => ({ sectionId: section.id, start: section.start, text })),
  );
  const title = source.title || "Lecture notes";
  const lines = [];
  lines.push("---");
  lines.push(`title: ${JSON.stringify(title)}`);
  lines.push("aliases:");
  lines.push(`  - ${JSON.stringify(slugify(title))}`);
  lines.push(`source: ${JSON.stringify(source.originalName || source.id)}`);
  lines.push("tags:");
  lines.push("  - lecture");
  lines.push("  - knowledge-funnel");
  lines.push("item_counts:");
  lines.push(`  frames: ${kept.length}`);
  lines.push(`  transcript_cues: ${cues.length}`);
  lines.push(`  questions: ${questions.length}`);
  lines.push(`  glossary: ${glossary.length}`);
  lines.push(`  unresolved: ${unresolved.length}`);
  lines.push(`revision: ${revision}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${title}`);
  lines.push("");
  lines.push(`Source ID: \`${source.id}\``);
  lines.push("");
  lines.push("Quotations below are copied from the timed transcript. Machine readings of frames are labeled separately and are not treated as verified source text.");
  lines.push("");

  if (unresolved.length) {
    lines.push("> [!warning] Unresolved before export");
    for (const item of unresolved) {
      lines.push(`> - ${formatTimestamp(item.start)} — ${item.text}`);
    }
    lines.push("");
  }

  for (const section of sections) {
    const cue = cues.find((item) => item.id === section.cueId);
    lines.push(`## ${formatTimestamp(section.start)}`);
    lines.push("");
      lines.push(`Source: [[source-index#${section.cueId}|${formatTimestamp(section.start)}]] · cue \`${section.cueId}\``);
    lines.push("");
    lines.push("> [!quote] Transcript");
    const quote = section.userEdited ? section.quote : cue?.text || section.quote;
    for (const part of quote.split("\n")) lines.push(`> ${part}`);
    lines.push("");
    if (section.userEdited) {
      lines.push("> [!note] Reviewer correction");
      lines.push("> The quotation above was corrected during review. The original timed transcript is preserved in the export.");
      lines.push("");
    }
    const frame = frameById(frames, section.frameId);
    if (frame && frame.kept) {
      lines.push(`![[${frame.imagePath}]]`);
      lines.push("");
      lines.push(`Frame \`${frame.id}\` at ${formatTimestamp(frame.timestamp)}. Selection reason: ${frame.reason}.`);
      lines.push("");
      if (frame.visualText) {
        lines.push("> [!info] Machine reading of the frame");
        for (const part of frame.visualText.split("\n").filter(Boolean)) {
          lines.push(`> ${part}`);
          if (part.includes("=") && /\d/.test(part)) {
            lines.push(">");
            lines.push(`> $$`);
            lines.push(`> ${part}`);
            lines.push(`> $$`);
          }
        }
        lines.push("");
        lines.push("This reading was produced by OCR. Check symbols, units, and axis labels against the image.");
        lines.push("");
      } else {
        lines.push("> [!warning] Missing frame text");
        lines.push("> The frame was kept, but no machine reading is available. Read the image directly.");
        lines.push("");
      }
    } else if (source.hasVideo) {
      lines.push("> [!warning] No frame attached");
      lines.push("> No kept frame covers this transcript span.");
      lines.push("");
    } else {
      lines.push("> [!warning] No screenshot");
      lines.push("> This session has no video, so no screenshot was created from the transcript.");
      lines.push("");
    }

    if (cue && isQuestion(cue.text)) {
      lines.push("### Question");
      lines.push("");
      lines.push(cue.text);
      lines.push("");
      const answerCue = section.answerCueId ? cues.find((item) => item.id === section.answerCueId) : null;
      if (answerCue) {
        lines.push("### Worked solution from the source");
        lines.push("");
        lines.push("> [!quote] Following transcript cue");
        lines.push(`> ${answerCue.text}`);
        lines.push("");
        if (frame?.visualText) {
          lines.push("The cited frame is the visual companion for this step. Its machine reading is above and is not a substitute for the image.");
          lines.push("");
        }
      } else if (frame?.visualText && axisQuestion(cue.text)) {
        lines.push("### Answer evidence");
        lines.push("");
        lines.push(`The transcript does not state the axis label. The cited frame at ${formatTimestamp(frame.timestamp)} is the visual source.`);
        lines.push("");
        const label = frame.visualText
          .split("\n")
          .map((line) => line.trim())
          .find((line) => /distance|time|axis|\(.*\)/i.test(line));
        if (label) {
          lines.push(`Machine reading that mentions the graph labeling: ${label}`);
          lines.push("");
        }
        lines.push("> [!warning] Needs review");
        lines.push("> Confirm the vertical axis on the image before treating this as a verified answer.");
        lines.push("");
      } else {
        lines.push("> [!warning] Unresolved");
        lines.push("> No source sentence answers this question.");
        lines.push("");
      }
    }

    if (section.interpretation) {
      lines.push("> [!note] Interpretation");
      lines.push(`> ${section.interpretation}`);
      lines.push("");
    }
  }

  if (glossary.length) {
    lines.push("## Source glossary");
    lines.push("");
    for (const item of glossary) {
      lines.push(`- **${item.term}**: ${item.definition} — [[source-index#${item.cueId}|${formatTimestamp(item.start)}]]`);
    }
    lines.push("");
  }

  lines.push("## Possible source issues");
  lines.push("");
  lines.push("OCR can misread operators and units. Any disagreement between a quotation and a frame reading is left visible for review.");
  lines.push("");
  return {
    markdown: lines.join("\n"),
    glossary,
    questions,
    unresolved,
    title,
  };
}

export function renderGlossary(glossary, title) {
  const lines = [`# Glossary — ${title}`, ""];
  if (!glossary.length) lines.push("No definition sentences were found in the transcript.", "");
  for (const item of glossary) {
    lines.push(`## ${item.term}`, "", item.definition, "", `Source cue: ${item.cueId} at ${formatTimestamp(item.start)}`, "");
  }
  return lines.join("\n");
}

export function renderQuestions({ title, cues, sections, frames }) {
  const lines = [`# Questions and worked answers — ${title}`, ""];
  const questions = cues.filter((cue) => isQuestion(cue.text));
  if (!questions.length) lines.push("No questions were found in the transcript.", "");
  for (const cue of questions) {
    const section = sections.find((item) => item.cueId === cue.id);
    lines.push(`## ${formatTimestamp(cue.start)}`, "", cue.text, "");
    const answer = section?.answerCueId ? cues.find((item) => item.id === section.answerCueId) : null;
    if (answer) {
      lines.push("Worked answer from the following source cue:", "", `> ${answer.text}`, "");
    } else {
      lines.push("> [!warning] Unresolved", "> The transcript does not contain the answer.", "");
    }
    const frame = section?.frameId ? frames.find((item) => item.id === section.frameId) : null;
    if (frame?.kept) {
      lines.push(`Cited frame: ${frame.imagePath} at ${formatTimestamp(frame.timestamp)}`, "");
      lines.push(`![[${frame.imagePath}]]`, "");
    }
  }
  return lines.join("\n");
}

export function renderSourceIndex({ source, cues, frames }) {
  const lines = [`# Source index — ${source.title || source.id}`, ""];
  lines.push(`Source ID: ${source.id}`, "");
  if (source.mediaFile) {
    lines.push(`Original media: [${source.mediaFile}](${source.mediaFile})`, "");
  } else {
    lines.push("Original media: none in this session.", "");
  }
  lines.push("## Transcript cues", "");
  for (const cue of cues) {
    lines.push(`- <a id="${cue.id}"></a>${cue.id} ${formatTimestamp(cue.start)}–${formatTimestamp(cue.end)}: ${cue.text}`);
  }
  lines.push("", "## Frames", "");
  if (!frames.filter((frame) => frame.kept).length) lines.push("No screenshots.", "");
  for (const frame of frames.filter((item) => item.kept)) {
    const span = spanForRange(cues, frame.segmentStart, frame.segmentEnd)
      .map((cue) => cue.id)
      .join(", ");
    lines.push(`- ${frame.id} at ${formatTimestamp(frame.timestamp)} — ${frame.imagePath} — ${frame.reason} — cues: ${span || "none"}`);
  }
  lines.push("");
  return lines.join("\n");
}
