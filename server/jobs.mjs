import { readFile } from "node:fs/promises";
import path from "node:path";
import { probeMedia, selectFrames } from "./frames.mjs";
import { buildSections, renderNote } from "./notes.mjs";
import { parseTranscript } from "./transcript.mjs";
import { pathExists, readJson, writeJson, writeFileAtomic } from "./util.mjs";

export function createJobs({ dataDir, config }) {
  const queue = [];
  let running = false;

  function sourceDir(userId, sourceId) {
    return path.join(dataDir, "users", userId, "sources", sourceId);
  }

  async function loadSource(userId, sourceId) {
    return readJson(path.join(sourceDir(userId, sourceId), "source.json"));
  }

  async function saveSource(userId, source) {
    await writeJson(path.join(sourceDir(userId, source.id), "source.json"), source);
  }

  async function setJob(userId, source, patch) {
    source.job = { ...source.job, ...patch, updatedAt: new Date().toISOString() };
    await saveSource(userId, source);
  }

  async function transcribeIfNeeded(source, mediaPath) {
    if (source.cues?.length) {
      return { usedProvider: false, cost: null };
    }
    if (!config.transcriptionProvider || !config.transcriptionApiKey) {
      const err = new Error(
        "No transcript was supplied, and cloud transcription is not configured. Add a WebVTT or SRT file, or set TRANSCRIPTION_PROVIDER and TRANSCRIPTION_API_KEY.",
      );
      err.code = "transcription_unconfigured";
      err.status = 422;
      throw err;
    }
    if (config.transcriptionProvider !== "openai") {
      const err = new Error(`Transcription provider ${config.transcriptionProvider} is not supported.`);
      err.status = 422;
      throw err;
    }
    const bytes = await readFile(mediaPath);
    const form = new FormData();
    form.set("model", config.transcriptionModel || "whisper-1");
    form.set("response_format", "verbose_json");
    form.set("timestamp_granularities[]", "segment");
    form.set("file", new Blob([bytes]), source.mediaFile || "audio.mp4");
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${config.transcriptionApiKey}` },
      body: form,
    });
    if (!response.ok) {
      const err = new Error(`Transcription provider returned ${response.status}.`);
      err.status = 502;
      throw err;
    }
    const payload = await response.json();
    const segments = Array.isArray(payload.segments) ? payload.segments : [];
    source.cues = segments.map((segment, index) => ({
      id: `${source.id}:cue:${String(index + 1).padStart(3, "0")}`,
      index,
      start: Number(segment.start) || 0,
      end: Number(segment.end) || 0,
      text: String(segment.text || "").trim(),
    }));
    source.transcriptOrigin = "provider";
    return { usedProvider: true, cost: payload.usage || null };
  }

  async function runJob(userId, sourceId) {
    const started = Date.now();
    let source = await loadSource(userId, sourceId);
    if (!source) return;
    const dir = sourceDir(userId, sourceId);
    try {
      await setJob(userId, source, { status: "running", stage: source.job?.checkpoint || "start", error: null });

      if (!source.job?.checkpoint || source.job.checkpoint === "start") {
        if (source.mediaFile) {
          const mediaPath = path.join(dir, source.mediaFile);
          source.probe = await probeMedia(config.ffprobe, mediaPath);
        } else {
          source.probe = { duration: 0, hasVideo: false, hasAudio: false };
        }
        await setJob(userId, source, { checkpoint: "probed", stage: "probed" });
      }

      source = await loadSource(userId, sourceId);
      if (source.job.checkpoint === "probed") {
        if (source.transcriptFile && !(source.cues || []).length) {
          const text = await readFile(path.join(dir, source.transcriptFile), "utf8");
          const parsed = parseTranscript(text, source.id, source.transcriptFile);
          source.cues = parsed.cues;
          source.transcriptFormat = parsed.format;
          source.transcriptOrigin = "upload";
        }
        const mediaPath = source.mediaFile ? path.join(dir, source.mediaFile) : null;
        const transcription = await transcribeIfNeeded(source, mediaPath);
        source.transcription = transcription;
        if (!(source.cues || []).length) {
          const err = new Error("The transcript contained no timed cues.");
          err.status = 400;
          throw err;
        }
        await setJob(userId, source, { checkpoint: "transcribed", stage: "transcribed" });
      }

      source = await loadSource(userId, sourceId);
      if (source.job.checkpoint === "transcribed") {
        if (source.probe?.hasVideo && source.mediaFile) {
          const selected = await selectFrames({
            ffmpeg: config.ffmpeg,
            tesseract: config.tesseract,
            videoPath: path.join(dir, source.mediaFile),
            sourceId: source.id,
            framesDir: path.join(dir, "frames"),
            duration: source.probe.duration,
          });
          source.frames = selected.frames;
          source.ignoredLocalChanges = selected.ignoredLocalChanges;
        } else {
          source.frames = [];
          source.ignoredLocalChanges = 0;
        }
        await setJob(userId, source, { checkpoint: "frames", stage: "frames" });
        source = await loadSource(userId, sourceId);
        if (config.allowTestHooks && source.job.holdAfterFrames) {
          await setJob(userId, source, { status: "interrupted", stage: "frames" });
          return;
        }
      }

      source = await loadSource(userId, sourceId);
      if (source.job.checkpoint === "frames" || source.job.checkpoint === "transcribed") {
        if (!source.sections?.length) {
          source.sections = buildSections({ source, cues: source.cues, frames: source.frames || [] });
        }
        source.revision = source.revision || 1;
        const note = renderNote({
          source,
          cues: source.cues,
          frames: source.frames || [],
          sections: source.sections,
          revision: source.revision,
        });
        await writeFileAtomic(path.join(dir, "note.md"), note.markdown);
        source.unresolved = note.unresolved;
        source.metrics = {
          durationMs: Date.now() - started,
          transcriptionCost: source.transcription?.cost ?? null,
          retainedImages: (source.frames || []).filter((frame) => frame.kept).length,
          unresolvedQuestions: note.unresolved.length,
          missingLinks: 0,
          ignoredLocalChanges: source.ignoredLocalChanges || 0,
        };
        await setJob(userId, source, {
          checkpoint: "done",
          stage: "done",
          status: "ready",
          finishedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      source = (await loadSource(userId, sourceId)) || source;
      await setJob(userId, source, {
        status: err.code === "transcription_unconfigured" ? "needs_transcript" : "failed",
        error: err.message,
        stage: source.job?.stage || "failed",
      });
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const next = queue.shift();
      await runJob(next.userId, next.sourceId);
    }
    running = false;
  }

  return {
    enqueue(userId, sourceId) {
      if (!queue.some((item) => item.userId === userId && item.sourceId === sourceId)) {
        queue.push({ userId, sourceId });
      }
      pump();
    },
    async resumeIncomplete() {
      const usersDir = path.join(dataDir, "users");
      if (!(await pathExists(usersDir))) return;
      const { readdir } = await import("node:fs/promises");
      const users = await readdir(usersDir);
      for (const userId of users) {
        const sourcesDir = path.join(usersDir, userId, "sources");
        if (!(await pathExists(sourcesDir))) continue;
        const sources = await readdir(sourcesDir);
        for (const sourceId of sources) {
          const source = await readJson(path.join(sourcesDir, sourceId, "source.json"));
          if (source?.job && ["queued", "running", "interrupted"].includes(source.job.status)) {
            this.enqueue(userId, sourceId);
          }
        }
      }
    },
  };
}
