import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Busboy from "busboy";
import { createAuth, readCookie } from "./auth.mjs";
import { deckCounts, exportAnki, gradeAnswer, importRecords, previewImport } from "./anki.mjs";
import { buildExportFiles, buildExportZip, findBrokenLinks } from "./export-pack.mjs";
import { captureManualFrame, isSupportedImage, writeReplacement } from "./frames.mjs";
import { createJobs } from "./jobs.mjs";
import { buildSections, renderNote } from "./notes.mjs";
import {
  ensureDir,
  newId,
  pathExists,
  readJson,
  removePath,
  slugify,
  withinRoot,
  writeFileAtomic,
  writeJson,
} from "./util.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");

function env(name, fallback = "") {
  return (process.env[name] ?? fallback).trim();
}

const config = {
  port: Number(env("PORT", "8787")),
  dataDir: path.resolve(root, env("DATA_DIR", "./data")),
  mediaTtl: Number(env("MEDIA_URL_TTL_SECONDS", "900")),
  transcriptionProvider: env("TRANSCRIPTION_PROVIDER"),
  transcriptionApiKey: env("TRANSCRIPTION_API_KEY"),
  transcriptionModel: env("TRANSCRIPTION_MODEL", "whisper-1"),
  ffmpeg: env("FFMPEG_PATH", "ffmpeg"),
  ffprobe: env("FFPROBE_PATH", "ffprobe"),
  tesseract: env("TESSERACT_PATH", "tesseract"),
  allowTestHooks: env("KF_ALLOW_TEST_HOOKS") === "1",
};

await ensureDir(config.dataDir);
const secretFile = path.join(config.dataDir, ".session-secret");
if (!env("SESSION_SECRET")) {
  if (!(await pathExists(secretFile))) {
    await writeFile(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  config.sessionSecret = (await readFile(secretFile, "utf8")).trim();
} else {
  config.sessionSecret = env("SESSION_SECRET");
}

const auth = createAuth(config.dataDir);
const jobs = createJobs({ dataDir: config.dataDir, config });
await jobs.resumeIncomplete();

function send(res, status, body, headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    "cache-control": "private, no-store",
    ...headers,
  });
  res.end(payload);
}

function sendJson(res, status, value, headers = {}) {
  send(res, status, JSON.stringify(value), {
    "content-type": "application/json; charset=utf-8",
    ...headers,
  });
}

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request is too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJsonBody(req) {
  const raw = await readBody(req);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    const err = new Error("JSON body is invalid.");
    err.status = 400;
    throw err;
  }
}

function parseMultipart(req, limit = 80_000_000) {
  return new Promise((resolve, reject) => {
    const fields = {};
    const files = {};
    let size = 0;
    const busboy = Busboy({ headers: req.headers, limits: { fileSize: limit, files: 6 } });
    busboy.on("field", (name, value) => {
      fields[name] = value;
    });
    busboy.on("file", (name, stream, info) => {
      const chunks = [];
      stream.on("data", (chunk) => {
        size += chunk.length;
        if (size > limit) stream.resume();
        else chunks.push(chunk);
      });
      stream.on("limit", () => {
        reject(Object.assign(new Error("Upload is too large."), { status: 413 }));
      });
      stream.on("end", () => {
        files[name] = {
          filename: info.filename || name,
          mimeType: info.mimeType,
          buffer: Buffer.concat(chunks),
        };
      });
    });
    busboy.on("error", reject);
    busboy.on("finish", () => resolve({ fields, files }));
    req.pipe(busboy);
  });
}

function userSourceDir(userId, sourceId) {
  return path.join(config.dataDir, "users", userId, "sources", sourceId);
}

async function loadOwnedSource(user, sourceId) {
  if (!/^src_[a-f0-9]+$/.test(sourceId)) return null;
  const source = await readJson(path.join(userSourceDir(user.id, sourceId), "source.json"));
  if (!source || source.ownerId !== user.id) return null;
  return source;
}

function signMedia(userId, sourceId, expires) {
  return createHmac("sha256", config.sessionSecret).update(`${userId}.${sourceId}.${expires}`).digest("hex");
}

function verifyMedia(userId, sourceId, expires, signature) {
  if (!expires || Number(expires) < Date.now()) return false;
  const expected = signMedia(userId, sourceId, expires);
  const left = Buffer.from(expected);
  const right = Buffer.from(String(signature || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

function looksLikeMp4(buffer) {
  return buffer.length > 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
}

function looksLikeTranscript(buffer, filename) {
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const name = filename.toLowerCase();
  if (name.endsWith(".vtt") || text.trimStart().startsWith("WEBVTT")) return text.trimStart().startsWith("WEBVTT");
  if (name.endsWith(".srt") || text.includes("-->")) return text.includes("-->");
  return false;
}

async function currentUser(req) {
  const token = readCookie(req.headers.cookie, "kf_session");
  return auth.userForToken(token);
}

async function refreshNote(userId, source) {
  const note = renderNote({
    source,
    cues: source.cues,
    frames: source.frames,
    sections: source.sections,
    revision: source.revision,
  });
  source.unresolved = note.unresolved;
  source.metrics = {
    ...(source.metrics || {}),
    retainedImages: source.frames.filter((frame) => frame.kept).length,
    unresolvedQuestions: note.unresolved.length,
  };
  await writeJson(path.join(userSourceDir(userId, source.id), "source.json"), source);
  await writeFileAtomic(path.join(userSourceDir(userId, source.id), "note.md"), note.markdown);
  return note;
}

function deckPath(userId, deckId) {
  return path.join(config.dataDir, "users", userId, "decks", `${deckId}.json`);
}

async function listDecks(userId) {
  const dir = path.join(config.dataDir, "users", userId, "decks");
  if (!(await pathExists(dir))) return [];
  const names = await readdir(dir);
  const decks = [];
  for (const name of names.filter((item) => item.endsWith(".json"))) {
    decks.push(await readJson(path.join(dir, name)));
  }
  return decks;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const user = await currentUser(req);

    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        transcriptionConfigured: Boolean(config.transcriptionProvider && config.transcriptionApiKey),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/register") {
      const body = await readJsonBody(req);
      const created = await auth.register(body.name, body.password);
      sendJson(res, 201, created);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/login") {
      const body = await readJsonBody(req);
      const session = await auth.login(body.name, body.password);
      sendJson(res, 200, { user: session.user }, {
        "set-cookie": `kf_session=${session.token}; HttpOnly; SameSite=Lax; Path=/`,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/logout") {
      const token = readCookie(req.headers.cookie, "kf_session");
      if (token) await auth.logout(token);
      sendJson(res, 200, { ok: true }, { "set-cookie": "kf_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/me") {
      if (!user) {
        sendJson(res, 401, { error: "Sign in required." });
        return;
      }
      sendJson(res, 200, {
        user,
        transcriptionConfigured: Boolean(config.transcriptionProvider && config.transcriptionApiKey),
      });
      return;
    }

    const mediaMatch = url.pathname.match(/^\/media\/([^/]+)\/([^/]+)$/);
    if (req.method === "GET" && mediaMatch) {
      const [, sourceId, kind] = mediaMatch;
      const ownerId = url.searchParams.get("u") || "";
      const expires = url.searchParams.get("e") || "";
      const signature = url.searchParams.get("s") || "";
      if (!user || user.id !== ownerId || !verifyMedia(ownerId, sourceId, expires, signature)) {
        sendJson(res, 403, { error: "Media link is missing or expired." });
        return;
      }
      const source = await readJson(path.join(userSourceDir(ownerId, sourceId), "source.json"));
      if (!source || source.ownerId !== ownerId) {
        sendJson(res, 404, { error: "Not found." });
        return;
      }
      let filePath = "";
      let type = "application/octet-stream";
      if (kind === "video" && source.mediaFile) {
        filePath = path.join(userSourceDir(ownerId, sourceId), source.mediaFile);
        type = "video/mp4";
      } else if (kind.startsWith("frame-")) {
        const frame = source.frames.find((item) => item.filename === kind || item.id === kind);
        if (!frame) {
          sendJson(res, 404, { error: "Not found." });
          return;
        }
        filePath = path.join(userSourceDir(ownerId, sourceId), "frames", frame.filename);
        type = frame.filename.endsWith(".jpg") ? "image/jpeg" : "image/png";
      }
      if (!filePath || !withinRoot(userSourceDir(ownerId, sourceId), filePath) || !(await pathExists(filePath))) {
        sendJson(res, 404, { error: "Not found." });
        return;
      }
      const info = await stat(filePath);
      res.writeHead(200, {
        "content-type": type,
        "content-length": info.size,
        "cache-control": "private, no-store",
      });
      createReadStream(filePath).pipe(res);
      return;
    }

    if (url.pathname.startsWith("/api/") && !user) {
      sendJson(res, 401, { error: "Sign in required." });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/sources") {
      const dir = path.join(config.dataDir, "users", user.id, "sources");
      const items = [];
      if (await pathExists(dir)) {
        for (const id of await readdir(dir)) {
          const source = await readJson(path.join(dir, id, "source.json"));
          if (source?.ownerId === user.id) {
            items.push({
              id: source.id,
              title: source.title,
              status: source.job?.status,
              updatedAt: source.job?.updatedAt,
            });
          }
        }
      }
      sendJson(res, 200, { sources: items });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sources") {
      const { fields, files } = await parseMultipart(req);
      const video = files.video;
      const transcript = files.transcript;
      if (!video && !transcript) {
        sendJson(res, 400, { error: "Add an MP4, a transcript, or both." });
        return;
      }
      if (video && !looksLikeMp4(video.buffer)) {
        sendJson(res, 400, { error: "The video upload is not an MP4 file." });
        return;
      }
      if (transcript && !looksLikeTranscript(transcript.buffer, transcript.filename)) {
        sendJson(res, 400, { error: "The transcript must be WebVTT or SRT." });
        return;
      }
      const sourceId = newId("src");
      const dir = userSourceDir(user.id, sourceId);
      await ensureDir(path.join(dir, "frames"));
      const title = (fields.title || video?.filename || transcript?.filename || "Lecture").replace(/\.[^.]+$/, "");
      const source = {
        id: sourceId,
        ownerId: user.id,
        title,
        originalName: video?.filename || transcript?.filename || title,
        hasVideo: Boolean(video),
        mediaFile: video ? "original.mp4" : null,
        transcriptFile: transcript ? (transcript.filename.toLowerCase().endsWith(".srt") ? "transcript.srt" : "transcript.vtt") : null,
        cues: [],
        frames: [],
        sections: [],
        revision: 1,
        createdAt: new Date().toISOString(),
        job: {
          status: "queued",
          stage: "queued",
          checkpoint: "start",
          holdAfterFrames: config.allowTestHooks && fields.holdAfterFrames === "1",
          error: null,
        },
      };
      if (video) await writeFile(path.join(dir, "original.mp4"), video.buffer);
      if (transcript) await writeFile(path.join(dir, source.transcriptFile), transcript.buffer);
      await writeJson(path.join(dir, "source.json"), source);
      jobs.enqueue(user.id, sourceId);
      sendJson(res, 202, { id: sourceId, status: "queued" });
      return;
    }

    const sourceMatch = url.pathname.match(/^\/api\/sources\/([^/]+)(?:\/(.*))?$/);
    if (sourceMatch) {
      const sourceId = sourceMatch[1];
      const rest = sourceMatch[2] || "";
      const source = await loadOwnedSource(user, sourceId);
      if (!source) {
        sendJson(res, 404, { error: "Not found." });
        return;
      }
      const dir = userSourceDir(user.id, sourceId);

      if (req.method === "GET" && rest === "") {
        const expires = Date.now() + config.mediaTtl * 1000;
        const signature = signMedia(user.id, sourceId, expires);
        const mediaQuery = `u=${encodeURIComponent(user.id)}&e=${expires}&s=${signature}`;
        const note = source.sections?.length
          ? renderNote({
              source,
              cues: source.cues,
              frames: source.frames,
              sections: source.sections,
              revision: source.revision,
            }).markdown
          : "";
        sendJson(res, 200, {
          source: {
            ...source,
            ownerId: undefined,
            videoUrl: source.mediaFile ? `/media/${sourceId}/video?${mediaQuery}` : null,
            frames: source.frames.map((frame) => ({
              ...frame,
              url: `/media/${sourceId}/${frame.filename}?${mediaQuery}`,
            })),
          },
          note,
        });
        return;
      }

      if (req.method === "POST" && rest === "retry") {
        source.job.status = "queued";
        source.job.error = null;
        source.job.holdAfterFrames = false;
        await writeJson(path.join(dir, "source.json"), source);
        jobs.enqueue(user.id, sourceId);
        sendJson(res, 202, { id: sourceId, status: "queued", checkpoint: source.job.checkpoint });
        return;
      }

      if (req.method === "POST" && rest === "transcript") {
        const { files } = await parseMultipart(req);
        const transcript = files.transcript;
        if (!transcript || !looksLikeTranscript(transcript.buffer, transcript.filename)) {
          sendJson(res, 400, { error: "Attach a WebVTT or SRT transcript." });
          return;
        }
        const filename = transcript.filename.toLowerCase().endsWith(".srt") ? "transcript.srt" : "transcript.vtt";
        await writeFile(path.join(dir, filename), transcript.buffer);
        source.transcriptFile = filename;
        source.cues = [];
        source.sections = [];
        source.job.checkpoint = "probed";
        source.job.status = "queued";
        await writeJson(path.join(dir, "source.json"), source);
        jobs.enqueue(user.id, sourceId);
        sendJson(res, 202, { id: sourceId, status: "queued" });
        return;
      }

      if (req.method === "PATCH" && rest.startsWith("sections/")) {
        const sectionId = decodeURIComponent(rest.slice("sections/".length));
        const body = await readJsonBody(req);
        const section = source.sections.find((item) => item.id === sectionId);
        if (!section) {
          sendJson(res, 404, { error: "Section not found." });
          return;
        }
        if (typeof body.quote === "string") {
          section.quote = body.quote;
          section.userEdited = true;
        }
        if (typeof body.interpretation === "string") section.interpretation = body.interpretation;
        source.revision += 1;
        await refreshNote(user.id, source);
        sendJson(res, 200, { section, revision: source.revision });
        return;
      }

      if (req.method === "POST" && rest === "regenerate") {
        const body = await readJsonBody(req);
        const rebuilt = buildSections({ source, cues: source.cues, frames: source.frames });
        source.sections = rebuilt.map((section) => {
          const previous = source.sections.find((item) => item.id === section.id);
          if (previous?.userEdited && section.id !== body.sectionId) {
            return { ...section, quote: previous.quote, userEdited: true, interpretation: previous.interpretation };
          }
          if (previous && body.sectionId && section.id !== body.sectionId) {
            return { ...section, quote: previous.quote, userEdited: previous.userEdited, interpretation: previous.interpretation };
          }
          return section;
        });
        source.revision += 1;
        await refreshNote(user.id, source);
        sendJson(res, 200, { sections: source.sections, revision: source.revision });
        return;
      }

      if (req.method === "POST" && rest.startsWith("frames/") && rest.endsWith("/keep")) {
        const frameId = decodeURIComponent(rest.slice("frames/".length, -"/keep".length));
        const frame = source.frames.find((item) => item.id === frameId);
        if (!frame) {
          sendJson(res, 404, { error: "Frame not found." });
          return;
        }
        frame.kept = true;
        source.sections = buildSections({ source, cues: source.cues, frames: source.frames }).map((section) => {
          const previous = source.sections.find((item) => item.id === section.id);
          return previous?.userEdited ? { ...section, quote: previous.quote, userEdited: true } : section;
        });
        await refreshNote(user.id, source);
        sendJson(res, 200, { frame });
        return;
      }

      if (req.method === "POST" && rest.startsWith("frames/") && rest.endsWith("/remove")) {
        const frameId = decodeURIComponent(rest.slice("frames/".length, -"/remove".length));
        const frame = source.frames.find((item) => item.id === frameId);
        if (!frame) {
          sendJson(res, 404, { error: "Frame not found." });
          return;
        }
        frame.kept = false;
        for (const section of source.sections) {
          if (section.frameId === frame.id) section.frameId = null;
        }
        await refreshNote(user.id, source);
        sendJson(res, 200, { frame });
        return;
      }

      if (req.method === "POST" && rest === "frames/capture") {
        if (!source.mediaFile) {
          sendJson(res, 400, { error: "Capture needs the original video." });
          return;
        }
        const body = await readJsonBody(req);
        const frame = await captureManualFrame({
          ffmpeg: config.ffmpeg,
          tesseract: config.tesseract,
          videoPath: path.join(dir, source.mediaFile),
          sourceId: source.id,
          framesDir: path.join(dir, "frames"),
          seconds: Number(body.seconds) || 0,
        });
        source.frames.push(frame);
        await refreshNote(user.id, source);
        sendJson(res, 201, { frame });
        return;
      }

      if (req.method === "POST" && rest.startsWith("frames/") && rest.endsWith("/replace")) {
        const frameId = decodeURIComponent(rest.slice("frames/".length, -"/replace".length));
        const frame = source.frames.find((item) => item.id === frameId);
        if (!frame) {
          sendJson(res, 404, { error: "Frame not found." });
          return;
        }
        const { files } = await parseMultipart(req);
        const image = files.image;
        const kind = image ? isSupportedImage(image.buffer) : null;
        if (!kind) {
          sendJson(res, 400, { error: "Replacement must be a PNG or JPEG." });
          return;
        }
        const filename = frame.filename.replace(/\.(png|jpg)$/i, `.${kind === "jpg" ? "jpg" : "png"}`);
        await writeReplacement(path.join(dir, "frames"), filename, image.buffer);
        frame.filename = filename;
        frame.imagePath = `attachments/${filename}`;
        frame.origin = "replacement";
        frame.reason = "replaced manually during review";
        frame.kept = true;
        await refreshNote(user.id, source);
        sendJson(res, 200, { frame });
        return;
      }

      if (req.method === "GET" && rest === "export.zip") {
        const packed = await buildExportZip(dir, source);
        const missing = findBrokenLinks(packed.files);
        source.metrics = { ...(source.metrics || {}), missingLinks: missing.length };
        await writeJson(path.join(dir, "source.json"), source);
        send(res, 200, packed.zip, {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${slugify(source.title)}.zip"`,
        });
        return;
      }

      if (req.method === "GET" && rest === "export.md") {
        const note = await readFile(path.join(dir, "note.md"));
        send(res, 200, note, {
          "content-type": "text/markdown; charset=utf-8",
          "content-disposition": `attachment; filename="${slugify(source.title)}.md"`,
        });
        return;
      }

      if (req.method === "POST" && rest === "export-to") {
        const body = await readJsonBody(req);
        const dest = path.resolve(String(body.destination || ""));
        if (!body.destination || !path.isAbsolute(dest)) {
          sendJson(res, 400, { error: "Choose an absolute destination folder." });
          return;
        }
        await ensureDir(dest);
        const packed = await buildExportFiles(dir, source);
        const written = [];
        const preserved = [];
        for (const file of packed.files) {
          const target = path.join(dest, file.name);
          if (!withinRoot(dest, target)) {
            sendJson(res, 400, { error: "Export path rejected." });
            return;
          }
          if (await pathExists(target)) {
            preserved.push(file.name);
            const parsed = path.parse(file.name);
            const alt = path.join(dest, parsed.dir, `${parsed.name}-r${source.revision}${parsed.ext}`);
            await ensureDir(path.dirname(alt));
            await writeFile(alt, file.data);
            written.push(path.relative(dest, alt));
          } else {
            await ensureDir(path.dirname(target));
            await writeFile(target, file.data);
            written.push(file.name);
          }
        }
        sendJson(res, 200, { written, preserved, missing: findBrokenLinks(packed.files) });
        return;
      }

      if (req.method === "DELETE" && rest === "") {
        await removePath(dir);
        sendJson(res, 200, { deleted: sourceId });
        return;
      }
    }

    if (req.method === "POST" && url.pathname === "/api/decks/preview") {
      const body = await readJsonBody(req);
      sendJson(res, 200, previewImport(body.text || "", body.mapping));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/decks/import") {
      const body = await readJsonBody(req);
      const deckId = body.deckId || "brain-brawl";
      const previous = await readJson(deckPath(user.id, deckId));
      let rules = null;
      if (body.rulesText) {
        rules = JSON.parse(body.rulesText);
      }
      const imported = importRecords({
        text: body.text || "",
        mapping: body.mapping,
        rules,
        previous,
      });
      if (imported.conflicts.length && !body.confirmConflicts) {
        sendJson(res, 409, {
          error: "Some records changed. Preview the conflicts before replacing content.",
          conflicts: imported.conflicts,
          preview: imported.preview,
        });
        return;
      }
      let records = imported.records;
      if (previous?.records) {
        const byId = new Map(previous.records.map((record) => [record.id, record]));
        for (const record of records) {
          const old = byId.get(record.id);
          if (old?.approvedEdit) record.approvedEdit = old.approvedEdit;
          if (
            old &&
            old.raw.question === record.raw.question &&
            old.raw.answer === record.raw.answer &&
            old.raw.deck === record.raw.deck
          ) {
            byId.set(record.id, { ...record, approvedEdit: old.approvedEdit, flags: record.flags });
          } else if (!old || body.confirmConflicts) {
            byId.set(record.id, record);
          }
        }
        // Identical reimport keeps the same IDs and does not add rows.
        if (![...byId.keys()].some((id) => !records.some((record) => record.id === id)) || body.confirmConflicts) {
          records = records.map((record) => byId.get(record.id) || record);
        }
        const identical =
          previous.records.length === records.length &&
          records.every((record) => {
            const old = previous.records.find((item) => item.id === record.id);
            return old && old.raw.question === record.raw.question && old.raw.answer === record.raw.answer && old.raw.deck === record.raw.deck;
          });
        if (identical) {
          records = previous.records.map((old) => {
            const fresh = imported.records.find((item) => item.id === old.id);
            return { ...fresh, approvedEdit: old.approvedEdit, question: old.question, answer: old.answer, deck: old.deck };
          });
        }
      }
      const collection = {
        id: deckId,
        ownerId: user.id,
        mapping: imported.preview.mapping,
        header: imported.preview.header,
        records,
        groups: previous?.groups?.some((group) => group.status === "approved")
          ? previous.groups
          : imported.groups,
        rulesPresent: Boolean(rules),
        updatedAt: new Date().toISOString(),
      };
      await ensureDir(path.dirname(deckPath(user.id, deckId)));
      await writeJson(deckPath(user.id, deckId), collection);
      sendJson(res, 200, {
        collection: summarizeDeck(collection, true),
        preview: imported.preview,
        conflicts: imported.conflicts,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/decks") {
      const decks = await listDecks(user.id);
      sendJson(res, 200, { decks: decks.filter((deck) => deck.ownerId === user.id).map(summarizeDeck) });
      return;
    }

    const deckMatch = url.pathname.match(/^\/api\/decks\/([^/]+)(?:\/(.*))?$/);
    if (deckMatch) {
      const deckId = deckMatch[1];
      const rest = deckMatch[2] || "";
      const collection = await readJson(deckPath(user.id, deckId));
      if (!collection || collection.ownerId !== user.id) {
        sendJson(res, 404, { error: "Not found." });
        return;
      }
      if (req.method === "GET" && rest === "") {
        sendJson(res, 200, { collection: summarizeDeck(collection, true) });
        return;
      }
      if (req.method === "POST" && rest === "groups/approve") {
        const body = await readJsonBody(req);
        collection.groups = collection.groups.map((group) =>
          group.key === body.key ? { ...group, status: "approved" } : group,
        );
        await writeJson(deckPath(user.id, deckId), collection);
        sendJson(res, 200, { groups: collection.groups });
        return;
      }
      if (req.method === "POST" && rest === "edit") {
        const body = await readJsonBody(req);
        const record = collection.records.find((item) => item.id === body.id);
        if (!record) {
          sendJson(res, 404, { error: "Record not found." });
          return;
        }
        record.approvedEdit = {
          question: body.question ?? record.question,
          answer: body.answer ?? record.answer,
          deck: body.deck ?? record.deck,
        };
        record.question = record.approvedEdit.question;
        record.answer = record.approvedEdit.answer;
        record.deck = record.approvedEdit.deck;
        await writeJson(deckPath(user.id, deckId), collection);
        sendJson(res, 200, { record });
        return;
      }
      if (req.method === "POST" && rest === "grade") {
        const body = await readJsonBody(req);
        const record = collection.records.find((item) => item.id === body.id);
        if (!record) {
          sendJson(res, 404, { error: "Record not found." });
          return;
        }
        sendJson(res, 200, gradeAnswer(record, body.response));
        return;
      }
      if (req.method === "GET" && rest === "export") {
        const packed = exportAnki(collection);
        const zip = (await import("./zip.mjs")).buildZip([
          { name: "anki-export.txt", data: packed.text },
          { name: "anki-metadata.json", data: `${JSON.stringify(packed.metadata, null, 2)}\n` },
        ]);
        send(res, 200, zip, {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${deckId}-anki.zip"`,
        });
        return;
      }
      if (req.method === "GET" && rest === "packet") {
        const lines = ["# Practice packet", ""];
        for (const record of collection.records) {
          lines.push(`## ${record.id}`, "", record.question, "");
          if (record.rule?.requiresVisual) {
            lines.push(`Visual required: ${record.rule.visualSource || "source image"} at ${record.rule.timeSeconds ?? "unknown"} seconds.`);
            lines.push("If the graph is not attached, this question is incomplete.");
            lines.push("");
          }
        }
        lines.push("# Answer key", "");
        for (const record of collection.records) {
          lines.push(`- ${record.id}: ${record.raw.answer}`);
        }
        send(res, 200, lines.join("\n"), { "content-type": "text/markdown; charset=utf-8" });
        return;
      }
      if (req.method === "DELETE" && rest === "") {
        await removePath(deckPath(user.id, deckId));
        sendJson(res, 200, { deleted: deckId });
        return;
      }
    }

    if (req.method === "GET") {
      const relative = url.pathname === "/" ? "/index.html" : url.pathname;
      const filePath = path.join(publicDir, relative);
      if (!withinRoot(publicDir, filePath) || !(await pathExists(filePath)) || (await stat(filePath)).isDirectory()) {
        send(res, 404, "Not found", { "content-type": "text/plain; charset=utf-8" });
        return;
      }
      const ext = path.extname(filePath);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
      };
      send(res, 200, await readFile(filePath), { "content-type": types[ext] || "application/octet-stream" });
      return;
    }

    sendJson(res, 404, { error: "Not found." });
  } catch (err) {
    const status = err.status || 500;
    sendJson(res, status, { error: status === 500 ? "The server could not complete that request." : err.message });
    if (status === 500) console.error("request_failed", err.message);
  }
});

function summarizeDeck(collection, detailed = false) {
  const concepts = new Set(collection.records.map((record) => record.rule?.concept).filter(Boolean));
  const summary = {
    id: collection.id,
    recordCount: collection.records.length,
    conceptCount: concepts.size || collection.groups.length,
    decks: deckCounts(collection.records),
    groups: collection.groups,
    rulesPresent: collection.rulesPresent,
    mapping: collection.mapping,
    header: collection.header,
  };
  if (detailed) {
    summary.records = collection.records.map((record) => ({
      id: record.id,
      question: record.question,
      answer: record.answer,
      rawAnswer: record.raw.answer,
      deck: record.deck,
      flags: record.flags,
      rule: record.rule,
      approvedEdit: record.approvedEdit,
    }));
  }
  return summary;
}

server.listen(config.port, "127.0.0.1", () => {
  console.log(`Knowledge Funnel listening on http://127.0.0.1:${config.port}`);
});
