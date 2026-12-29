import { renderNoteHtml } from "./preview.js";

const form = document.querySelector("#note-form");
const urlInput = document.querySelector("#youtube-url");
const titleInput = document.querySelector("#note-title");
const transcriptInput = document.querySelector("#transcript");
const fileInput = document.querySelector("#transcript-file");
const previousInput = document.querySelector("#previous-file");
const oembedStatus = document.querySelector("#oembed-status");
const formStatus = document.querySelector("#form-status");
const previewWrap = document.querySelector("#preview-wrap");
const renderedPreview = document.querySelector("#rendered-preview");
const sourcePreview = document.querySelector("#source-preview");
const downloadBtn = document.querySelector("#download-btn");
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
const saveBrainBtn = document.querySelector("#save-brain-btn");
const downloadBrainBtn = document.querySelector("#download-brain-btn");
const resetBrainBtn = document.querySelector("#reset-brain-btn");
const viewRenderedBtn = document.querySelector("#view-rendered-btn");
const viewSourceBtn = document.querySelector("#view-source-btn");
const saveEditsBtn = document.querySelector("#save-edits-btn");
const manualFields = document.querySelector("#manual-fields");
const modeHelp = document.querySelector("#mode-help");
const modeInputs = [...document.querySelectorAll('input[name="mode"]')];

const BRAIN_KEY = "fastsudian.brain";
const EDIT_KEY = "fastsudian.edits";

let lastNote = null;
let uploadedName = "";
let previousMarkdown = "";
let sampleChatgptResult = "";
let previewMode = "rendered";

function currentMode() {
  return modeInputs.find((input) => input.checked)?.value || "manual";
}

function currentBrain() {
  return {
    styleGuide: styleGuideInput.value,
    noteTemplate: noteTemplateInput.value,
    goldExamples: goldExamplesInput.value,
  };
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
    brain: currentBrain(),
    ...extra,
  };
}

function showPreview(markdown) {
  lastNote = { ...(lastNote || {}), markdown };
  sourcePreview.value = markdown;
  renderedPreview.innerHTML = renderNoteHtml(markdown);
  previewWrap.hidden = false;
  downloadBtn.disabled = false;
  setPreviewMode(previewMode);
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
  try {
    const response = await fetch(`/api/oembed?url=${encodeURIComponent(url)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not read that link.");
    const bits = [data.title, data.channel].filter(Boolean).join(" · ");
    setStatus(oembedStatus, bits || `Video ${data.videoId}`, "ok");
  } catch (err) {
    setStatus(oembedStatus, err.message, "error");
  }
}

async function writeNote(extra = {}) {
  lastNote = null;
  downloadBtn.disabled = true;
  previewWrap.hidden = true;
  buildBtn.disabled = true;
  renderResultBtn.disabled = true;
  setStatus(formStatus, extra.chatgptResult ? "Rendering the pasted result…" : "Writing the note…");
  try {
    const response = await fetch("/api/note", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload(extra)),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not write the note.");
    lastNote = data;
    if (data.prompt) {
      compiledPrompt.value = data.prompt;
      promptWrap.hidden = false;
      copyPromptBtn.disabled = false;
    }
    showPreview(data.markdown);
    setStatus(formStatus, data.message, data.openai === "missing" && data.source === "fallback" ? "error" : "ok");
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  } finally {
    buildBtn.disabled = false;
    renderResultBtn.disabled = false;
  }
}

modeInputs.forEach((input) => input.addEventListener("change", syncMode));
syncMode();
loadBrain().catch((err) => setStatus(formStatus, err.message, "error"));

urlInput.addEventListener("change", lookupTitle);
urlInput.addEventListener("blur", lookupTitle);

fileInput.addEventListener("change", async () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  uploadedName = file.name;
  transcriptInput.value = await file.text();
  setStatus(formStatus, `Loaded ${file.name}.`, "ok");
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

compileBtn.addEventListener("click", async () => {
  setStatus(formStatus, "Compiling the ChatGPT prompt…");
  try {
    const response = await fetch("/api/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload()),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not compile the prompt.");
    compiledPrompt.value = data.prompt;
    promptWrap.hidden = false;
    copyPromptBtn.disabled = false;
    setStatus(formStatus, "Prompt compiled. Copy it into ChatGPT.", "ok");
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  }
});

copyPromptBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(compiledPrompt.value);
    setStatus(formStatus, "Copied the compiled prompt.", "ok");
  } catch {
    compiledPrompt.select();
    setStatus(formStatus, "Select the prompt and copy it.", "error");
  }
});

sampleResultBtn.addEventListener("click", () => {
  chatgptResult.value = sampleChatgptResult;
  setStatus(formStatus, "Sample ChatGPT result inserted. Render it when the transcript is ready.", "ok");
});

renderResultBtn.addEventListener("click", async () => {
  await writeNote({ chatgptResult: chatgptResult.value });
});

saveBrainBtn.addEventListener("click", () => {
  localStorage.setItem(BRAIN_KEY, JSON.stringify(currentBrain()));
  setStatus(formStatus, "Saved the style brain in this browser.", "ok");
});

resetBrainBtn.addEventListener("click", async () => {
  localStorage.removeItem(BRAIN_KEY);
  await loadBrain();
  setStatus(formStatus, "Restored the starter style brain.", "ok");
});

downloadBrainBtn.addEventListener("click", () => {
  const brain = currentBrain();
  downloadText("fastsudian-style-guide.md", brain.styleGuide);
  downloadText("fastsudian-note-template.md", brain.noteTemplate);
  downloadText("fastsudian-gold-examples.md", brain.goldExamples);
});

viewRenderedBtn.addEventListener("click", () => {
  if (previewMode === "source") {
    showPreview(sourcePreview.value);
  }
  setPreviewMode("rendered");
});

viewSourceBtn.addEventListener("click", () => setPreviewMode("source"));

saveEditsBtn.addEventListener("click", () => {
  const markdown = previewMode === "source" ? sourcePreview.value : lastNote?.markdown;
  if (!markdown) return;
  showPreview(markdown);
  const edits = JSON.parse(localStorage.getItem(EDIT_KEY) || "[]");
  edits.push({ savedAt: new Date().toISOString(), markdown });
  localStorage.setItem(EDIT_KEY, JSON.stringify(edits.slice(-20)));
  setStatus(formStatus, "Saved your preview edits in this browser. Download writes the edited note.", "ok");
});

downloadBtn.addEventListener("click", () => {
  const markdown = previewMode === "source" ? sourcePreview.value : lastNote?.markdown;
  if (!markdown) return;
  downloadText(lastNote?.filename || "note.md", markdown);
});
