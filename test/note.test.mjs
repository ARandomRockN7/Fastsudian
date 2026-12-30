import test from "node:test";
import assert from "node:assert/strict";
import { parseYoutubeUrl, timestampLink } from "../lib/youtube.mjs";
import { parseTranscript } from "../lib/transcript.mjs";
import { extractMyNotes } from "../lib/my-notes.mjs";
import { transcriptNote } from "../lib/note.mjs";
import { buildNote } from "../lib/pipeline.mjs";
import { missingTranscriptApiMessage } from "../lib/transcriptapi.mjs";
import { compilePrompt, defaultBrain, parseChatgptResult } from "../lib/brain.mjs";
import { applyProposal, goldExampleCompare, proposeBrainUpdate, templateHeadingCompare } from "../lib/propose.mjs";
import { goldBlocks, swapGoldFromLog } from "../lib/gold.mjs";
import { evaluateNote } from "../lib/eval.mjs";
import { brainsForAb, preferenceEntry } from "../lib/ab.mjs";
import { defaultEvalSet } from "../lib/evalset.mjs";
import { fallbackQuestions, noteHasDefinition } from "../lib/template.mjs";
import { renderCompareHtml } from "../preview.js";
import { editLogMarkdown, formatLogTime, localDateStamp, parseEditLog, parsePreferenceLog, preferenceLogMarkdown, summaryExcerpt } from "../lib/logs.mjs";
import { readFile } from "node:fs/promises";

test("reads a YouTube watch id", () => {
  const parsed = parseYoutubeUrl("https://www.youtube.com/watch?v=iG9CE55wbtY");
  assert.equal(parsed.videoId, "iG9CE55wbtY");
});

test("parses pasted Show transcript lines", () => {
  const parsed = parseTranscript("0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n", "iG9CE55wbtY");
  assert.equal(parsed.format, "pasted");
  assert.equal(parsed.cues.length, 2);
  assert.equal(parsed.cues[0].start, 2);
  assert.match(parsed.cues[0].text, /Good morning/);
});

test("parses VTT and SRT", () => {
  const vtt = parseTranscript("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello there.\n", "abc12345678", "clip.vtt");
  assert.equal(vtt.format, "vtt");
  assert.equal(vtt.cues[0].text, "Hello there.");
  const srt = parseTranscript("1\n00:00:01,000 --> 00:00:03,000\nHello there.\n", "abc12345678", "clip.srt");
  assert.equal(srt.format, "srt");
});

test("timestamp links keep the video id", () => {
  assert.equal(
    timestampLink("iG9CE55wbtY", 499),
    "https://www.youtube.com/watch?v=iG9CE55wbtY&t=499s",
  );
});

test("rebuild keeps My notes", () => {
  const cues = parseTranscript("0:02\nGood morning. How are you?\n", "iG9CE55wbtY").cues;
  const first = transcriptNote({
    meta: {
      title: "Do schools kill creativity?",
      channel: "TED",
      videoId: "iG9CE55wbtY",
      watchUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      duration: "0:04",
      watched: "2026-12-28",
      transcriptSource: "Pasted transcript (pasted)",
      revision: 1,
    },
    cues,
    openaiMissing: true,
  });
  const edited = first.markdown.replace(
    "Write here. A later rebuild of the generated sections should leave this heading and anything under it untouched.",
    "Keep this sentence after rebuild.",
  );
  const second = transcriptNote({
    meta: {
      title: "Do schools kill creativity?",
      channel: "TED",
      videoId: "iG9CE55wbtY",
      watchUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      duration: "0:04",
      watched: "2026-12-28",
      transcriptSource: "Pasted transcript (pasted)",
      revision: 2,
    },
    cues,
    previousMarkdown: edited,
    openaiMissing: true,
  });
  assert.equal(extractMyNotes(second.markdown), "Keep this sentence after rebuild.");
  assert.match(second.markdown, /iG9CE55wbtY&t=/);
  assert.match(second.markdown, /Transcript only/);
  assert.equal(second.markdown.includes("OpenAI key missing"), false);
  assert.equal(second.markdown.includes("OPENAI_API_KEY"), false);
});

test("manual note works without a YouTube link", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "",
    title: "Classroom talk",
    transcript: "0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n",
  });
  assert.equal(note.title, "Classroom talk");
  assert.match(note.markdown, /## My notes/);
  assert.match(note.markdown, /No YouTube link was provided/);
  assert.equal(note.markdown.includes("youtube.com/watch"), false);
  assert.equal(note.videoId, "");
  assert.match(note.markdown, /Transcript source: Pasted transcript\n/);
  assert.equal(note.markdown.includes("Pasted transcript (pasted)"), false);
});

test("a typed title stays when a YouTube link is present", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    title: "My classroom title",
    transcript: "0:08\nXylem is the tissue that carries that water upward.\n",
  });
  assert.equal(note.title, "My classroom title");
  assert.match(note.markdown, /^title: "My classroom title"$/m);
  assert.equal(note.markdown.includes("Do schools kill creativity?"), false);
});

test("an empty title takes the YouTube title", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    title: "",
    transcript: "0:08\nXylem is the tissue that carries that water upward.\n",
  });
  assert.equal(note.title, "Do schools kill creativity? | Sir Ken Robinson | TED");
  assert.match(note.markdown, /^title: "Do schools kill creativity\? \| Sir Ken Robinson \| TED"$/m);
});

test("automated without a key points to Manual", async () => {
  await assert.rejects(
    () =>
      buildNote({
        mode: "automated",
        youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
      }),
    (err) => {
      assert.equal(err.code, "missing_transcript_key");
      assert.match(err.message, /Manual/);
      assert.equal(err.message, missingTranscriptApiMessage());
      return true;
    },
  );
});

test("template heading change shows up in the note", async () => {
  const brain = defaultBrain();
  brain.noteTemplate = brain.noteTemplate.replace("## Summary", "## Overview");
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "",
    title: "Classroom talk",
    transcript: "0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n",
    brain,
  });
  assert.match(note.markdown, /## Overview/);
  assert.equal(note.markdown.includes("## Summary"), false);
  assert.match(note.prompt, /Good morning/);
  assert.match(note.prompt, /# Style rules/);
});

test("pasted ChatGPT JSON renders through the template", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    transcript: "8:19\nevery education system on earth has the same hierarchy of subjects.\n12:48\nthe process of having original ideas that have value.\n",
    chatgptResult: JSON.stringify({
      summary: "Robinson argues that schools rank subjects in a fixed order.",
      key_ideas: [
        {
          claim: "Every education system he has seen puts mathematics and languages at the top.",
          start_seconds: 499,
          quote: "",
        },
      ],
      definitions: [],
      walkthrough: [],
      questions: ["Where does a subject I care about sit in the hierarchy he describes?"],
    }),
  });
  assert.match(note.markdown, /Robinson argues that schools rank subjects/);
  assert.match(note.markdown, /## Key ideas/);
  assert.match(note.markdown, /iG9CE55wbtY&t=499s/);
  assert.equal(note.source, "chatgpt");
});

test("compiled prompt keeps the transcript last", () => {
  const prompt = compilePrompt({
    brain: defaultBrain(),
    title: "Classroom talk",
    videoId: "",
    cues: [{ start: 2, text: "Good morning. How are you?" }],
  });
  assert.ok(prompt.indexOf("# Style rules") < prompt.indexOf("# Transcript"));
  assert.match(prompt, /Good morning/);
  const parsed = parseChatgptResult('{"summary":"Hi","key_ideas":[],"definitions":[],"walkthrough":[],"questions":[]}');
  assert.equal(parsed.kind, "json");
});

test("missing-key note and status stay short", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: "0:08\nXylem is the tissue that carries that water upward.\n",
  });
  assert.equal(note.message, "Transcript only.");
  assert.match(note.markdown, /> \[!note\] Transcript only\n> This note was written from the transcript\. No model was called\./);
  assert.equal(note.markdown.includes("OpenAI key missing"), false);
  assert.equal(note.markdown.includes("Copy the compiled prompt into ChatGPT"), false);
});

test("rejecting a proposal leaves the brain unchanged", () => {
  const brain = defaultBrain();
  const original = "## Summary\n\nOne. Two. Three.\n\n## My notes\n\nMine.\n";
  const edited = "## Summary\n\nOne.\n\n## My notes\n\nChanged mine.\n";
  const proposal = proposeBrainUpdate({ original, edited, brain });
  assert.equal(proposal.kind, "rule");
  assert.match(proposal.rule, /1 sentence/);
  assert.deepEqual(brain, defaultBrain());
});

test("accepting a shorter-summary rule updates the style guide", async () => {
  const brain = defaultBrain();
  const proposal = proposeBrainUpdate({
    original: "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- A\n",
    edited: "## Summary\n\nOne.\n\n## Key ideas\n\n- A\n",
    brain,
  });
  const next = applyProposal(brain, proposal, proposal.rule);
  assert.match(next.styleGuide, /The summary is 1 sentence/);
  assert.equal(next.noteTemplate.trim(), brain.noteTemplate.trim());
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: "0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n0:06\nIt's been great, hasn't it?\n",
    brain: next,
  });
  const summary = note.markdown.split("## Summary")[1].split("## ")[0];
  assert.equal(summary.includes("How are you?"), false);
  assert.equal(summary.trim().split(/(?<=[.!?])\s+/).filter(Boolean).length, 1);
});

test("transcript fallback writes a short opening summary and timestamped study sections", async () => {
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    transcript: [
      "0:02",
      "Good morning. How are you?",
      "0:04",
      "(Audience) Good.",
      "0:18",
      "There have been three themes running through the conference.",
      "0:23",
      "One is the extraordinary evidence of human creativity.",
      "8:19",
      "Every education system on earth has the same hierarchy of subjects.",
      "12:48",
      "Creativity means the process of having original ideas that have value.",
      "18:05",
      "We have to educate our children for a future we cannot see.",
    ].join("\n"),
  });
  const summary = note.markdown.split("## Summary")[1].split("## ")[0];
  assert.equal(summary.includes("Good morning"), false);
  assert.equal(summary.includes("I've been blown away"), false);
  assert.equal(summary.includes("In this video"), false);
  assert.match(summary, /hierarchy of subjects|original ideas that have value|future we cannot see/);
  assert.match(note.markdown, /## Key ideas[\s\S]*iG9CE55wbtY&t=/);
  assert.match(note.markdown, /## Walkthrough[\s\S]*### /);
  assert.match(note.markdown, /## Definitions[\s\S]*Creativity/);
  assert.match(note.markdown, /original ideas that have value/);
  assert.ok(note.markdown.indexOf("## Summary") < note.markdown.indexOf("## Transcript"));
  assert.ok(note.markdown.indexOf("## Key ideas") < note.markdown.indexOf("## Transcript"));
  assert.match(note.markdown, /## Transcript[\s\S]*\[0:02\]/);
  assert.match(note.markdown, /## My notes/);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.equal(/What did the speaker say at/.test(questions), false);
  assert.equal(/main argument/.test(questions), false);
  assert.equal(/walkthrough step/.test(questions), false);
  assert.match(questions, /define Creativity/);
  assert.match(questions, /hierarchy of subjects/);
  const keyIdeas = note.markdown.split("## Key ideas")[1].split("## ")[0];
  for (const line of keyIdeas.split("\n").filter((item) => item.startsWith("- "))) {
    const claim = line.replace(/^- /, "").replace(/\s+\[.*$/, "").replace(/\s+\d+:\d+$/, "");
    assert.ok(claim.split(/\s+/).length <= 20);
  }
});

test("fallback questions can be answered later from the note", () => {
  const questions = fallbackQuestions({
    summary: "Plants move water from roots to leaves.",
    keyIdeas: [{ claim: "Xylem carries water upward." }],
    definitions: [{ term: "Xylem", definition: "the tissue that carries water upward" }],
    walkthrough: [{ heading: "Water evaporates from the leaf" }],
  });
  assert.equal(questions.some((question) => /What did the speaker say at/.test(question)), false);
  assert.equal(questions.some((question) => /main argument|walkthrough step/.test(question)), false);
  assert.match(questions.join(" "), /xylem carry/i);
  assert.ok(questions.length >= 2 && questions.length <= 3);
});

test("fallback does not ask for a definition the note does not contain", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
    ].join("\n"),
  });
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.match(note.markdown, /## Definitions[\s\S]*Xylem/);
  assert.match(note.markdown, /tissue that carries that water upward/);
  assert.match(questions, /xylem carry/i);
  assert.equal(/main argument|walkthrough step/.test(questions), false);
  assert.equal(noteHasDefinition([], "creativity"), false);
});

// Synthetic classroom exercise combining existing fixture excerpts and invented
// teaching examples. Keep this composite separate from real video metadata.
test("synthetic classroom fallback skips opening banter and keeps extractive key ideas", async () => {
  const transcript = [
    "0:02",
    "Good morning. How are you?",
    "0:08",
    "I've been blown away by the whole thing.",
    "0:18",
    "There have been three themes running through the conference.",
    "2:41",
    "All kids have tremendous talents, and we squander them, pretty ruthlessly.",
    "2:49",
    "Creativity now is as important in education as literacy, and we should treat it with the same status.",
    "5:00",
    "The first sketch is a record of the original idea.",
    "8:19",
    "Every education system on earth has the same hierarchy of subjects.",
    "10:00",
    "Classmates must share a draft before the group discussion.",
    "12:48",
    "My definition -- creativity is the process of having original ideas that have value.",
    "15:15",
    "The final project is a collection of our revised drawings.",
    "18:05",
    "We have to educate our children for a future we cannot see.",
  ].join("\n");
  const note = await buildNote({
    mode: "manual",
    title: "Synthetic classroom exercise",
    transcript,
  });
  const summary = note.markdown.split("## Summary")[1].split("## ")[0];
  const keyIdeas = note.markdown.split("## Key ideas")[1].split("## ")[0];
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.equal(summary.includes("I've been blown away"), false);
  assert.equal(summary.includes("Good morning"), false);
  assert.equal(keyIdeas.includes("I've been blown away"), false);
  assert.equal(/blown away/.test(questions), false);
  if (/How does the note define creativity/i.test(questions)) {
    assert.match(note.markdown, /## Definitions[\s\S]*creativity/i);
  }
  const haystack = transcript.toLowerCase();
  const summaryNorm = summary.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ");
  assert.equal(/something strikes you/i.test(keyIdeas), false);
  assert.equal(/these things have in common/i.test(keyIdeas), false);
  assert.equal(/kids will take a chance/i.test(keyIdeas), false);
  const ideaLines = keyIdeas.split("\n").filter((item) => item.startsWith("- "));
  const contentionOpeners = ideaLines.filter((item) => /^- My contention\b/i.test(item));
  assert.ok(contentionOpeners.length < 2, "two key ideas both open with My contention");
  assert.match(keyIdeas, /all kids have tremendous talents, and we squander them, pretty ruthlessly/i);
  assert.match(keyIdeas, /creativity now is as important in education as literacy/i);
  assert.equal(/this gift wisely/i.test(keyIdeas), false);
  assert.equal(/scenarios that we've talked about/i.test(keyIdeas), false);
  assert.ok(ideaLines.length >= 5, "classroom note has fewer than five key ideas");
  assert.match(note.markdown, /^## Links\b/m);
  assert.match(note.markdown, /^## Source\b/m);
  assert.match(note.markdown, /Transcript source: Pasted transcript\n/);
  assert.equal(note.markdown.includes("Pasted transcript (pasted)"), false);
  for (const match of note.markdown.matchAll(/^### (.+?) — /gm)) {
    assert.ok(match[1].split(/\s+/).length <= 5, `walkthrough heading is not short: ${match[1]}`);
  }
  assert.match(walkthroughQuote(note.markdown), /hierarchy of subjects/i);
  assert.equal(/move to America/i.test(walkthroughQuote(note.markdown)), false);
  for (const line of keyIdeas.split("\n").filter((item) => item.startsWith("- "))) {
    const claim = line.replace(/^- /, "").replace(/\s+\[.*$/, "").replace(/\s+\d+:\d+$/, "");
    assert.match(claim, /^[A-Z0-9]/);
    const claimNorm = claim.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    assert.equal(summaryNorm.includes(claimNorm), false, `summary repeated as key idea: ${claim}`);
    for (const word of claimNorm.split(/\s+/).filter(Boolean)) {
      assert.equal(haystack.includes(word), true, `key idea word missing from transcript: ${word}`);
    }
  }
  const walkthrough = note.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(walkthrough, /^### /m);
  function walkthroughQuote(markdown) {
    const section = markdown.split("## Walkthrough")[1].split("\n## ")[0];
    const step = section.split("### ").find((part) => /hierarchy of subjects/i.test(part)) || "";
    const quote = step.match(/^> "(.+)"$/m);
    return quote ? quote[1] : "";
  }
  for (const match of walkthrough.matchAll(/^### (.+?) — (?:\[(\d+:\d+)\]\([^)]+\)|(\d+:\d+))/gm)) {
    const heading = match[1].toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    const stamp = match[2] || match[3];
    const stampIndex = transcript.search(new RegExp(`(?:^|\\n)${stamp.replace(":", "\\:")}\\n`));
    assert.ok(stampIndex >= 0, `missing walkthrough timestamp ${stamp}`);
    const window = transcript.slice(stampIndex, stampIndex + 80).toLowerCase().replace(/[^a-z0-9\s]/g, " ");
    const probe = heading.split(" ").filter(Boolean).slice(0, 4).join(" ");
    assert.equal(window.includes(probe), true, `walkthrough heading "${match[1]}" is not at ${stamp}`);
  }
});

test("classroom note keeps three key ideas and a claim summary", async () => {
  const transcript = [
    "0:02",
    "Today we will look at how plants move water from the roots to the leaves.",
    "0:08",
    "Xylem is the tissue that carries that water upward.",
    "0:14",
    "The pull starts when water evaporates from the leaf surface.",
    "0:20",
    "If the soil is dry, the plant closes its stomata and the pull slows down.",
  ].join("\n");
  const note = await buildNote({ mode: "manual", title: "Classroom talk", transcript });
  const summary = note.markdown.split("## Summary")[1].split("## ")[0].trim();
  const keyIdeas = note.markdown.split("## Key ideas")[1].split("## ")[0];
  const claims = keyIdeas.split("\n").filter((item) => item.startsWith("- ") && !/No key ideas/.test(item));
  assert.ok(claims.length >= 3, "classroom note has fewer than three key ideas");
  assert.equal(
    /^Today we will look at how plants move water from the roots to the leaves\.?$/i.test(summary),
    false,
    "classroom summary is only the agenda line",
  );
  assert.match(summary, /Xylem/);
  assert.match(summary, /evaporat/i);
  assert.match(summary, /dry|stomata/i);
});

test("classroom walkthrough heading uses that step's timestamp", async () => {
  const transcript = [
    "0:02",
    "Today we will look at how plants move water from the roots to the leaves.",
    "0:08",
    "Xylem is the tissue that carries that water upward.",
    "0:14",
    "The pull starts when water evaporates from the leaf surface.",
    "0:20",
    "If the soil is dry, the plant closes its stomata and the pull slows down.",
  ].join("\n");
  const note = await buildNote({ mode: "manual", title: "Classroom talk", transcript });
  const summary = note.markdown.split("## Summary")[1].split("## ")[0];
  const keyIdeas = note.markdown.split("## Key ideas")[1].split("## ")[0];
  const claims = keyIdeas.split("\n").filter((item) => item.startsWith("- ") && !/No key ideas/.test(item));
  assert.ok(claims.length >= 3);
  assert.equal(/Today we will look/i.test(summary.trim()), false);
  assert.match(summary, /Xylem/);
  assert.match(summary, /evaporat/i);
  assert.match(summary, /stomata|dry soil/i);
  assert.match(keyIdeas, /Xylem is the tissue that carries that water upward 0:08/);
  assert.match(keyIdeas, /The pull starts when water evaporates from the leaf surface 0:14/);
  assert.match(keyIdeas, /If the soil is dry, the plant closes its stomata and the pull slows down 0:20/);
  assert.match(note.markdown, /## Definitions[\s\S]*\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.equal(/\*\*Xylem\.\*\*/.test(note.markdown), false);
  for (const line of claims) {
    const claim = line.replace(/^- /, "").replace(/\s+\d+:\d+$/, "");
    assert.match(claim, /^[A-Z0-9]/);
  }
  assert.match(note.markdown, /^## Links\b/m);
  assert.match(note.markdown, /^## Source\b/m);
  assert.match(note.markdown, /### Xylem — 0:08/);
  assert.equal(note.markdown.includes("### Xylem — 0:02"), false);
  assert.equal(note.markdown.includes("### Xylem is the tissue that carries that water upward —"), false);
  const walkthrough = note.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(walkthrough, /Xylem is the tissue that carries that water upward/);
  assert.match(walkthrough, /water evaporates from the leaf surface/);
  assert.match(walkthrough, /soil is dry/);
  assert.match(note.markdown, /Transcript source: Pasted transcript\n/);
  assert.equal(note.markdown.includes("Pasted transcript (pasted)"), false);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.match(questions, /xylem carry/i);
  assert.match(questions, /soil is dry/i);
  assert.equal(/main argument|walkthrough step/.test(questions), false);
  const questionLines = questions.split("\n").filter((item) => item.startsWith("- "));
  assert.ok(questionLines.length >= 2 && questionLines.length <= 3);
  const links = note.markdown.split("## Links")[1].split("## ")[0];
  const myNotes = note.markdown.split("## My notes")[1].split("## ")[0];
  assert.match(links, /\[\[Xylem\]\]/);
  assert.equal(links.includes("Suggested links stay empty until you add them."), false);
  assert.equal(myNotes.includes("[[Xylem]]"), false);
  assert.equal(/\[\[(?:Photosynthesis|Chlorophyll|Osmosis)\]\]/.test(links), false);
});

test("suggested links stay on terms the note already names", async () => {
  const classroom = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  assert.match(classroom.markdown, /## Links[\s\S]*\[\[Xylem\]\]/);

  const transcript = [
    "2:41",
    "All kids have tremendous talents, and we squander them, pretty ruthlessly.",
    "8:19",
    "Every education system on earth has the same hierarchy of subjects.",
    "12:48",
    "My definition -- creativity is the process of having original ideas that have value.",
  ].join("\n");
  const ted = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    transcript,
  });
  const tedLinks = ted.markdown.split("## Links")[1].split("## ")[0];
  const tedNotes = ted.markdown.split("## My notes")[1].split("## ")[0];
  assert.match(ted.markdown, /creativity/i);
  assert.match(tedLinks, /\[\[Creativity\]\]/);
  assert.match(tedLinks, /\[\[Hierarchy of subjects\]\]/);
  assert.equal(tedNotes.includes("[[Creativity]]"), false);
  assert.equal(/\[\[(?:Photosynthesis|Montessori|Finland)\]\]/.test(tedLinks), false);
  const headings = [...ted.markdown.matchAll(/^### (.+?) — /gm)].map((match) => match[1]);
  for (const heading of headings) {
    if (new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(transcript)) {
      assert.match(tedLinks, new RegExp(`\\[\\[${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\]`));
    }
  }

  const empty = await buildNote({
    mode: "manual",
    title: "Banter",
    transcript: "0:02\nGood morning. How are you?\n0:04\n(Audience) Good.\n",
  });
  const emptyLinks = empty.markdown.split("## Links")[1].split("## ")[0];
  assert.match(emptyLinks, /Suggested links stay empty until you add them/);
  assert.equal(/\[\[[^\]]+\]\]/.test(emptyLinks), false);
});

test("TED revisit questions stay tied to claims already in the note", async () => {
  const transcript = [
    "2:41",
    "All kids have tremendous talents, and we squander them, pretty ruthlessly.",
    "2:49",
    "Creativity now is as important in education as literacy, and we should treat it with the same status.",
    "8:19",
    "Every education system on earth has the same hierarchy of subjects.",
    "12:48",
    "My definition -- creativity is the process of having original ideas that have value.",
  ].join("\n");
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    transcript,
  });
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  const keyIdeas = note.markdown.split("## Key ideas")[1].split("## ")[0];
  assert.match(questions, /define creativity/i);
  assert.match(questions, /hierarchy of subjects/i);
  assert.equal(/main argument|walkthrough step/.test(questions), false);
  assert.equal(/human beings disappeared/i.test(questions), false);
  assert.match(keyIdeas, /all kids have tremendous talents, and we squander them, pretty ruthlessly/i);
  assert.match(keyIdeas, /creativity now is as important in education as literacy/i);
  assert.match(keyIdeas, /2:41/);
  assert.match(keyIdeas, /2:49/);
  const questionLines = questions.split("\n").filter((item) => item.startsWith("- "));
  assert.ok(questionLines.length >= 2 && questionLines.length <= 3);
});

test("compare preview shows summary and key ideas without the missing-key warning", () => {
  const html = renderCompareHtml(`# Title

> [!warning] OpenAI key missing
> OPENAI_API_KEY is not set on the server.

## Summary

Schools rank subjects.

## Key ideas

- Every education system has the same hierarchy.

## Transcript

- [0:02] Hello.
`);
  assert.match(html, /Summary/);
  assert.match(html, /Key ideas/);
  assert.equal(html.includes("OpenAI key missing"), false);
  assert.equal(html.includes("Transcript"), false);
});

test("A/B drafts differ by summary length", async () => {
  const variants = brainsForAb(defaultBrain());
  const transcript = [
    "0:02",
    "Today we will look at how plants move water from the roots to the leaves.",
    "0:08",
    "Xylem is the tissue that carries that water upward.",
    "0:14",
    "The pull starts when water evaporates from the leaf surface.",
    "0:20",
    "If the soil is dry, the plant closes its stomata and the pull slows down.",
  ].join("\n");
  const shortNote = await buildNote({ mode: "manual", title: "Classroom talk", transcript, brain: variants.a.brain });
  const longNote = await buildNote({ mode: "manual", title: "Classroom talk", transcript, brain: variants.b.brain });
  const shortSummary = shortNote.markdown.split("## Summary")[1].split("## ")[0].trim();
  const longSummary = longNote.markdown.split("## Summary")[1].split("## ")[0].trim();
  assert.equal(shortSummary.split(/(?<=[.!?])\s+/).filter(Boolean).length, 1);
  assert.ok(longSummary.split(/(?<=[.!?])\s+/).filter(Boolean).length > 1);
  const pref = preferenceEntry({
    winner: "A",
    loser: "B",
    winnerMarkdown: shortNote.markdown,
    loserMarkdown: longNote.markdown,
  });
  assert.equal(pref.loser, "B");
  assert.match(pref.loserMarkdown, /## Summary/);
  const gold = applyProposal(defaultBrain(), {
    kind: "example",
    label: "A/B winner kept as gold.",
    note: "## Summary\n\nHi.\n\n## Transcript\n\n- [0:02] long line\n\n## My notes\n\nMine.\n",
  });
  assert.match(gold.goldExamples, /A\/B winner kept as gold/);
  assert.match(gold.goldExamples, /omitted from this gold example/);
  assert.equal(gold.goldExamples.includes("long line"), false);
});

test("held-out eval set stays off the gold examples and passes the checklist", async () => {
  const gold = defaultBrain().goldExamples;
  for (const item of defaultEvalSet()) {
    assert.equal(gold.includes(item.transcript.split("\n")[1]), false);
    const note = await buildNote({
      mode: "manual",
      title: item.title,
      transcript: item.transcript,
    });
    const result = evaluateNote({
      markdown: note.markdown,
      template: defaultBrain().noteTemplate,
      transcript: item.transcript,
      styleGuide: defaultBrain().styleGuide,
    });
    assert.equal(result.ok, true);
    assert.equal(result.checks.find((check) => check.id === "summary-length").ok, true);
  }
});

test("renamed heading proposes a template change", () => {
  const proposal = proposeBrainUpdate({
    original: "## Summary\n\nText.\n\n## Key ideas\n\n- A\n",
    edited: "## Overview\n\nText.\n\n## Key ideas\n\n- A\n",
    brain: defaultBrain(),
  });
  assert.equal(proposal.kind, "template");
  assert.equal(proposal.from, "Summary");
  assert.equal(proposal.to, "Overview");
  assert.deepEqual(templateHeadingCompare(proposal), { current: "Summary", proposed: "Overview" });
  const next = applyProposal(defaultBrain(), proposal);
  assert.match(next.noteTemplate, /## Overview/);
  assert.equal(next.noteTemplate.includes("## Summary"), false);
  const editedHeading = applyProposal(defaultBrain(), proposal, "Overview");
  assert.match(editedHeading.noteTemplate, /## Overview/);
});

test("checklist eval passes a fallback note and fails a broken one", async () => {
  const transcript = "0:02\nGood morning. How are you?\n0:18\nThere have been three themes running through the conference.\n";
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript,
  });
  const passed = evaluateNote({
    markdown: note.markdown,
    template: defaultBrain().noteTemplate,
    transcript,
    styleGuide: "The summary is 1 sentence.",
  });
  assert.equal(passed.ok, true);
  const broken = evaluateNote({
    markdown: note.markdown.replace("## My notes", "## Notes").replace(/\[0:02\][^\n]*/g, "no timestamp"),
    template: defaultBrain().noteTemplate,
    transcript,
    styleGuide: "The summary is 1 sentence.",
  });
  assert.equal(broken.ok, false);
  assert.equal(broken.checks.find((check) => check.id === "my-notes").ok, false);
});

test("checklist fails a quote that is not in the transcript", () => {
  const result = evaluateNote({
    markdown:
      "<!-- fastsudian:generated:start -->\n## Summary\n\nText.\n\n> \"this quote is invented\"\n\n## Transcript\n\n- [0:02] Hello.\n<!-- fastsudian:generated:end -->\n\n## My notes\n\nMine.\n",
    template: "## Summary\n\n{{summary}}\n\n## Transcript\n\n{{transcript}}\n\n## My notes\n\n{{my_notes}}\n",
    transcript: "0:02\nHello.\n",
  });
  assert.equal(result.checks.find((check) => check.id === "quotes").ok, false);
});

test("checklist reports whether the summary length matches the current style rule", async () => {
  const transcript = [
    "0:02",
    "Today we will look at how plants move water from the roots to the leaves.",
    "0:08",
    "Xylem is the tissue that carries that water upward.",
    "0:14",
    "The pull starts when water evaporates from the leaf surface.",
    "0:20",
    "If the soil is dry, the plant closes its stomata and the pull slows down.",
  ].join("\n");
  const brain = defaultBrain();
  const note = await buildNote({ mode: "manual", title: "Classroom talk", transcript, brain });
  const starter = evaluateNote({
    markdown: note.markdown,
    template: brain.noteTemplate,
    transcript,
    styleGuide: brain.styleGuide,
  });
  const starterCheck = starter.checks.find((check) => check.id === "summary-length");
  assert.equal(starterCheck.ok, true);
  assert.match(starterCheck.detail, /2 to 4 sentences/);

  const shortened = note.markdown.replace(
    /## Summary\n\n[\s\S]*?\n\n## /,
    "## Summary\n\nXylem is the tissue that carries that water upward.\n\n## ",
  );
  const failed = evaluateNote({
    markdown: shortened,
    template: brain.noteTemplate,
    transcript,
    styleGuide: brain.styleGuide,
  });
  const failedCheck = failed.checks.find((check) => check.id === "summary-length");
  assert.equal(failedCheck.ok, false);
  assert.match(failedCheck.detail, /summary length does not match the rule/i);

  const proposal = proposeBrainUpdate({
    original: note.markdown,
    edited: shortened,
    brain,
  });
  assert.equal(proposal.kind, "rule");
  const accepted = applyProposal(brain, proposal, proposal.rule);
  const regenerated = await buildNote({ mode: "manual", title: "Classroom talk", transcript, brain: accepted });
  const afterAccept = evaluateNote({
    markdown: regenerated.markdown,
    template: accepted.noteTemplate,
    transcript,
    styleGuide: accepted.styleGuide,
  });
  const afterCheck = afterAccept.checks.find((check) => check.id === "summary-length");
  assert.equal(afterCheck.ok, true);
  assert.match(afterCheck.detail, /1 sentence/);
});

test("page keeps transcript, brain, and preview distinct and orders the main actions", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const transcriptAt = html.indexOf('id="transcript-wrap"');
  const brainAt = html.indexOf('id="brain-wrap"');
  const previewAt = html.indexOf('id="preview-wrap"');
  assert.ok(transcriptAt > 0 && brainAt > 0 && previewAt > 0);
  assert.match(html, /<h2>Transcript<\/h2>/);
  assert.match(html, /<h2>Style brain<\/h2>/);
  assert.match(html, /<h2>Note preview<\/h2>/);
  assert.match(html, /name="mode" value="manual" checked/);
  assert.match(html, /name="mode" value="automated"/);
  const actions = ["Write note", "Copy ChatGPT prompt", "Paste result", "Save edits", "Download .md"];
  let cursor = html.indexOf('id="build-btn"');
  assert.ok(cursor > 0);
  assert.ok(html.indexOf('class="action-steps"') > cursor);
  cursor = html.indexOf('class="action-steps"');
  for (const label of actions) {
    const at = html.indexOf(`>${label}<`, cursor);
    assert.ok(at > cursor, `missing action ${label}`);
    cursor = at;
  }
  assert.match(html, /<h2>Next step<\/h2>/);
  assert.match(html, /<details id="more-actions-wrap">/);
  assert.match(html, /<summary>Paste result<\/summary>/);
  assert.match(app, /Paste a transcript in the Transcript box, or upload a VTT or SRT file\./);
  assert.match(app, /Automated needs TRANSCRIPTAPI_API_KEY, and no key is configured/);
  assert.match(html, />Save brain</);
  assert.match(html, />Download brain</);
  assert.match(html, /Restore brain from files/);
  assert.match(html, />Reset to starter brain</);
  assert.match(html, /id="restore-brain-files"/);
  assert.match(app, /Replace the brain in this browser with the selected files\?/);
  assert.match(app, /The current logs will stay unchanged/);
  assert.match(app, /parseEditLog/);
  assert.match(app, /parsePreferenceLog/);
  assert.match(app, /Reset to the starter brain\? This replaces the brain in this browser\./);
  assert.match(html, /id="design-skill"/);
  assert.match(html, /Design skill/);
  const skills = JSON.parse(await readFile(new URL("../design-skills.json", import.meta.url), "utf8"));
  assert.equal(Object.keys(skills).length, 67);
  assert.equal(skills.editorial.fonts.display, "Gelasio");
  assert.equal(skills.glassmorphism.treatment, "glass");
  assert.equal(skills.brutalism.treatment, "brutal");
  assert.equal(skills.minimal.colors.surface, "#F4F4F1");
  assert.match(html, /placeholder="Optional YouTube link"/);
  assert.match(html, /placeholder="Optional title"/);
  assert.match(html, /Optional note title\. A title you type is kept with or without a YouTube link\./);
  assert.equal(html.includes("Note title, if there is no YouTube link"), false);
  assert.equal(html.includes("Optional title for a transcript from another video"), false);
  assert.equal(html.includes("https://www.youtube.com/watch?v=…"), false);
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  const preview = await readFile(new URL("../preview.js", import.meta.url), "utf8");
  assert.match(css, /\.action-panel \{ order: 2; \}/);
  assert.match(css, /\.preview-section \{ order: 3; \}/);
  assert.match(css, /\.paste-section \{ order: 5; \}/);
  assert.match(css, /\.properties-fold > summary \{ display: list-item; \}/);
  assert.match(html, /id="chatgpt-key-help"/);
  assert.match(html, /id="proposal-current-label">Current rule</);
  assert.match(html, /id="proposal-proposed-label">Proposed rule</);
  assert.match(html, /id="proposal-current"/);
  assert.match(app, /Current gold example/);
  assert.match(app, /Proposed gold example/);
  assert.match(app, /editReasonInput.value = ""/);
  assert.match(css, /\.proposal-compare/);
  assert.match(html, /id="edit-reason"/);
  assert.match(html, /Reason for this edit, optional/);
  assert.match(html, /<h2>Edit log<\/h2>/);
  assert.match(html, /<h2>Preference log<\/h2>/);
  assert.match(html, /<h3>Gold log<\/h3>/);
  assert.match(html, /id="gold-log"/);
  assert.match(app, /Swap into prompt/);
  assert.match(app, /fastsudian-gold-log\.md/);
  assert.match(html, /id="edit-log"/);
  assert.match(html, /id="preference-log"/);
  assert.match(app, /fastsudian-edit-log\.md/);
  assert.match(app, /fastsudian-preference-log\.md/);
  assert.match(css, /#proposal-current,\n#proposal-edit/);
  assert.equal(preview.includes("warning-short"), false);
  assert.match(preview, /properties-fold/);
  assert.match(app, /fold\.open = !narrowPreview\(\)/);
  assert.match(app, /revealNarrowSummary/);
  assert.match(app, /localDateStamp/);
  assert.match(app, /goldExampleCompare/);
  assert.match(app, /styleGuide: styleGuideInput.value/);
});

test("brain logs keep a short before and after and the winning draft", () => {
  const before = summaryExcerpt("## Summary\n\nXylem carries water. Leaves lose water. Dry soil slows the pull.\n\n## Key ideas\n\n- A\n");
  const after = summaryExcerpt("## Summary\n\nXylem carries water.\n\n## Key ideas\n\n- A\n");
  assert.match(before, /Xylem carries water/);
  assert.equal(after, "Xylem carries water.");
  const edits = editLogMarkdown([
    { title: "Classroom talk", savedAt: "2026-12-29T02:00:00.000Z", before, after },
  ]);
  assert.match(edits, /Classroom talk/);
  assert.match(edits, /Before: /);
  assert.match(edits, /After: Xylem carries water\./);
  const prefs = preferenceLogMarkdown([
    { title: "Classroom talk", savedAt: "2026-12-29T02:01:00.000Z", winner: "A" },
  ]);
  assert.match(prefs, /Winner: Draft A/);
  const restoredEdits = parseEditLog(edits);
  assert.equal(restoredEdits[0].title, "Classroom talk");
  assert.equal(restoredEdits[0].after, "Xylem carries water.");
  assert.equal(restoredEdits[0].reason, "");
  assert.equal(edits.includes("Reason:"), false);
  const restoredPrefs = parsePreferenceLog(prefs);
  assert.equal(restoredPrefs[0].winner, "A");
  assert.deepEqual(parseEditLog("# Edit log\n\nNo note edits yet.\n"), []);
  assert.deepEqual(parsePreferenceLog("# Preference log\n\nNo A/B picks yet.\n"), []);
  assert.equal(parseEditLog("not a log"), null);
  assert.equal(parsePreferenceLog("not a log"), null);
  const pacific = formatLogTime("2026-12-29T02:15:00.000Z", "America/Los_Angeles");
  assert.match(pacific, /Dec 28, 2026/);
  assert.match(pacific, /6:15/);
  assert.match(pacific, /PM/);
  assert.match(pacific, /P[DS]T|PT/);
  assert.equal(pacific.includes("2:15"), false);
});

test("an optional edit reason is logged, restored, and read by the next proposal", () => {
  const withReason = editLogMarkdown([
    {
      title: "Classroom talk",
      savedAt: "2026-12-29T02:10:00.000Z",
      before: "Xylem carries water. Leaves lose water. Dry soil slows the pull.",
      after: "Xylem carries water.",
      reason: "Summary was too long.",
    },
    {
      title: "Classroom talk",
      savedAt: "2026-12-29T02:12:00.000Z",
      before: "Xylem carries water.",
      after: "Xylem carries water upward.",
    },
  ]);
  assert.match(withReason, /Reason: Summary was too long\./);
  assert.equal(withReason.split("Reason:").length, 2);
  const restored = parseEditLog(withReason);
  assert.equal(restored[0].reason, "Summary was too long.");
  assert.equal(restored[1].reason, "");
  const proposal = proposeBrainUpdate({
    original: "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- A\n",
    edited: "## Summary\n\nOne.\n\n## Key ideas\n\n- A\n",
    brain: defaultBrain(),
    editLog: restored,
    reason: "Summary was too long.",
  });
  assert.match(proposal.message, /You noted: “Summary was too long\.”/);
  assert.equal(proposal.message.includes("long.”."), false);
  const brain = defaultBrain();
  const beforeGuide = brain.styleGuide;
  proposeBrainUpdate({
    original: "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- A\n",
    edited: "## Summary\n\nOne.\n\n## Key ideas\n\n- A\n",
    brain,
    reason: "Summary was too long.",
  });
  assert.equal(brain.styleGuide, beforeGuide);
  const silent = proposeBrainUpdate({
    original: "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- A\n",
    edited: "## Summary\n\nOne.\n\n## Key ideas\n\n- A\n",
    brain: defaultBrain(),
    editLog: [restored[1]],
  });
  assert.equal(silent.message.includes("You noted:"), false);
});

test("a gold-example proposal compares gold state in plain language", () => {
  const note = `---
title: "Classroom talk"
watched: 2026-12-28
---

# Classroom talk

## Summary

Xylem carries water upward. Water evaporates from the leaf. Dry soil slows the pull.

## Key ideas

- Xylem is the tissue that carries that water upward 0:08
- The pull starts when water evaporates from the leaf surface 0:14

## My notes

Mine.
`;
  const proposal = proposeBrainUpdate({
    original: note.replace("Xylem carries water upward.", "Xylem carries water upward from the roots."),
    edited: note,
    brain: defaultBrain(),
    reason: "Summary was too long.",
  });
  assert.equal(proposal.kind, "example");
  assert.match(proposal.message, /You noted: “Summary was too long\.”/);
  const compare = goldExampleCompare(defaultBrain().goldExamples, proposal.note);
  assert.match(compare.current, /gold example/);
  assert.match(compare.current, /Do schools kill creativity/);
  assert.match(compare.proposed, /Add this edited note as a gold example/);
  assert.match(compare.proposed, /Summary: Xylem carries water upward/);
  assert.equal(compare.proposed.includes("title:"), false);
  assert.equal(compare.proposed.includes("watched:"), false);
  assert.equal(compare.proposed.includes("---"), false);
  const next = applyProposal(defaultBrain(), proposal, proposal.note);
  assert.match(next.goldExamples, /Xylem carries water upward/);
  assert.equal(defaultBrain().goldExamples.includes("Xylem carries water upward"), false);
});

test("watched date uses the browser local day, not the UTC day", async () => {
  const evening = "2026-12-29T02:43:00.000Z";
  assert.equal(localDateStamp(evening, "America/Los_Angeles"), "2026-12-28");
  assert.equal(localDateStamp(evening, "UTC"), "2026-12-29");
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: "0:08\nXylem is the tissue that carries that water upward.\n",
    watched: localDateStamp(evening, "America/Los_Angeles"),
  });
  assert.match(note.markdown, /^watched: 2026-12-28$/m);
  assert.equal(note.markdown.includes("watched: 2026-12-29"), false);
});

test("TED definition uses the transcript line that states it", async () => {
  const transcript = [
    "13:09",
    "In fact, creativity --",
    "13:11",
    "which I define as the process of having original ideas that have value --",
  ].join("\n");
  const note = await buildNote({
    mode: "manual",
    youtubeUrl: "https://www.youtube.com/watch?v=iG9CE55wbtY",
    transcript,
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*creativity:\*\* the process of having original ideas that have value/);
  assert.match(definitions, /13:11/);
  assert.equal(/13:09/.test(definitions), false);
  const classroom = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  assert.match(classroom.markdown, /\*\*Xylem:\*\* the tissue that carries that water upward 0:08/);
});

test("a colon definition keeps the speaker wording", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem: the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(definitions, /0:08/);
  assert.equal(/No definition was stated/.test(definitions), false);
  assert.equal(note.markdown.includes("**Xylem.**"), false);
});

test("a colon definition walkthrough starts with the xylem claim", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem: the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(note.markdown, /### Xylem — 0:08/);
  const walkthrough = note.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(walkthrough, /Xylem: the tissue that carries that water upward/);
  assert.match(walkthrough, /water evaporates from the leaf surface/);
  assert.match(walkthrough, /soil is dry/);
  assert.equal(walkthrough.includes("### If the soil — 0:20"), false);
  const usual = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  assert.match(usual.markdown, /### Xylem — 0:08/);
  const usualWalkthrough = usual.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(usualWalkthrough, /Xylem is the tissue that carries that water upward/);
  assert.match(usualWalkthrough, /water evaporates from the leaf surface/);
  assert.match(usualWalkthrough, /soil is dry/);
});

test("a colon definition note asks about the claims", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem: the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(note.markdown, /### Xylem — 0:08/);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.equal(/How does the note define/i.test(questions), false);
  assert.match(questions, /xylem carry/i);
  assert.match(questions, /soil is dry/i);
  assert.match(questions, /pull start/i);
  const usual = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const usualQuestions = usual.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.match(usualQuestions, /xylem carry/i);
  assert.equal(/How does the note define/i.test(usualQuestions), false);
  assert.match(usual.markdown, /### Xylem — 0:08/);
});

test("a means definition keeps the classroom walkthrough, questions, and links", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem means the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(definitions, /0:08/);
  assert.match(note.markdown, /### Xylem — 0:08/);
  assert.equal(note.markdown.includes("### Water upward — 0:08"), false);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.equal(/How does the note define/i.test(questions), false);
  assert.match(questions, /What does xylem carry\?/);
  assert.match(questions, /What happens if the soil is dry\?/);
  assert.match(questions, /When does the pull start\?/);
  const links = note.markdown.split("## Links")[1].split("## ")[0];
  assert.match(links, /\[\[Xylem\]\]/);
  assert.equal(links.includes("[[Water upward]]"), false);
});

test("a refers-to definition keeps the classroom walkthrough, questions, and links", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem refers to the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(definitions, /0:08/);
  assert.match(note.markdown, /### Xylem — 0:08/);
  assert.equal(note.markdown.includes("### Water upward — 0:08"), false);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.equal(/How does the note define/i.test(questions), false);
  assert.match(questions, /What does xylem carry\?/);
  assert.match(questions, /What happens if the soil is dry\?/);
  assert.match(questions, /When does the pull start\?/);
  const links = note.markdown.split("## Links")[1].split("## ")[0];
  assert.match(links, /\[\[Xylem\]\]/);
  assert.equal(links.includes("[[Water upward]]"), false);
  const definedAs = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is defined as the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  assert.match(definedAs.markdown, /### Xylem — 0:08/);
  assert.match(definedAs.markdown.split("## Questions to revisit")[1].split("## ")[0], /What does xylem carry\?/);
});

test("a spaced em dash definition keeps the classroom note", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem — the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(definitions, /0:08/);
  assert.equal(/No definition was stated/.test(definitions), false);
  assert.match(note.markdown, /### Xylem — 0:08/);
  assert.equal(note.markdown.includes("### If the soil — 0:20"), false);
  const walkthrough = note.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(walkthrough, /Xylem — the tissue that carries that water upward/);
  assert.match(walkthrough, /water evaporates from the leaf surface/);
  assert.match(walkthrough, /soil is dry/);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.match(questions, /What does xylem carry\?/);
  assert.match(questions, /What happens if the soil is dry\?/);
  assert.match(questions, /When does the pull start\?/);
  const links = note.markdown.split("## Links")[1].split("## ")[0];
  assert.match(links, /\[\[Xylem\]\]/);
  assert.equal(links.includes("[[If the soil]]"), false);
});

test("a spaced hyphen definition keeps the classroom note", async () => {
  const note = await buildNote({
    mode: "manual",
    title: "Classroom talk",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem - the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  });
  const definitions = note.markdown.split("## Definitions")[1].split("## ")[0];
  assert.match(definitions, /\*\*Xylem:\*\* the tissue that carries that water upward/);
  assert.match(definitions, /0:08/);
  assert.equal(/No definition was stated/.test(definitions), false);
  assert.match(note.markdown, /### Xylem — 0:08/);
  assert.equal(note.markdown.includes("### If the soil — 0:20"), false);
  const walkthrough = note.markdown.split("## Walkthrough")[1].split("\n## ")[0];
  assert.match(walkthrough, /Xylem - the tissue that carries that water upward/);
  assert.match(walkthrough, /water evaporates from the leaf surface/);
  assert.match(walkthrough, /soil is dry/);
  const questions = note.markdown.split("## Questions to revisit")[1].split("## ")[0];
  assert.match(questions, /What does xylem carry\?/);
  assert.match(questions, /What happens if the soil is dry\?/);
  assert.match(questions, /When does the pull start\?/);
  const links = note.markdown.split("## Links")[1].split("## ")[0];
  assert.match(links, /\[\[Xylem\]\]/);
  assert.equal(links.includes("[[If the soil]]"), false);
});

test("a second matching shorter-summary complaint proposes the rule", () => {
  const brain = defaultBrain();
  const original = "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- A\n";
  const edited = "## Summary\n\nOne.\n\n## Key ideas\n\n- A\n";
  const first = proposeBrainUpdate({ original, edited, brain, editLog: [] });
  assert.equal(first.kind, "rule");
  assert.match(first.rule, /1 sentence/);
  assert.equal(first.message.includes("again"), false);
  const second = proposeBrainUpdate({
    original,
    edited,
    brain,
    editLog: [
      {
        title: "Classroom talk",
        before: "One. Two. Three.",
        after: "One.",
      },
      {
        title: "Classroom talk",
        before: "One. Two. Three.",
        after: "One.",
        kind: "short-summary",
      },
    ],
  });
  assert.equal(second.kind, "rule");
  assert.match(second.rule, /1 sentence/);
  assert.match(second.message, /shortened the summary again/);
  assert.equal(second.note, "");
  const wording = proposeBrainUpdate({
    original: "## Summary\n\nOne. Two. Three.\n\n## Key ideas\n\n- Keep this line.\n",
    edited: "## Summary\n\nOne changed. Two. Three.\n\n## Key ideas\n\n- Keep this line.\n",
    brain,
  });
  assert.equal(wording.kind, "example");
  assert.deepEqual(brain, defaultBrain());
});

test("a sixth gold example stays in the gold log and can swap back into the prompt", () => {
  let brain = defaultBrain();
  const starter = brain.goldExamples;
  for (let i = 1; i <= 5; i += 1) {
    brain = applyProposal(
      brain,
      { kind: "example", label: `classroom gold ${i}.`, note: `## Summary\n\nKeep gold wording ${i}.\n\n## Key ideas\n\n- Xylem carries water 0:08\n` },
      `## Summary\n\nKeep gold wording ${i}.\n\n## Key ideas\n\n- Xylem carries water 0:08\n`,
    );
  }
  assert.equal(goldBlocks(brain.goldExamples).length, 5);
  assert.equal(brain.goldExamples.includes("Do schools kill creativity"), false);
  assert.match(brain.goldLog, /Do schools kill creativity/);
  assert.match(brain.goldExamples, /Keep gold wording 5/);
  const swapped = swapGoldFromLog(brain, 0);
  assert.match(swapped.goldExamples, /Do schools kill creativity/);
  assert.equal(goldBlocks(swapped.goldExamples).length, 5);
  assert.match(swapped.goldLog, /Keep gold wording 1/);
  assert.equal(swapped.goldExamples.includes("Keep gold wording 1"), false);
  const prompt = compilePrompt({
    brain: { ...brain, goldExamples: swapped.goldExamples, goldLog: swapped.goldLog },
    title: "Classroom talk",
    videoId: "",
    cues: [{ start: 8, text: "Xylem is the tissue that carries that water upward." }],
  });
  assert.match(prompt, /Do schools kill creativity/);
  assert.equal(prompt.includes("Keep gold wording 1"), false);
  assert.equal(starter.includes("Keep gold wording 1"), false);
});

test("source does not fetch YouTube captions or ship Brain Brawl", async () => {
  const files = [
    "lib/youtube.mjs",
    "lib/pipeline.mjs",
    "lib/transcriptapi.mjs",
    "lib/brain.mjs",
    "api/note.js",
    "api/oembed.js",
    "index.html",
    "app.js",
  ];
  const blob = (await Promise.all(files.map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")))).join("\n");
  assert.equal(blob.includes("youtube-transcript-api"), false);
  assert.equal(blob.includes("yt-dlp"), false);
  assert.equal(blob.includes("timedtext"), false);
  assert.equal(blob.includes("youtubetotranscript.com/transcript"), false);
  assert.equal(/brain brawl/i.test(blob), false);
  assert.equal(blob.includes("OPENAI_API_KEY="), false);
  assert.equal(blob.includes("TRANSCRIPTAPI_API_KEY="), false);
});
