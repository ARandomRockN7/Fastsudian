const state = { user: null, sourceId: null, view: "submit", skills: [] };
const SKILL_KEY = "knowledge-funnel-design-skill";

function applySkill(slug) {
  const known = state.skills.some((skill) => skill.slug === slug);
  const next = known ? slug : "editorial";
  document.documentElement.dataset.skill = next;
  const select = $("skill-select");
  if (select) select.value = next;
  try { localStorage.setItem(SKILL_KEY, next); } catch (err) {}
}

async function loadSkills() {
  const response = await fetch("/design-skills.json");
  state.skills = await response.json();
  const select = $("skill-select");
  select.innerHTML = state.skills
    .map((skill) => `<option value="${escapeHtml(skill.slug)}">${escapeHtml(skill.name)}</option>`)
    .join("");
  let saved = "editorial";
  try { saved = localStorage.getItem(SKILL_KEY) || "editorial"; } catch (err) {}
  applySkill(saved);
  select.addEventListener("change", () => applySkill(select.value));
}

const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
  const type = response.headers.get("content-type") || "";
  const body = type.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const error = new Error(body.error || "Request failed");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

function show(view) {
  state.view = view;
  for (const id of ["auth", "submit", "review", "brawl"]) $(id).hidden = true;
  if (!state.user) {
    $("auth").hidden = false;
    $("logout").hidden = true;
    return;
  }
  $("logout").hidden = false;
  $(view).hidden = false;
  document.querySelectorAll(".nav").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });
}

async function refreshSources() {
  const data = await api("/api/sources");
  $("source-list").innerHTML = data.sources
    .map((source) => `<li><button type="button" data-open="${source.id}">${escapeHtml(source.title)}</button> — ${escapeHtml(source.status || "")}</li>`)
    .join("");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function openSource(id) {
  state.sourceId = id;
  const data = await api(`/api/sources/${id}`);
  const source = data.source;
  $("review-title").textContent = source.title;
  $("review-meta").textContent = `${source.job?.status || ""} · ${source.metrics?.retainedImages ?? 0} frames · ${source.metrics?.unresolvedQuestions ?? 0} unresolved`;
  const unresolved = source.unresolved || [];
  $("unresolved").hidden = unresolved.length === 0;
  $("unresolved").textContent = unresolved.map((item) => item.text).join(" ");
  const player = $("player");
  if (source.videoUrl) {
    player.hidden = false;
    $("no-video").hidden = true;
    player.src = source.videoUrl;
  } else {
    player.hidden = true;
    player.removeAttribute("src");
    $("no-video").hidden = false;
  }
  $("frames").innerHTML = source.frames
    .map((frame) => `<article class="frame">
      <img alt="" src="${frame.url}">
      <p>${escapeHtml(frame.id)} · ${frame.timestamp.toFixed(1)}s · ${frame.kept ? "kept" : "removed"}</p>
      <p>${escapeHtml(frame.reason)}</p>
      <div class="row">
        <button type="button" data-keep="${escapeHtml(frame.id)}">Keep</button>
        <button type="button" data-remove="${escapeHtml(frame.id)}">Remove</button>
        <button type="button" data-replace="${escapeHtml(frame.id)}">Use replacement file</button>
      </div>
    </article>`)
    .join("");
  $("cues").innerHTML = source.cues
    .map((cue) => {
      const section = source.sections.find((item) => item.id === cue.id);
      const quote = section?.quote || cue.text;
      return `<li>
      <button type="button" data-seek="${cue.start}">${cue.start.toFixed(1)}s</button>
      <div>${escapeHtml(cue.text)}</div>
      <textarea data-section="${escapeHtml(cue.id)}">${escapeHtml(quote)}</textarea>
      <div class="row">
        <button type="button" data-save="${escapeHtml(cue.id)}">Save correction</button>
        <button type="button" data-regen="${escapeHtml(cue.id)}">Rerun this section</button>
      </div>
    </li>`;
    })
    .join("");
  $("note").textContent = data.note || "";
  show("review");
}

async function poll(id) {
  for (let i = 0; i < 80; i += 1) {
    const data = await api(`/api/sources/${id}`);
    const status = data.source.job?.status;
    $("upload-status").textContent = `Job ${status}: ${data.source.job?.stage || ""}`;
    if (status === "ready" || status === "failed" || status === "needs_transcript" || status === "interrupted") {
      if (status === "ready") await openSource(id);
      else $("upload-status").textContent = data.source.job?.error || status;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

document.querySelectorAll(".nav").forEach((button) => {
  button.addEventListener("click", () => show(button.dataset.view));
});

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await api("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: form.get("name"), password: form.get("password") }),
    });
    await boot();
  } catch (err) {
    $("auth-error").hidden = false;
    $("auth-error").textContent = err.message;
  }
});

$("register").addEventListener("click", async () => {
  const form = new FormData($("auth-form"));
  try {
    await api("/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: form.get("name"), password: form.get("password") }),
    });
    await api("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: form.get("name"), password: form.get("password") }),
    });
    await boot();
  } catch (err) {
    $("auth-error").hidden = false;
    $("auth-error").textContent = err.message;
  }
});

$("logout").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST" });
  state.user = null;
  show("submit");
});

$("upload-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  $("upload-status").textContent = "Uploading…";
  const response = await fetch("/api/sources", { method: "POST", body: form, credentials: "same-origin" });
  const body = await response.json();
  if (!response.ok) {
    $("upload-status").textContent = body.error;
    return;
  }
  await poll(body.id);
  await refreshSources();
});

$("source-list").addEventListener("click", (event) => {
  const id = event.target.dataset.open;
  if (id) openSource(id);
});

$("cues").addEventListener("click", async (event) => {
  const seek = event.target.dataset.seek;
  if (seek != null) $("player").currentTime = Number(seek);
  const save = event.target.dataset.save;
  if (save) {
    const quote = document.querySelector(`textarea[data-section="${save}"]`).value;
    await api(`/api/sources/${state.sourceId}/sections/${encodeURIComponent(save)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quote }),
    });
    await openSource(state.sourceId);
  }
  const regen = event.target.dataset.regen;
  if (regen) {
    await api(`/api/sources/${state.sourceId}/regenerate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sectionId: regen }),
    });
    await openSource(state.sourceId);
  }
});

$("frames").addEventListener("click", async (event) => {
  const keep = event.target.dataset.keep;
  const remove = event.target.dataset.remove;
  const replace = event.target.dataset.replace;
  if (keep) await api(`/api/sources/${state.sourceId}/frames/${encodeURIComponent(keep)}/keep`, { method: "POST" });
  if (remove) await api(`/api/sources/${state.sourceId}/frames/${encodeURIComponent(remove)}/remove`, { method: "POST" });
  if (replace) {
    const file = $("replace-image").files[0];
    if (!file) return;
    const form = new FormData();
    form.set("image", file);
    const response = await fetch(`/api/sources/${state.sourceId}/frames/${encodeURIComponent(replace)}/replace`, {
      method: "POST",
      body: form,
      credentials: "same-origin",
    });
    if (!response.ok) return;
  }
  if (keep || remove || replace) await openSource(state.sourceId);
});

$("capture").addEventListener("click", async () => {
  await api(`/api/sources/${state.sourceId}/frames/capture`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ seconds: $("player").currentTime || 0 }),
  });
  await openSource(state.sourceId);
});

$("export-zip").addEventListener("click", () => {
  window.location.href = `/api/sources/${state.sourceId}/export.zip`;
});
$("export-md").addEventListener("click", () => {
  window.location.href = `/api/sources/${state.sourceId}/export.md`;
});
$("delete-source").addEventListener("click", async () => {
  await api(`/api/sources/${state.sourceId}`, { method: "DELETE" });
  state.sourceId = null;
  show("submit");
  await refreshSources();
});

$("preview-brawl").addEventListener("click", async () => {
  const form = new FormData($("brawl-form"));
  const preview = await api("/api/decks/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: form.get("text") }),
  });
  $("brawl-preview").textContent = JSON.stringify(preview, null, 2);
});

$("brawl-review").addEventListener("click", async (event) => {
  const key = event.target.dataset.approve;
  const deckId = $("brawl-review").dataset.deck;
  if (!key || !deckId) return;
  await api(`/api/decks/${encodeURIComponent(deckId)}/groups/approve`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  const detail = await api(`/api/decks/${encodeURIComponent(deckId)}`);
  const form = $("brawl-form");
  form.requestSubmit();
});

$("brawl-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const result = await api("/api/decks/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: form.get("text"), rulesText: form.get("rules") || undefined }),
  });
  const collection = result.collection;
  const records = (collection.records || [])
    .map((record) => `<li><strong>${escapeHtml(record.id)}</strong> · ${escapeHtml(record.deck)}<br>${escapeHtml(record.question)}<br>Answer: ${escapeHtml(record.rawAnswer)}</li>`)
    .join("");
  const groups = (collection.groups || [])
    .map((group) => `<li>${escapeHtml(group.status)}: ${(group.recordIds || []).map(escapeHtml).join(", ")} <button type="button" data-approve="${escapeHtml(group.key)}">Approve group</button></li>`)
    .join("");
  $("brawl-review").dataset.deck = collection.id;
  $("brawl-review").innerHTML = `<p>${collection.recordCount} records, ${collection.conceptCount} concepts.</p><h3>Records</h3><ul class="list">${records}</ul><h3>Suggested groups</h3><ul class="list">${groups}</ul>`;
});

async function boot() {
  await loadSkills();
  try {
    const me = await api("/api/me");
    state.user = me.user;
    $("capability").textContent = me.transcriptionConfigured
      ? "Cloud transcription is configured for media without captions."
      : "Cloud transcription is not configured. Caption files still work, and a video without a transcript will stop with that explanation.";
    show("submit");
    await refreshSources();
  } catch {
    state.user = null;
    show("submit");
  }
}

boot();
