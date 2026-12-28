import { readFile } from "node:fs/promises";
import path from "node:path";
import { cuesToVtt } from "./transcript.mjs";
import { renderGlossary, renderNote, renderQuestions, renderSourceIndex } from "./notes.mjs";
import { slugify } from "./util.mjs";
import { buildZip } from "./zip.mjs";

export async function buildExportFiles(sourceDir, source) {
  const note = renderNote({
    source,
    cues: source.cues,
    frames: source.frames,
    sections: source.sections,
    revision: source.revision,
  });
  const base = slugify(source.title || "lecture-notes");
  const files = [];
  files.push({ name: `${base}.md`, data: note.markdown });
  files.push({ name: "attachments/transcript.vtt", data: cuesToVtt(source.cues) });
  files.push({ name: "attachments/glossary.md", data: renderGlossary(note.glossary, note.title) });
  files.push({
    name: "attachments/questions.md",
    data: renderQuestions({
      title: note.title,
      cues: source.cues,
      sections: source.sections,
      frames: source.frames,
    }),
  });
  files.push({
    name: "attachments/source-index.md",
    data: renderSourceIndex({ source, cues: source.cues, frames: source.frames }),
  });
  files.push({
    name: "attachments/unresolved.md",
    data:
      note.unresolved.length === 0
        ? "# Unresolved items\n\nNone.\n"
        : `# Unresolved items\n\n${note.unresolved.map((item) => `- ${item.text}`).join("\n")}\n`,
  });

  if (source.mediaFile) {
    const mediaPath = path.join(sourceDir, source.mediaFile);
    files.push({ name: `attachments/${source.mediaFile}`, data: await readFile(mediaPath) });
  }
  for (const frame of source.frames.filter((item) => item.kept)) {
    const image = await readFile(path.join(sourceDir, "frames", frame.filename));
    files.push({ name: frame.imagePath, data: image });
  }
  return { files, note, base };
}

export async function buildExportZip(sourceDir, source) {
  const packed = await buildExportFiles(sourceDir, source);
  return { zip: buildZip(packed.files), ...packed };
}

export function findBrokenLinks(files) {
  const names = new Set(files.map((file) => file.name));
  const missing = [];
  const linkPattern = /!?\[\[([^\]]+)\]\]|!?\[[^\]]*\]\(([^)]+)\)/g;
  for (const file of files) {
    if (!file.name.endsWith(".md")) continue;
    const text = Buffer.isBuffer(file.data) ? file.data.toString("utf8") : String(file.data);
    const dir = path.posix.dirname(file.name);
    let match;
    while ((match = linkPattern.exec(text))) {
      const raw = (match[1] || match[2] || "").split("#")[0].trim();
      if (!raw || raw.startsWith("http://") || raw.startsWith("https://")) continue;
      const resolved = path.posix.normalize(dir === "." ? raw : `${dir}/${raw}`);
      const fromRoot = path.posix.normalize(raw);
      const wiki = raw.endsWith(".md") ? raw : `${raw}.md`;
      const wikiResolved = path.posix.normalize(dir === "." ? wiki : `${dir}/${wiki}`);
      if (!names.has(resolved) && !names.has(fromRoot) && !names.has(raw) && !names.has(wiki) && !names.has(wikiResolved) && !names.has(`attachments/${wiki}`)) {
        missing.push({ from: file.name, target: raw });
      }
    }
  }
  return missing;
}
