export async function GET() {
  return Response.json({
    ok: true,
    app: "Fastsudian",
    openai: Boolean(String(process.env.OPENAI_API_KEY || "").trim()),
    transcriptApi: Boolean(String(process.env.TRANSCRIPTAPI_API_KEY || "").trim()),
    storage: "download",
  });
}
