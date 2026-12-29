import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureDir, formatTimestamp } from "./util.mjs";

const SAMPLE_FPS = 2;
const SAMPLE_W = 320;
const SAMPLE_H = 180;

function run(command, args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      const out = Buffer.concat(stdout);
      const err = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) {
        const error = new Error(`${command} failed (${code}): ${err.slice(-500)}`);
        error.status = 500;
        reject(error);
        return;
      }
      resolve({ stdout: out, stderr: err });
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

export async function probeMedia(ffprobe, file) {
  const { stdout } = await run(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=codec_type,width,height,avg_frame_rate",
    "-of",
    "json",
    file,
  ]);
  const info = JSON.parse(stdout.toString("utf8"));
  const video = (info.streams || []).find((stream) => stream.codec_type === "video");
  const audio = (info.streams || []).find((stream) => stream.codec_type === "audio");
  return {
    duration: Number(info.format?.duration || 0),
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    width: video?.width || 0,
    height: video?.height || 0,
  };
}

function frameStats(prev, cur) {
  let changed = 0;
  let minX = SAMPLE_W;
  let minY = SAMPLE_H;
  let maxX = -1;
  let maxY = -1;
  let sharp = 0;
  for (let y = 1; y < SAMPLE_H - 1; y += 1) {
    for (let x = 1; x < SAMPLE_W - 1; x += 1) {
      const i = (y * SAMPLE_W + x) * 3;
      const lum = cur[i] * 0.299 + cur[i + 1] * 0.587 + cur[i + 2] * 0.114;
      const right = cur[i + 3] * 0.299 + cur[i + 4] * 0.587 + cur[i + 5] * 0.114;
      const down = cur[i + SAMPLE_W * 3] * 0.299 + cur[i + SAMPLE_W * 3 + 1] * 0.587 + cur[i + SAMPLE_W * 3 + 2] * 0.114;
      sharp += (lum - right) ** 2 + (lum - down) ** 2;
      if (!prev) continue;
      const delta =
        Math.abs(cur[i] - prev[i]) + Math.abs(cur[i + 1] - prev[i + 1]) + Math.abs(cur[i + 2] - prev[i + 2]);
      if (delta > 40) {
        changed += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const pixels = (SAMPLE_W - 2) * (SAMPLE_H - 2);
  const bboxArea =
    maxX >= 0 ? ((maxX - minX + 1) * (maxY - minY + 1)) / (SAMPLE_W * SAMPLE_H) : 0;
  return {
    changedFraction: changed / pixels,
    bboxArea,
    sharpness: sharp / pixels,
  };
}

function classifyChange(stats) {
  if (stats.changedFraction < 0.012 && stats.bboxArea < 0.04) return "ignore";
  if (stats.changedFraction >= 0.04 || stats.bboxArea >= 0.15) return "scene";
  if (stats.bboxArea < 0.05 && stats.changedFraction < 0.03) return "ignore";
  return "scene";
}

async function sampleFrames(ffmpeg, videoPath, onFrame) {
  const frameBytes = SAMPLE_W * SAMPLE_H * 3;
  await new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      [
        "-v",
        "error",
        "-i",
        videoPath,
        "-vf",
        `fps=${SAMPLE_FPS},scale=${SAMPLE_W}:${SAMPLE_H}`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let pending = Buffer.alloc(0);
    let index = 0;
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.stdout.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= frameBytes) {
        const frame = Buffer.from(pending.subarray(0, frameBytes));
        pending = pending.subarray(frameBytes);
        onFrame(frame, index / SAMPLE_FPS);
        index += 1;
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`ffmpeg frame sample failed: ${stderr.slice(-400)}`));
      else resolve();
    });
  });
}

export async function extractFramePng(ffmpeg, videoPath, seconds, dest) {
  await ensureDir(path.dirname(dest));
  await run(ffmpeg, [
    "-v",
    "error",
    "-y",
    "-ss",
    String(Math.max(0, seconds)),
    "-i",
    videoPath,
    "-frames:v",
    "1",
    dest,
  ]);
}

export async function readFrameText(tesseract, imagePath, workPng) {
  try {
    await run("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      imagePath,
      "-vf",
      "scale=iw*2:ih*2:flags=lanczos,format=gray",
      "-frames:v",
      "1",
      workPng,
    ]);
    const { stdout } = await run(tesseract, [workPng, "stdout", "--psm", "6"]);
    return stdout.toString("utf8").replace(/[ \t]+\n/g, "\n").trim();
  } catch {
    return "";
  }
}

export async function selectFrames({ ffmpeg, tesseract, videoPath, sourceId, framesDir, duration }) {
  await ensureDir(framesDir);
  const samples = [];
  let previous = null;
  await sampleFrames(ffmpeg, videoPath, (frame, time) => {
    const stats = frameStats(previous, frame);
    samples.push({ time, stats, frame });
    previous = frame;
  });
  if (!samples.length) {
    return { frames: [], ignoredLocalChanges: 0, samples: 0 };
  }

  const segments = [];
  let current = {
    start: samples[0].time,
    end: samples[0].time,
    samples: [samples[0]],
    reason: "opening frame of the lecture",
  };
  let ignoredLocalChanges = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i];
    const kind = classifyChange(sample.stats);
    if (kind === "scene") {
      current.end = sample.time;
      segments.push(current);
      current = {
        start: sample.time,
        end: sample.time,
        samples: [sample],
        reason: "visual change large enough to alter the explanation",
      };
    } else {
      if (kind === "ignore" && sample.stats.changedFraction > 0) ignoredLocalChanges += 1;
      current.samples.push(sample);
      current.end = sample.time + 1 / SAMPLE_FPS;
    }
  }
  current.end = duration || current.end + 1 / SAMPLE_FPS;
  segments.push(current);
  for (let i = 0; i < segments.length - 1; i += 1) {
    segments[i].end = segments[i + 1].start;
  }

  const frames = [];
  for (const segment of segments) {
    const stable = segment.samples.filter((sample, index) => index === 0 || sample.stats.changedFraction === 0);
    const pool = stable.length ? stable : segment.samples;
    const midpoint = (segment.start + segment.end) / 2;
    const ranked = [...pool].sort((a, b) => {
      const sharp = b.stats.sharpness - a.stats.sharpness;
      if (Math.abs(sharp) > 1) return sharp;
      return Math.abs(a.time - midpoint) - Math.abs(b.time - midpoint);
    });
    const chosen = ranked[0];
    const stamp = formatTimestamp(chosen.time).replace(/[:.]/g, "");
    const filename = `frame-${sourceId}-${stamp}.png`;
    const imagePath = path.join(framesDir, filename);
    await extractFramePng(ffmpeg, videoPath, chosen.time, imagePath);
    const ocrPath = path.join(framesDir, `${filename}.ocr.png`);
    const visualText = await readFrameText(tesseract, imagePath, ocrPath);
    frames.push({
      id: `${sourceId}:frame:${stamp}`,
      timestamp: chosen.time,
      segmentStart: segment.start,
      segmentEnd: Math.max(segment.end, chosen.time),
      reason: segment.reason,
      filename,
      imagePath: `attachments/${filename}`,
      visualText,
      kept: true,
      origin: "selected",
      sharpness: chosen.stats.sharpness,
    });
  }
  return { frames, ignoredLocalChanges, samples: samples.length };
}

export async function captureManualFrame({ ffmpeg, tesseract, videoPath, sourceId, framesDir, seconds }) {
  const stamp = formatTimestamp(seconds).replace(/[:.]/g, "");
  const filename = `frame-${sourceId}-manual-${stamp}.png`;
  const imagePath = path.join(framesDir, filename);
  await extractFramePng(ffmpeg, videoPath, seconds, imagePath);
  const visualText = await readFrameText(tesseract, imagePath, path.join(framesDir, `${filename}.ocr.png`));
  return {
    id: `${sourceId}:frame:manual:${stamp}`,
    timestamp: seconds,
    segmentStart: seconds,
    segmentEnd: seconds,
    reason: "captured manually during review",
    filename,
    imagePath: `attachments/${filename}`,
    visualText,
    kept: true,
    origin: "manual",
  };
}

export function isSupportedImage(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return "png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  return null;
}

export async function writeReplacement(framesDir, filename, buffer) {
  await ensureDir(framesDir);
  const dest = path.join(framesDir, filename);
  await writeFile(dest, buffer);
  return dest;
}
