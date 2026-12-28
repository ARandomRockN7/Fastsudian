import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const samples = path.resolve(process.env.SAMPLES_DIR || process.argv[2] || "");
if (!samples) {
  console.error("Set SAMPLES_DIR to the samples folder from the Knowledge Funnel zip.");
  process.exit(2);
}

const port = 8791;
const dataDir = path.join(root, "data", "acceptance");
const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  console.log(detail);
  console.log("");
}

async function waitFor(fn, timeoutMs = 30000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = await fn();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out. Last value: ${JSON.stringify(last)}`);
}

function cookieJar() {
  let cookie = "";
  return {
    store(response) {
      const raw = response.headers.getSetCookie?.() || [];
      const header = raw[0] || response.headers.get("set-cookie");
      if (header) cookie = header.split(";")[0];
    },
    header() {
      return cookie;
    },
  };
}

async function request(jar, pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (jar.header()) headers.cookie = jar.header();
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, { ...options, headers });
  jar.store(response);
  return response;
}

async function json(jar, pathname, options = {}) {
  const response = await request(jar, pathname, options);
  const body = await response.json();
  return { response, body };
}

function readZip(buffer) {
  const files = new Map();
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const start = offset + 30 + nameLen + extraLen;
    const data = buffer.subarray(start, start + compSize);
    files.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
    offset = start + compSize;
  }
  return files;
}

function missingLinks(files) {
  const missing = [];
  const pattern = /!?\[\[([^\]]+)\]\]|!?\[[^\]]*\]\(([^)]+)\)/g;
  for (const [name, data] of files) {
    if (!name.endsWith(".md")) continue;
    const text = data.toString("utf8");
    const dir = path.posix.dirname(name);
    let match;
    while ((match = pattern.exec(text))) {
      const raw = (match[1] || match[2] || "").split("#")[0].trim();
      if (!raw) continue;
      const resolved = path.posix.normalize(dir === "." ? raw : `${dir}/${raw}`);
      const wiki = raw.endsWith(".md") ? raw : `${raw}.md`;
      if (!files.has(resolved) && !files.has(raw) && !files.has(wiki) && !files.has(`attachments/${wiki}`)) missing.push(`${name} -> ${raw}`);
    }
  }
  return missing;
}

async function extractZip(buffer, dest) {
  const files = readZip(buffer);
  for (const [name, data] of files) {
    const target = path.join(dest, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }
  return files;
}

async function uploadLecture(jar, { video, transcript, title, hold }) {
  const form = new FormData();
  form.set("title", title);
  if (video) form.set("video", new Blob([await readFile(video)]), path.basename(video));
  if (transcript) form.set("transcript", new Blob([await readFile(transcript)]), path.basename(transcript));
  if (hold) form.set("holdAfterFrames", "1");
  const response = await request(jar, "/api/sources", { method: "POST", body: form });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "upload failed");
  return body.id;
}

async function waitStatus(jar, id, wanted) {
  return waitFor(async () => {
    const { body } = await json(jar, `/api/sources/${id}`);
    const status = body.source?.job?.status;
    if (wanted.includes(status)) return body;
    if (status === "failed" || status === "needs_transcript") {
      throw new Error(body.source.job.error || status);
    }
    return null;
  }, 45000);
}

async function main() {
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  const server = spawn(process.execPath, ["server/index.mjs"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      KF_ALLOW_TEST_HOOKS: "1",
      SESSION_SECRET: "acceptance-session-secret",
      TRANSCRIPTION_PROVIDER: "",
      TRANSCRIPTION_API_KEY: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (chunk) => {
    serverLog += chunk.toString("utf8");
  });
  server.stderr.on("data", (chunk) => {
    serverLog += chunk.toString("utf8");
  });

  try {
    await waitFor(async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`);
        return response.ok;
      } catch {
        return false;
      }
    });

    const alice = cookieJar();
    const bob = cookieJar();
    await json(alice, "/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "alice", password: "password-a" }),
    });
    await json(alice, "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "alice", password: "password-a" }),
    });
    await json(bob, "/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "bob", password: "password-b" }),
    });
    await json(bob, "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "bob", password: "password-b" }),
    });

    const video = path.join(samples, "navigation.mp4");
    const vtt = path.join(samples, "navigation.vtt");
    const lectureId = await uploadLecture(alice, { video, transcript: vtt, title: "Constant speed" });
    const lecture = await waitStatus(alice, lectureId, ["ready"]);
    const frames = lecture.source.frames.filter((frame) => frame.kept);
    const intervals = [
      [0, 4],
      [4, 9],
      [9, 14],
      [14, 19],
    ];
    const intervalHits = intervals.map(([start, end]) =>
      frames.filter((frame) => frame.timestamp >= start && frame.timestamp < end),
    );
    const cues = lecture.source.cues;
    const note = lecture.note;
    const lectureOk =
      frames.length === 4 &&
      intervalHits.every((hits) => hits.length === 1) &&
      cues.length === 4 &&
      /one nautical mile per hour/i.test(note) &&
      /six nautical miles|6 nmi/i.test(note) &&
      /vertical axis/i.test(note) &&
      frames[3] &&
      note.includes(frames[3].imagePath) &&
      /Distance \(nmi\)/i.test(note);
    record(
      "1. Import a short lecture",
      lectureOk,
      [
        `frames=${frames.length} timestamps=${frames.map((frame) => frame.timestamp.toFixed(1)).join(",")}`,
        `interval counts=${intervalHits.map((hits) => hits.length).join(",")}`,
        `cues=${cues.length}`,
        `ignoredLocalChanges=${lecture.source.metrics?.ignoredLocalChanges}`,
        `note excerpt:\n${note.slice(0, 1200)}`,
      ].join("\n"),
    );

    const zipResponse = await request(alice, `/api/sources/${lectureId}/export.zip`);
    const zipBuffer = Buffer.from(await zipResponse.arrayBuffer());
    const vault = path.join(dataDir, "vault-fresh");
    await rm(vault, { recursive: true, force: true });
    const exported = await extractZip(zipBuffer, vault);
    const broken = missingLinks(exported);
    const noteName = [...exported.keys()].find((name) => name.endsWith(".md") && !name.startsWith("attachments/"));
    const exportedNote = exported.get(noteName)?.toString("utf8") || "";
    const mediaName = [...exported.keys()].find((name) => name.endsWith(".mp4"));
    record(
      "1b. Export resolves in a fresh vault and keeps the note usable offline",
      zipResponse.ok && broken.length === 0 && Boolean(noteName) && exportedNote.includes("![[attachments/") && Boolean(mediaName),
      `zip status=${zipResponse.status} note=${noteName} media=${mediaName} missing=${broken.join(" | ") || "none"} files=${[...exported.keys()].join(", ")}`,
    );

    const transcriptId = await uploadLecture(alice, { transcript: vtt, title: "Transcript only" });
    const transcriptOnly = await waitStatus(alice, transcriptId, ["ready"]);
    const transcriptNote = transcriptOnly.note;
    const transcriptOk =
      transcriptOnly.source.frames.length === 0 &&
      /visual verification|No screenshot/i.test(transcriptNote) &&
      /vertical axis/i.test(transcriptNote);
    record(
      "1c. Transcript alone reports zero screenshots and flags the axis question",
      transcriptOk,
      `frames=${transcriptOnly.source.frames.length}\n${transcriptNote.slice(0, 900)}`,
    );

    const deckText = await readFile(path.join(samples, "brain-brawl.txt"), "utf8");
    const rulesText = await readFile(path.join(samples, "answer-rules.json"), "utf8");
    const imported = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: deckText, rulesText, deckId: "brain-brawl" }),
    });
    const collection = imported.body.collection;
    const detail = await json(alice, "/api/decks/brain-brawl");
    const records = detail.body.collection.records;
    const ids = records.map((record) => record.id);
    const group = (detail.body.collection.groups || []).find((item) => item.recordIds?.length === 3);
    const grade003knot = await json(alice, "/api/decks/brain-brawl/grade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "003", response: "knot" }),
    });
    const grade003kn = await json(alice, "/api/decks/brain-brawl/grade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "003", response: "kn" }),
    });
    const grade004 = await json(alice, "/api/decks/brain-brawl/grade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "004", response: "0.5 h | 6 nmi" }),
    });
    const grade004partial = await json(alice, "/api/decks/brain-brawl/grade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "004", response: "0.5 h" }),
    });
    const grade004reversed = await json(alice, "/api/decks/brain-brawl/grade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "004", response: "6 nmi | 0.5 h" }),
    });
    const packet = await request(alice, "/api/decks/brain-brawl/packet");
    const packetText = await packet.text();
    const importOk =
      imported.response.ok &&
      ids.join(",") === "001,002,003,004,005" &&
      collection.recordCount === 5 &&
      collection.decks.NS1 === 4 &&
      collection.decks.NS1_Bonus === 1 &&
      group &&
      group.status === "suggested" &&
      records.find((record) => record.id === "001").question.includes("nautical mile") &&
      grade003knot.body.ok === true &&
      grade003kn.body.ok === true &&
      grade004.body.ok === true &&
      grade004partial.body.ok === false &&
      grade004reversed.body.ok === false &&
      /incomplete|Visual required/i.test(packetText);
    record(
      "2. Import an NJROTC practice deck",
      importOk,
      JSON.stringify(
        {
          status: imported.response.status,
          ids,
          decks: collection.decks,
          concepts: collection.conceptCount,
          group,
          grades: {
            knot: grade003knot.body,
            kn: grade003kn.body,
            ordered: grade004.body,
            partial: grade004partial.body,
            reversed: grade004reversed.body,
          },
          packet: packetText,
        },
        null,
        2,
      ),
    );

    const noRules = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: deckText, deckId: "no-rules" }),
    });
    const noRulesDetail = await json(alice, "/api/decks/no-rules");
    const flagged = noRulesDetail.body.collection.records.filter((record) => record.flags.includes("ambiguous_pipe")).map((record) => record.id);
    record(
      "2b. Without rules, raw answers stay and 003/004 are flagged",
      noRules.response.ok &&
        noRulesDetail.body.collection.records.find((record) => record.id === "003").rawAnswer === "knot | kn" &&
        flagged.includes("003") &&
        flagged.includes("004"),
      JSON.stringify({ flagged, records: noRulesDetail.body.collection.records.map((record) => ({ id: record.id, answer: record.rawAnswer, flags: record.flags })) }, null, 2),
    );

    const headerless = deckText.split("\n").slice(1).join("\n");
    const preview = await json(alice, "/api/decks/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: headerless }),
    });
    const headerlessImport = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: headerless, rulesText, deckId: "headerless", mapping: preview.body.mapping }),
    });
    const headerlessDetail = await json(alice, "/api/decks/headerless");
    record(
      "2c. Header removed still previews mapping and retains 001",
      preview.body.header === false &&
        headerlessDetail.body.collection.records.some((record) => record.id === "001") &&
        headerlessDetail.body.collection.recordCount === 5,
      JSON.stringify({ preview: preview.body, ids: headerlessDetail.body.collection.records.map((record) => record.id), importStatus: headerlessImport.response.status }, null, 2),
    );

    await json(alice, "/api/decks/brain-brawl/edit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "002", question: "Approved wording for the speed unit?" }),
    });
    const again = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: deckText, rulesText, deckId: "brain-brawl" }),
    });
    const againDetail = await json(alice, "/api/decks/brain-brawl");
    const edited = againDetail.body.collection.records.find((record) => record.id === "002");
    record(
      "2d. Second import keeps five records and the approved edit",
      again.response.ok && againDetail.body.collection.recordCount === 5 && edited.question === "Approved wording for the speed unit?",
      JSON.stringify({ count: againDetail.body.collection.recordCount, question: edited.question }, null, 2),
    );

    const changed = deckText.replace("defines which unit?", "defines which speed unit?");
    const conflict = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: changed, rulesText, deckId: "brain-brawl" }),
    });
    const afterConflict = await json(alice, "/api/decks/brain-brawl");
    record(
      "2e. Changed record with the same ID is previewed before replacement",
      conflict.response.status === 409 &&
        conflict.body.conflicts?.some((item) => item.id === "002") &&
        afterConflict.body.collection.records.find((record) => record.id === "002").rawAnswer === "knot" &&
        afterConflict.body.collection.recordCount === 5,
      JSON.stringify({ status: conflict.response.status, conflicts: conflict.body.conflicts, count: afterConflict.body.collection.recordCount }, null, 2),
    );

    const exportDeck = await request(alice, "/api/decks/brain-brawl/export");
    const deckZip = readZip(Buffer.from(await exportDeck.arrayBuffer()));
    const ankiText = deckZip.get("anki-export.txt")?.toString("utf8") || "";
    const metadata = JSON.parse(deckZip.get("anki-metadata.json")?.toString("utf8") || "{}");
    const roundTrip = await json(alice, "/api/decks/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: ankiText.split("\n").filter((line) => !line.startsWith("#")).join("\n"),
        deckId: "round-trip",
      }),
    });
    const roundDetail = await json(alice, "/api/decks/round-trip");
    record(
      "2f. Round-trip export keeps IDs, decks, wording, and answer metadata",
      exportDeck.ok &&
        ["001", "002", "003", "004", "005"].every((id) => ankiText.includes(id) && metadata.records.some((record) => record.id === id)) &&
        roundDetail.body.collection.recordCount === 5 &&
        roundDetail.body.collection.records.find((record) => record.id === "004").deck === "NJROTC::NS1_Bonus" &&
        metadata.records.find((record) => record.id === "004").rule.mode === "all_in_order",
      `anki:\n${ankiText}\nmetadata modes=${metadata.records.map((record) => `${record.id}:${record.rule?.mode || "none"}`).join(",")}\nround ids=${roundDetail.body.collection.records.map((record) => record.id).join(",")}`,
    );

    const holdId = await uploadLecture(alice, { video, transcript: vtt, title: "Interrupt me", hold: true });
    const interrupted = await waitStatus(alice, holdId, ["interrupted"]);
    const framesBefore = (await readdir(path.join(dataDir, "users"))).length;
    const frameDir = path.join(dataDir, "users");
    async function countFrames(sourceId) {
      const users = await readdir(frameDir);
      for (const userId of users) {
        const dir = path.join(frameDir, userId, "sources", sourceId, "frames");
        try {
          const names = (await readdir(dir)).filter((name) => name.endsWith(".png") && !name.endsWith(".ocr.png"));
          return names;
        } catch {
          // try next user
        }
      }
      return [];
    }
    const beforeRetry = await countFrames(holdId);
    await json(alice, `/api/sources/${holdId}/retry`, { method: "POST" });
    const resumed = await waitStatus(alice, holdId, ["ready"]);
    const afterRetry = await countFrames(holdId);
    record(
      "3. Interrupt after frames and retry without duplicate images",
      interrupted.source.job.status === "interrupted" &&
        beforeRetry.length === 4 &&
        afterRetry.length === beforeRetry.length &&
        resumed.source.frames.filter((frame) => frame.kept).length === 4,
      `before=${beforeRetry.join(",")} after=${afterRetry.join(",")} status=${resumed.source.job.status} users=${framesBefore}`,
    );

    const sections = lecture.source.sections;
    await json(alice, `/api/sources/${lectureId}/sections/${encodeURIComponent(sections[0].id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quote: "Manual correction of the knot definition." }),
    });
    await json(alice, `/api/sources/${lectureId}/regenerate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sectionId: sections[2].id }),
    });
    const afterEdit = await json(alice, `/api/sources/${lectureId}`);
    const editedSection = afterEdit.body.source.sections.find((section) => section.id === sections[0].id);
    record(
      "3b. Manual edit survives regeneration of another section",
      editedSection.userEdited === true && editedSection.quote === "Manual correction of the knot definition.",
      JSON.stringify(editedSection, null, 2),
    );

    const dest = path.join(dataDir, "existing-vault");
    await mkdir(dest, { recursive: true });
    await writeFile(path.join(dest, "keep-me.txt"), "do not overwrite\n");
    await writeFile(path.join(dest, "Constant-speed.md"), "original note\n");
    const exportTo = await json(alice, `/api/sources/${lectureId}/export-to`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destination: dest }),
    });
    const kept = await readFile(path.join(dest, "keep-me.txt"), "utf8");
    const originalNote = await readFile(path.join(dest, "Constant-speed.md"), "utf8");
    record(
      "3c. Pre-existing destination files are preserved",
      exportTo.response.ok && kept === "do not overwrite\n" && originalNote === "original note\n" && exportTo.body.preserved.includes("Constant-speed.md"),
      JSON.stringify({ kept, originalNote, export: exportTo.body }, null, 2),
    );

    const bobRead = await json(bob, `/api/sources/${lectureId}`);
    const aliceMedia = lecture.source.videoUrl;
    const bobMedia = await request(bob, aliceMedia);
    const bobAnon = await fetch(`http://127.0.0.1:${port}${aliceMedia}`);
    record(
      "3d. A different user cannot access the source or its media",
      bobRead.response.status === 404 && bobMedia.status !== 200 && bobAnon.status !== 200,
      `bob source status=${bobRead.response.status} bob media status=${bobMedia.status} signed media without owner check status=${bobAnon.status}`,
    );

    const bare = await uploadLecture(alice, { video, title: "No captions" });
    const bareStatus = await waitStatus(alice, bare, ["needs_transcript", "failed"]).catch(async () => {
      const { body } = await json(alice, `/api/sources/${bare}`);
      return body;
    });
    record(
      "3e. Video without captions explains missing transcription and keeps the upload",
      bareStatus.source.job.status === "needs_transcript" && /transcription is not configured/i.test(bareStatus.source.job.error || ""),
      JSON.stringify(bareStatus.source.job, null, 2),
    );

    const failed = results.filter((item) => !item.ok);
    console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exitCode = 1;
  } catch (err) {
    console.error(err);
    console.error(serverLog);
    process.exitCode = 1;
  } finally {
    server.kill("SIGTERM");
  }
}

await main();
