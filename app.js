import { renderCompareHtml, renderNoteHtml } from "./preview.js";
import { goldExampleCompare, proposeBrainUpdate, sectionBody, sentenceCount, templateHeadingCompare } from "./lib/propose.mjs";
import { evaluateNote } from "./lib/eval.mjs";
import { brainsForAb, preferenceEntry } from "./lib/ab.mjs";
import { defaultEvalSet, normalizeEvalItem } from "./lib/evalset.mjs";
import { applyProposal } from "./lib/propose.mjs";
import { capActiveGold, goldBlocks, goldExampleLabel, goldExampleSummary, swapGoldFromLog } from "./lib/gold.mjs";
import { editLogMarkdown, editLogRows, formatLogTime, localDateStamp, oneLineReason, parseEditLog, parsePreferenceLog, preferenceLogMarkdown, summaryExcerpt } from "./lib/logs.mjs";
import { startDesignSkills } from "./design-theme.js";
import { inspectNoteBoundaries, locateSections, replaceSection } from "./lib/sections.mjs";
import { myNotesState } from "./lib/my-notes.mjs";

const form = document.querySelector("#note-form");
const urlInput = document.querySelector("#youtube-url");
const titleInput = document.querySelector("#note-title");
const transcriptInput = document.querySelector("#transcript");
const fileInput = document.querySelector("#transcript-file");
const previousInput = document.querySelector("#previous-file");
const oembedStatus = document.querySelector("#oembed-status");
const formStatus = document.querySelector("#form-status");
const previewWrap = document.querySelector("#preview-wrap");
const previewEmpty = document.querySelector("#preview-empty");
const renderedPreview = document.querySelector("#rendered-preview");
const pasteResultBtn = document.querySelector("#paste-result-btn");
const sourcePreview = document.querySelector("#source-preview");
const downloadBtn = document.querySelector("#download-btn");
const downloadNoteBtn = document.querySelector("#download-note-btn");
const moreActionsWrap = document.querySelector("#more-actions-wrap");
const pasteWrap = document.querySelector("#chatgpt-wrap");
const buildBtn = document.querySelector("#build-btn");
const compileBtn = document.querySelector("#compile-btn");
const copyPromptBtn = document.querySelector("#copy-prompt-btn");
const promptWrap = document.querySelector("#prompt-wrap");
const compiledPrompt = document.querySelector("#compiled-prompt");
const chatgptResult = document.querySelector("#chatgpt-result");
const sampleResultBtn = document.querySelector("#sample-result-btn");
const renderResultBtn = document.querySelector("#render-result-btn");
const styleGuideInput = document.querySelector("#style-guide");
const noteTemplateInput = document.querySelector("#note-template");
const goldExamplesInput = document.querySelector("#gold-examples");
const goldLogList = document.querySelector("#gold-log");
const saveBrainBtn = document.querySelector("#save-brain-btn");
const downloadBrainBtn = document.querySelector("#download-brain-btn");
const resetBrainBtn = document.querySelector("#reset-brain-btn");
const restoreBrainFiles = document.querySelector("#restore-brain-files");
const brainConfirm = document.querySelector("#brain-confirm");
const brainConfirmText = document.querySelector("#brain-confirm-text");
const brainConfirmBtn = document.querySelector("#brain-confirm-btn");
const brainCancelBtn = document.querySelector("#brain-cancel-btn");
const viewRenderedBtn = document.querySelector("#view-rendered-btn");
const viewSourceBtn = document.querySelector("#view-source-btn");
const saveEditsBtn = document.querySelector("#save-edits-btn");
const editReasonInput = document.querySelector("#edit-reason");
const proposeBtn = document.querySelector("#propose-btn");
const checklistBtn = document.querySelector("#checklist-btn");
const checklistWrap = document.querySelector("#checklist-wrap");
const checklistResults = document.querySelector("#checklist-results");
const proposalWrap = document.querySelector("#proposal-wrap");
const proposalCurrentLabel = document.querySelector("#proposal-current-label");
const proposalProposedLabel = document.querySelector("#proposal-proposed-label");
const proposalMessage = document.querySelector("#proposal-message");
const proposalCurrent = document.querySelector("#proposal-current");
const proposalEdit = document.querySelector("#proposal-edit");
const chatgptKeyHelp = document.querySelector("#chatgpt-key-help");
const acceptProposalBtn = document.querySelector("#accept-proposal-btn");
const rejectProposalBtn = document.querySelector("#reject-proposal-btn");
const abBtn = document.querySelector("#ab-btn");
const abWrap = document.querySelector("#ab-wrap");
const abA = document.querySelector("#ab-a");
const abB = document.querySelector("#ab-b");
const abALabel = document.querySelector("#ab-a-label");
const abBLabel = document.querySelector("#ab-b-label");
const pickABtn = document.querySelector("#pick-a-btn");
const pickBBtn = document.querySelector("#pick-b-btn");
const abConfirm = document.querySelector("#ab-confirm");
const abConfirmMessage = document.querySelector("#ab-confirm-message");
const confirmGoldBtn = document.querySelector("#confirm-gold-btn");
const skipGoldBtn = document.querySelector("#skip-gold-btn");
const evalList = document.querySelector("#eval-list");
const addEvalBtn = document.querySelector("#add-eval-btn");
const runEvalBtn = document.querySelector("#run-eval-btn");
const evalResults = document.querySelector("#eval-results");
const editLogList = document.querySelector("#edit-log");
const preferenceLogList = document.querySelector("#preference-log");
const manualFields = document.querySelector("#manual-fields");
const modeHelp = document.querySelector("#mode-help");
const modeInputs = [...document.querySelectorAll('input[name="mode"]')];
const phoneSourceBtn = document.querySelector("#phone-source-btn");
const phoneNoteBtn = document.querySelector("#phone-note-btn");
const backToClaimBtn = document.querySelector("#back-to-claim-btn");
const rebuildReview = document.querySelector("#rebuild-review");
const rebuildReviewText = document.querySelector("#rebuild-review-text");
const keepCurrentBtn = document.querySelector("#keep-current-btn");
const useRevisionBtn = document.querySelector("#use-revision-btn");
const noteReview = document.querySelector("#note-review");
const noteReviewText = document.querySelector("#note-review-text");
const downloadOriginalBtn = document.querySelector("#download-original-btn");
const providerBtn = document.querySelector("#provider-btn");

const BRAIN_KEY = "fastsudian.brain";
const EDIT_KEY = "fastsudian.edits";
const PREF_KEY = "fastsudian.preferences";
const EVAL_KEY = "fastsudian.evalset";
const NOTE_KEY = "fastsudian.active-note";

let goldLog = "";
let lastNote = null;
let uploadedName = "";
let previousMarkdown = "";
let sampleChatgptResult = "";
let previewMode = "rendered";
let generatedMarkdown = "";
let noteGeneration = 0;
let pendingProposal = null;
let lastTranscript = "";
let abDrafts = null;
let pendingWinner = null;
let requestSeq = 0;
let oembedSeq = 0;
let lastOembedUrl = "";
let activeDocument = {
  id: "",
  revision: 0,
  markdown: "",
  filename: "",
  dirty: false,
};
let lastClaimButton = null;
let lastCueButton = null;
let phonePane = "source";
const phoneFocus = { source: null, note: null };
let rebuildSnapshot = "";
let pendingRevision = "";
let originalDownload = "";

function currentMode() {
  return modeInputs.find((input) => input.checked)?.value || "manual";
}

function currentBrain() {
  return {
    styleGuide: styleGuideInput.value,
    noteTemplate: noteTemplateInput.value,
    goldExamples: goldExamplesInput.value,
    goldLog,
  };
}

function persistBrain() {
  localStorage.setItem(BRAIN_KEY, JSON.stringify(currentBrain()));
}

function applyGoldState(next) {
  const capped = capActiveGold(next.goldExamples, next.goldLog);
  goldExamplesInput.value = capped.goldExamples;
  goldLog = capped.goldLog;
  renderGoldLog();
}

function renderGoldLog() {
  if (!goldLogList) return;
  const blocks = goldBlocks(goldLog);
  goldLogList.replaceChildren();
  if (!blocks.length) {
    const empty = document.createElement("li");
    empty.textContent = "No inactive gold examples yet.";
    goldLogList.append(empty);
    return;
  }
  blocks.forEach((block, index) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = goldExampleLabel(block);
    const summary = document.createElement("span");
    summary.className = "log-summary";
    summary.textContent = goldExampleSummary(block) || "No summary saved.";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Swap into prompt";
    button.addEventListener("click", () => {
      applyGoldState(swapGoldFromLog(currentBrain(), index));
      persistBrain();
      setStatus(formStatus, "Swapped that gold example into the prompt. The example that left the prompt stayed in the gold log.", "ok");
    });
    item.append(title, summary, button);
    goldLogList.append(item);
  });
}

function setStatus(el, text, kind) {
  el.hidden = !text;
  el.textContent = text || "";
  if (kind) el.dataset.kind = kind;
  else delete el.dataset.kind;
}

function payload(extra = {}) {
  return {
    mode: currentMode(),
    youtubeUrl: urlInput.value.trim(),
    title: titleInput.value.trim(),
    transcript: transcriptInput.value,
    filename: uploadedName,
    previousMarkdown,
    watched: localDateStamp(),
    brain: currentBrain(),
    intent: extra.chatgptResult ? "paste" : "transcript",
    ...extra,
  };
}

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function currentEvalSet() {
  const stored = readJson(EVAL_KEY, null);
  if (Array.isArray(stored) && stored.length) return stored.map(normalizeEvalItem).filter(Boolean);
  return defaultEvalSet();
}

function renderEvalList() {
  evalList.innerHTML = currentEvalSet()
    .map((item) => `<li>${item.title}${item.youtubeUrl ? "" : " · no YouTube link"}</li>`)
    .join("");
}

function renderChecklist(target, result) {
  target.innerHTML = result.checks
    .map(
      (check) =>
        `<li data-ok="${check.ok ? "true" : "false"}"><strong>${check.ok ? "Pass" : "Fail"}.</strong> ${check.label}. ${check.detail}</li>`,
    )
    .join("");
}

async function writeNoteRequest(extra = {}) {
  const response = await fetch("/api/note", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload(extra)),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not write the note.");
  return data;
}

async function runHeldOutEval() {
  const items = currentEvalSet();
  evalResults.innerHTML = "<p class=\"hint\">Regenerating held-out notes…</p>";
  const blocks = [];
  for (const item of items) {
    const data = await writeNoteRequest({
      mode: "manual",
      title: item.title,
      youtubeUrl: item.youtubeUrl,
      transcript: item.transcript,
      previousMarkdown: "",
      chatgptResult: "",
    });
    const result = evaluateNote({
      markdown: data.markdown,
      template: noteTemplateInput.value,
      transcript: item.transcript,
      styleGuide: styleGuideInput.value,
    });
    blocks.push(
      `<section class="eval-result"><h3>${item.title}: ${result.ok ? "Pass" : "Fail"}</h3><ul class="checklist">${result.checks
        .map(
          (check) =>
            `<li data-ok="${check.ok ? "true" : "false"}"><strong>${check.ok ? "Pass" : "Fail"}.</strong> ${check.label}. ${check.detail}</li>`,
        )
        .join("")}</ul></section>`,
    );
  }
  evalResults.innerHTML = blocks.join("");
  return blocks.length;
}

function narrowPreview() {
  return window.matchMedia("(max-width: 900px)").matches;
}

function syncPropertiesFold() {
  const fold = renderedPreview.querySelector(".properties-fold");
  if (!fold) return;
  fold.open = !narrowPreview();
}

function persistActiveNote() {
  try {
    localStorage.setItem(
      NOTE_KEY,
      JSON.stringify({
        ...activeDocument,
        title: titleInput.value.trim(),
        transcript: transcriptInput.value,
        youtubeUrl: urlInput.value.trim(),
        previousMarkdown,
        generatedMarkdown,
      }),
    );
    return true;
  } catch {
    setStatus(formStatus, "Couldn’t save in this browser. Download your note.", "error");
    return false;
  }
}

function restoreActiveNote() {
  let stored = null;
  try {
    const raw = localStorage.getItem(NOTE_KEY);
    if (!raw) return;
    stored = raw.startsWith("{") ? JSON.parse(raw) : { markdown: raw };
  } catch {
    return;
  }
  if (!stored?.markdown) return;
  if (stored.title) titleInput.value = stored.title;
  if (stored.transcript) transcriptInput.value = stored.transcript;
  if (stored.youtubeUrl) urlInput.value = stored.youtubeUrl;
  if (stored.previousMarkdown) previousMarkdown = stored.previousMarkdown;
  activeDocument = {
    id: stored.id || `note-${Date.now()}`,
    revision: stored.revision || 1,
    markdown: stored.markdown,
    filename: stored.filename || "note.md",
    dirty: Boolean(stored.dirty),
  };
  lastNote = { markdown: stored.markdown, filename: activeDocument.filename, title: stored.title || "" };
  generatedMarkdown = stored.generatedMarkdown || stored.markdown;
  showPreview(stored.markdown);
}

function generatedSectionsChanged(before, after) {
  const headings = ["Summary", "Overview", "Key ideas", "Walkthrough", "Definitions"];
  return headings.some((heading) => {
    const left = locateSections(before, heading)[0]?.body || "";
    const right = locateSections(after, heading)[0]?.body || "";
    return left.trim() !== right.trim();
  });
}

function showRebuildReview(snapshot, revision) {
  rebuildSnapshot = snapshot;
  pendingRevision = revision;
  rebuildReview.hidden = false;
  rebuildReviewText.textContent =
    "Generated sections changed. Keep the current note, or use this revision. Personal notes stay in the current text until you choose.";
}

function hideRebuildReview() {
  rebuildReview.hidden = true;
  rebuildSnapshot = "";
  pendingRevision = "";
}

function showNoteReview(reason, original) {
  originalDownload = original || previousMarkdown || currentEditedMarkdown();
  noteReview.hidden = false;
  noteReviewText.textContent = reason;
}

function wireClaimRefs() {
  const pattern = /(\d+:\d{2}(?::\d{2})?|paragraph \d+)/g;
  const walker = document.createTreeWalker(renderedPreview, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    const text = node.nodeValue || "";
    if (!pattern.test(text)) return;
    pattern.lastIndex = 0;
    const parent = node.parentElement;
    if (!parent || parent.closest("button, a, summary")) return;
    const frag = document.createDocumentFragment();
    let last = 0;
    text.replace(pattern, (match, _g, offset) => {
      if (offset > last) frag.append(text.slice(last, offset));
      const button = document.createElement("button");
      button.type = "button";
      button.className = "claim-ref";
      button.dataset.ref = match;
      button.textContent = match;
      frag.append(button);
      last = offset + match.length;
      return match;
    });
    if (last < text.length) frag.append(text.slice(last));
    parent.replaceChild(frag, node);
  });
  renderedPreview.querySelectorAll("a").forEach((link) => {
    const label = (link.textContent || "").trim();
    if (!/^\d+:\d{2}(?::\d{2})?$/.test(label)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "claim-ref";
    button.dataset.ref = label;
    button.textContent = label;
    const external = link.cloneNode(true);
    external.className = "claim-external";
    external.textContent = `Open ${label} on YouTube`;
    link.replaceWith(button, external);
  });
}

function clockSeconds(value) {
  const parts = String(value || "")
    .split(":")
    .map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function cueForRef(ref) {
  const buttons = [...document.querySelectorAll("#cue-list .cue")];
  const exact = buttons.find((button) => button.textContent.trim().startsWith(ref));
  if (exact) return exact;
  const target = clockSeconds(ref);
  if (target == null) return null;
  let chosen = null;
  buttons.forEach((button) => {
    const clock = button.textContent.trim().split(/\s+/)[0];
    const start = clockSeconds(clock);
    if (start != null && start <= target) chosen = button;
  });
  return chosen;
}

function highlightCue(ref, claimButton) {
  const buttons = [...document.querySelectorAll("#cue-list .cue")];
  const match = cueForRef(ref);
  buttons.forEach((button) => button.classList.toggle("cue-active", button === match));
  const evidence = document.querySelector("#cue-evidence");
  if (evidence) {
    evidence.hidden = false;
    evidence.textContent = match ? match.textContent.replace(ref, "").trim() : "No matching cue for this claim.";
  }
  lastClaimButton = claimButton;
  lastCueButton = match || null;
  if (backToClaimBtn) backToClaimBtn.hidden = !claimButton;
  if (narrowPreview()) setPhonePane("source", match || document.querySelector("#cue-panel"));
  else match?.focus();
}

function paneRoot(pane) {
  return pane === "note" ? previewWrap : document.querySelector("#transcript-wrap");
}

function canFocus(el) {
  return Boolean(el && document.contains(el) && !el.disabled && typeof el.focus === "function" && el.offsetParent !== null);
}

function setPhonePane(pane, focusTarget) {
  const active = document.activeElement;
  if (phonePane && paneRoot(phonePane)?.contains(active)) phoneFocus[phonePane] = active;
  phonePane = pane;
  document.body.dataset.phonePane = pane;
  phoneSourceBtn?.setAttribute("aria-pressed", pane === "source" ? "true" : "false");
  phoneNoteBtn?.setAttribute("aria-pressed", pane === "note" ? "true" : "false");
  const fallback = pane === "note" ? (previewMode === "source" ? sourcePreview : renderedPreview) : transcriptInput;
  const restore = [focusTarget, phoneFocus[pane], fallback].find((el) => canFocus(el));
  restore?.focus();
}

function syncNoteActions() {
  const hasNote = Boolean(currentEditedMarkdown());
  if (downloadBtn) downloadBtn.hidden = !hasNote;
  if (downloadNoteBtn) downloadNoteBtn.hidden = !hasNote;
}

function showPreview(markdown) {
  lastNote = { ...(lastNote || {}), markdown };
  sourcePreview.value = markdown;
  renderedPreview.innerHTML = renderNoteHtml(markdown);
  wireClaimRefs();
  previewEmpty.hidden = true;
  renderedPreview.hidden = false;
  syncPropertiesFold();
  setPreviewMode(previewMode);
  syncNoteActions();
}

function revealNarrowSummary() {
  if (!narrowPreview()) return;
  const properties = renderedPreview.querySelector(".properties-fold > summary");
  const title = renderedPreview.querySelector("h1");
  (properties || title || previewWrap).scrollIntoView({ block: "start" });
}

function missingTranscriptMessage() {
  return "Paste a transcript in the Transcript box, or upload a VTT or SRT file.";
}

function requireManualTranscript() {
  if (currentMode() === "automated") return true;
  if (transcriptInput.value.trim()) return true;
  setStatus(formStatus, missingTranscriptMessage(), "error");
  transcriptInput.focus();
  return false;
}

function setPreviewMode(mode) {
  previewMode = mode;
  const source = mode === "source";
  sourcePreview.hidden = !source;
  renderedPreview.hidden = source;
  viewRenderedBtn.disabled = !source;
  viewSourceBtn.disabled = source;
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function loadBrain() {
  const response = await fetch("/api/brain");
  const data = await response.json();
  sampleChatgptResult = data.sampleChatgptResult || "";
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(BRAIN_KEY) || "null");
  } catch {
    stored = null;
  }
  styleGuideInput.value = stored?.styleGuide || data.styleGuide || "";
  noteTemplateInput.value = stored?.noteTemplate || data.noteTemplate || "";
  goldExamplesInput.value = stored?.goldExamples || data.goldExamples || "";
  goldLog = stored?.goldLog || data.goldLog || "";
  applyGoldState({ goldExamples: goldExamplesInput.value, goldLog });
}

async function syncChatgptHelp() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    chatgptKeyHelp.hidden = Boolean(data.openai);
  } catch {
    chatgptKeyHelp.hidden = false;
  }
}

async function syncMode() {
  const automated = currentMode() === "automated";
  manualFields.hidden = automated;
  urlInput.required = automated;
  if (!automated) {
    modeHelp.textContent = "Paste the transcript yourself. A YouTube link is optional.";
    return;
  }
  modeHelp.textContent = "Automated asks TranscriptAPI for the transcript. Checking whether a key is configured…";
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    if (!data.transcriptApi) {
      modeHelp.textContent =
        "Automated needs TRANSCRIPTAPI_API_KEY, and no key is configured. Use Manual and paste the transcript.";
      setStatus(formStatus, modeHelp.textContent, "error");
      return;
    }
    modeHelp.textContent = "Automated will fetch the transcript with TranscriptAPI. Paste a YouTube link.";
  } catch {
    modeHelp.textContent =
      "Could not check the TranscriptAPI key. Use Manual and paste the transcript.";
  }
}

async function lookupTitle() {
  const url = urlInput.value.trim();
  if (!url) {
    setStatus(oembedStatus, "");
    return;
  }
  if (url === lastOembedUrl) return;
  lastOembedUrl = url;
  const seq = ++oembedSeq;
  try {
    const response = await fetch(`/api/oembed?url=${encodeURIComponent(url)}`);
    const data = await response.json();
    if (seq !== oembedSeq) return;
    if (!response.ok) throw new Error(data.error || "Could not read that link.");
    const bits = [data.title, data.channel].filter(Boolean).join(" · ");
    setStatus(oembedStatus, bits || `Video ${data.videoId}`, "ok");
  } catch (err) {
    if (seq !== oembedSeq) return;
    setStatus(oembedStatus, err.message, "error");
  }
}

function rememberDocument(data) {
  activeDocument = {
    id: activeDocument.id || `note-${Date.now()}`,
    revision: (activeDocument.revision || 0) + 1,
    markdown: data.markdown,
    filename: data.filename || activeDocument.filename || "note.md",
    dirty: false,
  };
}

async function writeNote(extra = {}) {
  if (!requireManualTranscript()) return;
  if (extra.chatgptResult != null && !String(extra.chatgptResult).trim()) {
    setStatus(formStatus, "Paste a JSON or Markdown result before rendering it.", "error");
    return;
  }
  const current = currentEditedMarkdown();
  if (current) {
    const inspection = inspectNoteBoundaries(current);
    if (!inspection.ok) {
      showNoteReview(`${inspection.reason} The original note is still available to download.`, current);
      setStatus(formStatus, `${inspection.reason} The last note and download are unchanged.`, "error");
      return;
    }
  }
  const seq = ++requestSeq;
  const source = transcriptInput.value;
  const snapshot = current;
  buildBtn.disabled = true;
  renderResultBtn.disabled = true;
  buildBtn.setAttribute("aria-busy", "true");
  setStatus(formStatus, extra.intent === "provider" ? "Generating with OpenAI…" : extra.chatgptResult ? "Rendering the pasted result…" : "Writing the transcript-only note…");
  try {
    const data = await writeNoteRequest(extra);
    if (seq !== requestSeq || source !== transcriptInput.value) return;
    lastNote = data;
    generatedMarkdown = data.markdown;
    noteGeneration += 1;
    lastTranscript = transcriptInput.value;
    pendingProposal = null;
    proposalWrap.hidden = true;
    checklistWrap.hidden = true;
    noteReview.hidden = true;
    if (data.prompt) {
      compiledPrompt.value = data.prompt;
      promptWrap.hidden = false;
      copyPromptBtn.disabled = false;
    }
    rememberDocument(data);
    showPreview(data.markdown);
    renderCues(data);
    persistActiveNote();
    if (snapshot && generatedSectionsChanged(snapshot, data.markdown) && myNotesState(snapshot).status !== "absent") {
      showRebuildReview(snapshot, data.markdown);
    } else {
      hideRebuildReview();
    }
    revealNarrowSummary();
    if (narrowPreview()) setPhonePane("note", viewRenderedBtn);
    setStatus(formStatus, data.message, "ok");
  } catch (err) {
    if (seq !== requestSeq) return;
    if (/Review the note|My notes section|code fence/i.test(err.message)) {
      showNoteReview(err.message, previousMarkdown || snapshot);
    }
    setStatus(formStatus, `${err.message} The last note and download are unchanged.`, "error");
  } finally {
    if (seq === requestSeq) {
      buildBtn.disabled = false;
      buildBtn.removeAttribute("aria-busy");
      renderResultBtn.disabled = false;
    }
  }
}

function renderCues(data) {
  const panel = document.querySelector("#cue-panel");
  const list = document.querySelector("#cue-list");
  const coverage = document.querySelector("#transcript-coverage");
  if (!panel || !list) return;
  const cues = data?.cues || [];
  if (!cues.length) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  list.innerHTML = "";
  cues.forEach((cue, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cue";
    const label = cue.timed === false ? `paragraph ${index + 1}` : cue.clock || "";
    button.textContent = `${label} ${cue.text}`;
    button.addEventListener("click", () => {
      const evidence = document.querySelector("#cue-evidence");
      if (evidence) {
        evidence.hidden = false;
        evidence.textContent = cue.text;
      }
      document.querySelectorAll("#cue-list .cue").forEach((item) => item.classList.toggle("cue-active", item === button));
      lastCueButton = button;
      button.focus();
    });
    list.append(button);
  });
  if (coverage) {
    const timed = data.timedCount ?? cues.filter((cue) => cue.timed !== false).length;
    const untimed = data.untimedCount ?? cues.filter((cue) => cue.timed === false).length;
    coverage.hidden = false;
    coverage.textContent = untimed
      ? `${cues.length} paragraph(s). ${untimed} untimed. No elapsed times were invented.`
      : `${cues.length} timed cue(s).`;
  }
}

window.addEventListener("resize", syncPropertiesFold);
modeInputs.forEach((input) => input.addEventListener("change", syncMode));
syncMode();
syncChatgptHelp();
renderLogs();
renderGoldLog();
loadBrain().catch((err) => setStatus(formStatus, err.message, "error"));
renderEvalList();
document.body.dataset.phonePane = "source";
restoreActiveNote();

urlInput.addEventListener("change", lookupTitle);
urlInput.addEventListener("blur", lookupTitle);

fileInput.addEventListener("change", async () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  uploadedName = file.name;
  transcriptInput.value = await file.text();
  setStatus(formStatus, `Loaded ${file.name}.`, "ok");
});

transcriptInput.addEventListener("input", () => {
  if (uploadedName && transcriptInput.value) uploadedName = "";
  if (fileInput) fileInput.value = "";
});

previousInput.addEventListener("change", async () => {
  const file = previousInput.files && previousInput.files[0];
  previousMarkdown = file ? await file.text() : "";
  if (file) setStatus(formStatus, `Previous note ${file.name} will keep its My notes section.`, "ok");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await writeNote();
});

async function compilePrompt() {
  const response = await fetch("/api/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload()),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not compile the prompt.");
  compiledPrompt.value = data.prompt;
  promptWrap.hidden = false;
  promptWrap.open = true;
  return data.prompt;
}

compileBtn.addEventListener("click", async () => {
  if (!requireManualTranscript()) return;
  setStatus(formStatus, "Compiling the ChatGPT prompt…");
  try {
    await compilePrompt();
    setStatus(formStatus, "Prompt compiled. Copy it into ChatGPT.", "ok");
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  }
});

copyPromptBtn.addEventListener("click", async () => {
  if (!requireManualTranscript()) return;
  setStatus(formStatus, "Compiling the ChatGPT prompt…");
  try {
    await compilePrompt();
    promptWrap.hidden = false;
    promptWrap.open = true;
    try {
      await navigator.clipboard.writeText(compiledPrompt.value);
      setStatus(formStatus, "Copied the ChatGPT prompt.", "ok");
    } catch {
      compiledPrompt.focus();
      compiledPrompt.select();
      setStatus(formStatus, "The prompt is ready. Select it and copy it.", "error");
    }
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  }
});

pasteResultBtn.addEventListener("click", () => {
  if (pasteWrap) {
    pasteWrap.hidden = false;
    pasteWrap.open = true;
  }
  chatgptResult.focus();
  chatgptResult.scrollIntoView({ block: "center" });
  setStatus(formStatus, "Paste the ChatGPT JSON or Markdown in Paste result, then render it.", "ok");
});

sampleResultBtn.addEventListener("click", () => {
  chatgptResult.value = sampleChatgptResult;
  setStatus(formStatus, "Sample ChatGPT result inserted. Render it when the transcript is ready.", "ok");
});

renderResultBtn.addEventListener("click", async () => {
  await writeNote({ chatgptResult: chatgptResult.value });
});

saveBrainBtn.addEventListener("click", () => {
  applyGoldState(currentBrain());
  persistBrain();
  setStatus(formStatus, "Saved the style brain in this browser. Held-out notes were not regenerated.", "ok");
});

let pendingBrainAction = null;
let pendingRestore = null;

function askBrainConfirm(message) {
  brainConfirmText.textContent = message;
  brainConfirm.hidden = false;
  brainConfirm.scrollIntoView({ block: "nearest" });
}

function clearBrainConfirm() {
  pendingBrainAction = null;
  pendingRestore = null;
  brainConfirm.hidden = true;
  brainConfirmText.textContent = "";
}

function brainFileKind(name) {
  const file = String(name || "").toLowerCase();
  if (file.includes("edit-log") || file.includes("edit_log")) return "editLog";
  if (file.includes("preference-log") || file.includes("preference_log")) return "preferenceLog";
  if (file.includes("style-guide") || file.includes("style_guide")) return "styleGuide";
  if (file.includes("gold-log") || file.includes("gold_log")) return "goldLog";
  if (file.includes("gold")) return "goldExamples";
  if (file.includes("note-template") || file.includes("template")) return "noteTemplate";
  return "";
}

resetBrainBtn.addEventListener("click", () => {
  pendingBrainAction = "reset";
  pendingRestore = null;
  askBrainConfirm("Reset to the starter brain? This replaces the brain in this browser.");
});

brainCancelBtn.addEventListener("click", () => {
  clearBrainConfirm();
  restoreBrainFiles.value = "";
  setStatus(formStatus, "Kept the brain in this browser.", "ok");
});

brainConfirmBtn.addEventListener("click", async () => {
  const action = pendingBrainAction;
  const restored = pendingRestore;
  clearBrainConfirm();
  restoreBrainFiles.value = "";
  if (action === "reset") {
    localStorage.removeItem(BRAIN_KEY);
    goldLog = "";
    await loadBrain();
    setStatus(formStatus, "Restored the starter style brain.", "ok");
    return;
  }
  if (action === "restore" && restored) {
    styleGuideInput.value = restored.styleGuide;
    noteTemplateInput.value = restored.noteTemplate;
    goldExamplesInput.value = restored.goldExamples;
    if (typeof restored.goldLog === "string") goldLog = restored.goldLog;
    applyGoldState({ goldExamples: goldExamplesInput.value, goldLog });
    persistBrain();
    if (restored.editLog) localStorage.setItem(EDIT_KEY, JSON.stringify(parseEditLog(restored.editLog).slice(-20)));
    if (restored.preferenceLog) localStorage.setItem(PREF_KEY, JSON.stringify(parsePreferenceLog(restored.preferenceLog).slice(-20)));
    renderLogs();
    const kept = [
      restored.editLog ? "" : "edit log",
      restored.preferenceLog ? "" : "preference log",
      typeof restored.goldLog === "string" ? "" : "gold log",
    ].filter(Boolean);
    setStatus(
      formStatus,
      kept.length
        ? `Restored the brain from the selected files. Left the current ${kept.join(" and ")} unchanged.`
        : "Restored the brain and the included logs from the selected files.",
      "ok",
    );
  }
});

function noteTitle() {
  return lastNote?.title || titleInput.value.trim() || "Untitled note";
}

function currentEditReason() {
  return oneLineReason(editReasonInput?.value);
}

function shortenedSummaryKind(beforeMarkdown, afterMarkdown) {
  const before = sentenceCount(sectionBody(beforeMarkdown, "Summary") || sectionBody(beforeMarkdown, "Overview"));
  const after = sentenceCount(sectionBody(afterMarkdown, "Summary") || sectionBody(afterMarkdown, "Overview"));
  return after > 0 && after < before ? "short-summary" : "";
}

function rememberEdit(beforeMarkdown, afterMarkdown, reason = currentEditReason()) {
  const edits = readJson(EDIT_KEY, []);
  const before = summaryExcerpt(beforeMarkdown);
  const after = summaryExcerpt(afterMarkdown);
  const title = noteTitle();
  const noted = oneLineReason(reason);
  const kind = shortenedSummaryKind(beforeMarkdown, afterMarkdown);
  const last = edits[edits.length - 1];
  if (last && last.title === title && last.markdown === afterMarkdown && last.generation === noteGeneration) {
    let changed = false;
    if (noted && !oneLineReason(last.reason)) {
      last.reason = noted;
      changed = true;
    }
    if (kind && last.kind !== kind) {
      last.kind = kind;
      changed = true;
    }
    if (changed) {
      localStorage.setItem(EDIT_KEY, JSON.stringify(edits.slice(-20)));
      renderLogs();
    }
    return;
  }
  edits.push({
    id: `${Date.now()}-${edits.length}`,
    savedAt: new Date().toISOString(),
    title,
    before,
    after,
    reason: noted,
    kind,
    generation: noteGeneration,
    markdown: afterMarkdown,
  });
  localStorage.setItem(EDIT_KEY, JSON.stringify(edits.slice(-20)));
  renderLogs();
}

function renderLogList(list, rows, emptyText, describe, onDelete) {
  list.replaceChildren();
  if (!rows.length) {
    const item = document.createElement("li");
    item.textContent = emptyText;
    list.append(item);
    return;
  }
  rows.forEach((row, index) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = row.title;
    const detail = document.createElement("span");
    detail.textContent = row.detail;
    const meta = document.createElement("span");
    meta.className = "log-meta";
    meta.textContent = formatLogTime(row.savedAt);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Delete";
    button.addEventListener("click", () => onDelete(index, row));
    item.append(title, detail);
    if (row.reason) {
      const reason = document.createElement("span");
      reason.className = "log-reason";
      reason.textContent = `Reason: ${row.reason}`;
      item.append(reason);
    }
    item.append(meta, button);
    list.append(item);
  });
}

function renderLogs() {
  const edits = editLogRows(readJson(EDIT_KEY, [])).map((entry) => ({
    ...entry,
    title: entry.title || "Untitled note",
    detail: `Before: ${entry.before || summaryExcerpt(entry.markdown)} After: ${entry.after || summaryExcerpt(entry.markdown)}`,
    reason: oneLineReason(entry.reason),
  }));
  const prefs = readJson(PREF_KEY, []).map((entry) => ({
    ...entry,
    title: entry.title || "Untitled note",
    detail: `Draft ${entry.winner || "?"} won`,
  }));
  renderLogList(editLogList, edits, "No note edits yet.", null, (_index, row) => {
    const next = readJson(EDIT_KEY, []).filter((entry) => (entry.id || entry.savedAt) !== (row.id || row.savedAt));
    localStorage.setItem(EDIT_KEY, JSON.stringify(next));
    renderLogs();
    setStatus(formStatus, "Deleted that edit log row.", "ok");
  });
  renderLogList(preferenceLogList, prefs, "No A/B picks yet.", null, (_index, row) => {
    const next = readJson(PREF_KEY, []).filter((entry) => (entry.id || entry.savedAt) !== (row.id || row.savedAt));
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
    renderLogs();
    setStatus(formStatus, "Deleted that preference log row.", "ok");
  });
}

downloadBrainBtn.addEventListener("click", () => {
  const brain = currentBrain();
  downloadText("fastsudian-style-guide.md", brain.styleGuide);
  downloadText("fastsudian-note-template.md", brain.noteTemplate);
  downloadText("fastsudian-gold-examples.md", brain.goldExamples);
  downloadText("fastsudian-gold-log.md", brain.goldLog);
  downloadText("fastsudian-edit-log.md", editLogMarkdown(readJson(EDIT_KEY, [])));
  downloadText("fastsudian-preference-log.md", preferenceLogMarkdown(readJson(PREF_KEY, [])));
});

restoreBrainFiles.addEventListener("change", async () => {
  const files = [...(restoreBrainFiles.files || [])];
  const restored = {};
  for (const file of files) {
    const kind = brainFileKind(file.name);
    if (kind) restored[kind] = await file.text();
  }
  if (!restored.styleGuide || !restored.noteTemplate || !restored.goldExamples) {
    clearBrainConfirm();
    setStatus(formStatus, "Choose the three brain files: style guide, note template, and gold examples.", "error");
    return;
  }
  if (restored.editLog && parseEditLog(restored.editLog) == null) {
    clearBrainConfirm();
    setStatus(formStatus, "That edit log file could not be read. The current logs were left unchanged.", "error");
    return;
  }
  if (restored.preferenceLog && parsePreferenceLog(restored.preferenceLog) == null) {
    clearBrainConfirm();
    setStatus(formStatus, "That preference log file could not be read. The current logs were left unchanged.", "error");
    return;
  }
  pendingBrainAction = "restore";
  pendingRestore = restored;
  const included = [
    restored.editLog ? "edit log" : "",
    restored.preferenceLog ? "preference log" : "",
    typeof restored.goldLog === "string" ? "gold log" : "",
  ].filter(Boolean);
  askBrainConfirm(
    included.length
      ? `Replace the brain and the included ${included.join(" and ")} in this browser with the selected files?`
      : "Replace the brain in this browser with the selected files? The current logs will stay unchanged.",
  );
});

viewRenderedBtn.addEventListener("click", () => {
  if (previewMode === "source") {
    showPreview(sourcePreview.value);
  }
  setPreviewMode("rendered");
});

viewSourceBtn.addEventListener("click", () => setPreviewMode("source"));

function currentEditedMarkdown() {
  if (previewMode === "source") return sourcePreview.value;
  return activeDocument.markdown || lastNote?.markdown || "";
}

function currentRuleText(proposal) {
  const brain = currentBrain();
  if (proposal.kind === "rule") {
    const line = brain.styleGuide
      .split("\n")
      .map((item) => item.trim())
      .find((item) => /summary is /i.test(item));
    return line || "No summary rule is set.";
  }
  if (proposal.kind === "template") {
    if (proposal.from) return templateHeadingCompare(proposal).current;
    return brain.noteTemplate;
  }
  if (proposal.kind === "example") return goldExampleCompare(brain.goldExamples, proposal.note).current;
  return "";
}

function setProposalLabels(proposal) {
  const kind = proposal?.kind || proposal;
  const gold = kind === "example";
  const heading = kind === "template" && proposal?.from;
  const current = gold ? "Current gold example" : heading ? "Current heading" : "Current rule";
  const proposed = gold ? "Proposed gold example" : heading ? "Proposed heading" : "Proposed rule";
  if (proposalCurrentLabel) proposalCurrentLabel.textContent = current;
  if (proposalProposedLabel) proposalProposedLabel.textContent = proposed;
  proposalEdit.setAttribute("aria-label", proposed);
}

function showProposal(proposal) {
  pendingProposal = proposal;
  proposalWrap.hidden = proposal.kind === "none";
  proposalMessage.textContent = proposal.message;
  setProposalLabels(proposal);
  proposalCurrent.textContent = proposal.kind === "none" ? "" : currentRuleText(proposal);
  if (proposal.kind === "rule") proposalEdit.value = proposal.rule;
  else if (proposal.kind === "template") {
    proposalEdit.value = proposal.to
      ? templateHeadingCompare(proposal).proposed
      : proposal.proposedTemplate || currentBrain().noteTemplate;
  } else if (proposal.kind === "example") {
    proposalEdit.value = goldExampleCompare(currentBrain().goldExamples, proposal.note).proposed;
  } else proposalEdit.value = "";
  if (proposal.kind !== "none") proposalWrap.scrollIntoView({ block: "nearest" });
}

saveEditsBtn.addEventListener("click", () => {
  const markdown = currentEditedMarkdown();
  if (!markdown) {
    setStatus(formStatus, "Write a note before saving edits.", "error");
    return;
  }
  showPreview(markdown);
  activeDocument.markdown = markdown;
  activeDocument.dirty = false;
  rememberEdit(generatedMarkdown || markdown, markdown);
  if (!persistActiveNote()) return;
  if (editReasonInput) editReasonInput.value = "";
  setStatus(formStatus, "Saved your preview edits in this browser. Download writes the edited note.", "ok");
});

proposeBtn.addEventListener("click", () => {
  const edited = currentEditedMarkdown();
  if (!generatedMarkdown || !edited) {
    setStatus(formStatus, "Write a note and edit it before proposing a style update.", "error");
    return;
  }
  showPreview(edited);
  const reason = currentEditReason();
  if (generatedMarkdown && edited && generatedMarkdown !== edited) rememberEdit(generatedMarkdown, edited, reason);
  const edits = JSON.parse(localStorage.getItem(EDIT_KEY) || "[]");
  const proposal = proposeBrainUpdate({
    original: generatedMarkdown,
    edited,
    brain: currentBrain(),
    editLog: edits,
    reason,
  });
  showProposal(proposal);
  setStatus(
    formStatus,
    proposal.kind === "none" ? proposal.message : "Review the proposed style update. The brain changes only if you accept.",
    proposal.kind === "none" ? "error" : "ok",
  );
});

acceptProposalBtn.addEventListener("click", () => {
  if (!pendingProposal || pendingProposal.kind === "none") return;
  const editedText = pendingProposal.kind === "example" ? pendingProposal.note : proposalEdit.value;
  const next = applyProposal(currentBrain(), pendingProposal, editedText);
  styleGuideInput.value = next.styleGuide;
  noteTemplateInput.value = next.noteTemplate;
  applyGoldState(next);
  persistBrain();
  const edits = JSON.parse(localStorage.getItem(EDIT_KEY) || "[]");
  edits.push({
    savedAt: new Date().toISOString(),
    kind: pendingProposal.editKind || pendingProposal.kind,
    accepted: true,
  });
  localStorage.setItem(EDIT_KEY, JSON.stringify(edits.slice(-20)));
  proposalWrap.hidden = true;
  pendingProposal = null;
  setStatus(formStatus, "Accepted the style update. Held-out notes were not regenerated.", "ok");
});

rejectProposalBtn.addEventListener("click", () => {
  proposalWrap.hidden = true;
  pendingProposal = null;
  setStatus(formStatus, "Rejected the style update. The brain was left unchanged.", "ok");
});

checklistBtn.addEventListener("click", () => {
  const markdown = currentEditedMarkdown();
  if (!markdown) {
    setStatus(formStatus, "Write a note before running the checklist.", "error");
    return;
  }
  const result = evaluateNote({
    markdown,
    template: noteTemplateInput.value,
    transcript: lastTranscript || transcriptInput.value,
    styleGuide: styleGuideInput.value,
  });
  renderChecklist(checklistResults, result);
  checklistWrap.hidden = false;
  setStatus(
    formStatus,
    result.ok ? "Checklist passed." : "Checklist found a problem. See the results under the preview.",
    result.ok ? "ok" : "error",
  );
});

abBtn.addEventListener("click", async () => {
  if (!requireManualTranscript()) return;
  abBtn.disabled = true;
  setStatus(formStatus, "Writing two drafts that differ by summary length…");
  try {
    const variants = brainsForAb(currentBrain());
    const [draftA, draftB] = await Promise.all([
      writeNoteRequest({ brain: variants.a.brain }),
      writeNoteRequest({ brain: variants.b.brain }),
    ]);
    abDrafts = { variants, a: draftA, b: draftB };
    pendingWinner = null;
    abALabel.textContent = `Draft A · ${variants.a.label}`;
    abBLabel.textContent = `Draft B · ${variants.b.label}`;
    abA.innerHTML = renderCompareHtml(draftA.markdown);
    abB.innerHTML = renderCompareHtml(draftB.markdown);
    abWrap.hidden = false;
    abWrap.open = true;
    abConfirm.hidden = true;
    lastTranscript = transcriptInput.value;
    setStatus(formStatus, "Pick the draft you prefer. The brain stays unchanged until you confirm a gold example.", "ok");
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  } finally {
    abBtn.disabled = false;
  }
});

function pickDraft(side) {
  if (!abDrafts) return;
  const winner = side === "A" ? abDrafts.a : abDrafts.b;
  const loser = side === "A" ? abDrafts.b : abDrafts.a;
  const prefs = readJson(PREF_KEY, []);
  prefs.push({
    ...preferenceEntry({
      winner: side,
      loser: side === "A" ? "B" : "A",
      winnerMarkdown: winner.markdown,
      loserMarkdown: loser.markdown,
    }),
    id: `${Date.now()}-${prefs.length}`,
    title: winner.title || noteTitle(),
  });
  localStorage.setItem(PREF_KEY, JSON.stringify(prefs.slice(-20)));
  renderLogs();
  pendingWinner = winner;
  generatedMarkdown = winner.markdown;
  lastNote = winner;
  showPreview(winner.markdown);
  abConfirm.hidden = false;
  abConfirmMessage.textContent = `Draft ${side} won and was saved to the preference log. Add it as a gold example only if you confirm.`;
  setStatus(formStatus, `Picked draft ${side}. Confirm if the winner should become a gold example.`, "ok");
}

pickABtn.addEventListener("click", () => pickDraft("A"));
pickBBtn.addEventListener("click", () => pickDraft("B"));

confirmGoldBtn.addEventListener("click", () => {
  if (!pendingWinner) return;
  const next = applyProposal(
    currentBrain(),
    { kind: "example", label: "A/B winner kept as gold.", note: pendingWinner.markdown },
    pendingWinner.markdown,
  );
  styleGuideInput.value = next.styleGuide;
  noteTemplateInput.value = next.noteTemplate;
  applyGoldState(next);
  persistBrain();
  abConfirm.hidden = true;
  pendingWinner = null;
  setStatus(formStatus, "Added the winning draft as a gold example. Held-out notes were not regenerated.", "ok");
});

skipGoldBtn.addEventListener("click", () => {
  abConfirm.hidden = true;
  pendingWinner = null;
  setStatus(formStatus, "Kept the preference. The gold examples were left unchanged.", "ok");
});

addEvalBtn.addEventListener("click", () => {
  const item = normalizeEvalItem({
    id: `eval-${Date.now()}`,
    title: titleInput.value.trim() || "Held-out transcript",
    youtubeUrl: urlInput.value.trim(),
    transcript: transcriptInput.value,
  });
  if (!item) {
    setStatus(formStatus, "Paste a transcript before adding it to the held-out eval set.", "error");
    return;
  }
  const next = [...currentEvalSet(), item];
  localStorage.setItem(EVAL_KEY, JSON.stringify(next));
  renderEvalList();
  setStatus(formStatus, `Added ${item.title} to the held-out eval set.`, "ok");
});

runEvalBtn.addEventListener("click", () => {
  const count = currentEvalSet().length;
  setStatus(formStatus, `Regenerating ${count} held-out note(s) from the transcript. No provider call.`);
  runHeldOutEval()
    .then((done) => setStatus(formStatus, `Regenerated ${done} held-out note(s) and ran the checklist.`, "ok"))
    .catch((err) => setStatus(formStatus, err.message, "error"));
});

sourcePreview.addEventListener("input", () => {
  activeDocument.markdown = sourcePreview.value;
  activeDocument.dirty = true;
  if (lastNote) lastNote.markdown = sourcePreview.value;
});

providerBtn?.addEventListener("click", async () => {
  let openai = false;
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    openai = Boolean(data.openai);
  } catch {
    openai = false;
  }
  if (!openai) {
    setStatus(formStatus, "Generate with OpenAI needs OPENAI_API_KEY. Create a transcript-only note, or paste a result.", "error");
    return;
  }
  const ok = window.confirm(
    "Generate with OpenAI? This sends the current transcript and style brain to the server. Personal notes stay in this browser.",
  );
  if (!ok) return;
  await writeNote({ intent: "provider" });
});

document.querySelector("#new-note-btn")?.addEventListener("click", () => {
  if (activeDocument.dirty && !window.confirm("Start a new note? Unsaved edits on this note will be cleared.")) return;
  titleInput.value = "";
  urlInput.value = "";
  transcriptInput.value = "";
  uploadedName = "";
  previousMarkdown = "";
  if (fileInput) fileInput.value = "";
  if (previousInput) previousInput.value = "";
  chatgptResult.value = "";
  compiledPrompt.value = "";
  promptWrap.hidden = true;
  lastNote = null;
  generatedMarkdown = "";
  activeDocument = { id: "", revision: 0, markdown: "", filename: "", dirty: false };
  renderedPreview.hidden = true;
  previewEmpty.hidden = false;
  sourcePreview.value = "";
  syncNoteActions();
  hideRebuildReview();
  noteReview.hidden = true;
  document.querySelector("#cue-panel").hidden = true;
  try {
    localStorage.removeItem(NOTE_KEY);
  } catch {
    /* keep the in-memory reset even if storage is blocked */
  }
  setStatus(formStatus, "Started a new note.", "ok");
});

document.querySelector("#update-note-btn")?.addEventListener("click", async () => {
  if (!lastNote) {
    setStatus(formStatus, "Write a note before updating it.", "error");
    return;
  }
  previousMarkdown = currentEditedMarkdown() || previousMarkdown;
  await writeNote({ intent: "transcript" });
});

phoneSourceBtn?.addEventListener("click", () => setPhonePane("source"));
phoneNoteBtn?.addEventListener("click", () => setPhonePane("note"));

renderedPreview.addEventListener("click", (event) => {
  const button = event.target.closest(".claim-ref");
  if (!button) return;
  highlightCue(button.dataset.ref, button);
});

backToClaimBtn?.addEventListener("click", () => {
  if (narrowPreview()) setPhonePane("note", lastClaimButton);
  else lastClaimButton?.focus();
});

keepCurrentBtn?.addEventListener("click", () => {
  if (!rebuildSnapshot) return;
  rememberDocument({ markdown: rebuildSnapshot, filename: activeDocument.filename });
  showPreview(rebuildSnapshot);
  persistActiveNote();
  hideRebuildReview();
  setStatus(formStatus, "Kept the current note. The revision was not applied.", "ok");
});

useRevisionBtn?.addEventListener("click", () => {
  if (!pendingRevision) return;
  const personal = myNotesState(rebuildSnapshot);
  const section = personal.status === "absent" ? "" : `## My notes\n\n${personal.body}\n`;
  const next = section ? replaceSection(pendingRevision, "My notes", section) || pendingRevision : pendingRevision;
  rememberDocument({ markdown: next, filename: activeDocument.filename });
  generatedMarkdown = pendingRevision;
  showPreview(next);
  persistActiveNote();
  hideRebuildReview();
  setStatus(formStatus, "Using the rebuilt revision. Personal notes were kept.", "ok");
});

downloadOriginalBtn?.addEventListener("click", () => {
  const markdown = originalDownload || previousMarkdown || currentEditedMarkdown();
  if (!markdown) return;
  downloadText(activeDocument.filename || "original-note.md", markdown);
});

startDesignSkills().catch(() => {});

function downloadCurrentNote() {
  const markdown = currentEditedMarkdown();
  if (!markdown) {
    setStatus(formStatus, "Write a note before downloading.", "error");
    return;
  }
  downloadText(activeDocument.filename || lastNote?.filename || "note.md", markdown);
}

downloadBtn.addEventListener("click", downloadCurrentNote);
downloadNoteBtn?.addEventListener("click", downloadCurrentNote);
