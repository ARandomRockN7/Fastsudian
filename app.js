const form = document.querySelector("#note-form");
const urlInput = document.querySelector("#youtube-url");
const titleInput = document.querySelector("#note-title");
const transcriptInput = document.querySelector("#transcript");
const fileInput = document.querySelector("#transcript-file");
const previousInput = document.querySelector("#previous-file");
const oembedStatus = document.querySelector("#oembed-status");
const formStatus = document.querySelector("#form-status");
const previewWrap = document.querySelector("#preview-wrap");
const preview = document.querySelector("#preview");
const downloadBtn = document.querySelector("#download-btn");
const buildBtn = document.querySelector("#build-btn");
const manualFields = document.querySelector("#manual-fields");
const modeHelp = document.querySelector("#mode-help");
const modeInputs = [...document.querySelectorAll('input[name="mode"]')];

let lastNote = null;
let uploadedName = "";
let previousMarkdown = "";

function currentMode() {
  return modeInputs.find((input) => input.checked)?.value || "manual";
}

function setStatus(el, text, kind) {
  el.hidden = !text;
  el.textContent = text || "";
  if (kind) el.dataset.kind = kind;
  else delete el.dataset.kind;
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

modeInputs.forEach((input) => input.addEventListener("change", syncMode));
syncMode();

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
  lastNote = null;
  downloadBtn.disabled = true;
  previewWrap.hidden = true;
  buildBtn.disabled = true;
  setStatus(formStatus, "Writing the note…");
  try {
    const response = await fetch("/api/note", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: currentMode(),
        youtubeUrl: urlInput.value.trim(),
        title: titleInput.value.trim(),
        transcript: transcriptInput.value,
        filename: uploadedName,
        previousMarkdown,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not write the note.");
    lastNote = data;
    preview.textContent = data.markdown;
    previewWrap.hidden = false;
    downloadBtn.disabled = false;
    setStatus(formStatus, data.message, data.openai === "missing" ? "error" : "ok");
  } catch (err) {
    setStatus(formStatus, err.message, "error");
  } finally {
    buildBtn.disabled = false;
  }
});

downloadBtn.addEventListener("click", () => {
  if (!lastNote) return;
  const blob = new Blob([lastNote.markdown], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = lastNote.filename || "note.md";
  link.click();
  URL.revokeObjectURL(link.href);
});
