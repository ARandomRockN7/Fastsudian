import { SAMPLE_CHATGPT_RESULT, defaultBrain } from "../lib/brain.mjs";

export async function GET() {
  return Response.json(
    {
      ...defaultBrain(),
      sampleChatgptResult: SAMPLE_CHATGPT_RESULT,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
