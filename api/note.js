import { buildNote } from "../lib/pipeline.mjs";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return request.json();
  }
  const text = await request.text();
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error("Send JSON with a transcript, or Automated mode with a YouTube link.");
    err.status = 400;
    throw err;
  }
}

export async function POST(request) {
  try {
    const body = await readBody(request);
    const result = await buildNote({
      mode: body.mode || "manual",
      youtubeUrl: body.youtubeUrl,
      title: body.title || "",
      transcript: body.transcript,
      filename: body.filename || "",
      previousMarkdown: body.previousMarkdown || "",
      watched: body.watched || "",
      brain: body.brain || {},
      chatgptResult: body.chatgptResult || "",
      intent: body.intent || "",
    });
    return json(result);
  } catch (err) {
    const status = err.status || 500;
    console.error("note failed", err.message);
    return json(
      {
        error: err.message || "Could not write the note.",
        code: err.code || "",
        manual: err.code === "missing_transcript_key",
      },
      status,
    );
  }
}

export async function GET() {
  return json({ error: "POST a transcript, or Automated mode with a YouTube link." }, 405);
}
