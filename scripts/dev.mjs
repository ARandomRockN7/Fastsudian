import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GET as healthGet } from "../api/health.js";
import { GET as oembedGet } from "../api/oembed.js";
import { POST as notePost, GET as noteGet } from "../api/note.js";
import { POST as promptPost, GET as promptGet } from "../api/prompt.js";
import { GET as brainGet } from "../api/brain.js";

const root = path.dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const port = Number(process.env.PORT || 8787);

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

async function sendWeb(res, response) {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === "/api/health") {
      await sendWeb(res, await healthGet());
      return;
    }
    if (url.pathname === "/api/oembed") {
      await sendWeb(res, await oembedGet(new Request(url, { method: req.method })));
      return;
    }
    if (url.pathname === "/api/brain") {
      await sendWeb(res, await brainGet());
      return;
    }
    if (url.pathname === "/api/prompt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      await sendWeb(res, req.method === "POST" ? await promptPost(request) : await promptGet());
      return;
    }
    if (url.pathname === "/api/note") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      await sendWeb(res, req.method === "POST" ? await notePost(request) : await noteGet());
      return;
    }
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    const safe = path.normalize(file).replace(/^(\.\.[/\\])+/, "");
    const full = path.join(root, safe);
    if (!full.startsWith(root)) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }
    const data = await readFile(full);
    res.setHeader("Content-Type", types[path.extname(full)] || "application/octet-stream");
    res.end(data);
  } catch (err) {
    res.statusCode = err.code === "ENOENT" ? 404 : 500;
    res.end(err.code === "ENOENT" ? "Not found" : "Server error");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Fastsudian listening on http://127.0.0.1:${port}`);
});
