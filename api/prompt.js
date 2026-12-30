import { compileNotePrompt } from "../lib/pipeline.mjs";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const result = await compileNotePrompt({
      mode: body.mode || "manual",
      youtubeUrl: body.youtubeUrl,
      title: body.title || "",
      transcript: body.transcript,
      filename: body.filename || "",
      brain: body.brain || {},
    });
    return json(result);
  } catch (err) {
    return json({ error: err.message || "Could not compile the prompt." }, err.status || 500);
  }
}

export async function GET() {
  return json({ error: "POST a transcript to compile the ChatGPT prompt." }, 405);
}
