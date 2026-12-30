const MODEL = "gpt-6-luna";

const CHUNK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["sections"],
  properties: {
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start_seconds", "heading", "claims", "cue_ids"],
        properties: {
          start_seconds: { type: "number" },
          heading: { type: "string" },
          claims: { type: "array", items: { type: "string" } },
          cue_ids: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

const NOTE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "key_ideas", "definitions", "walkthrough", "questions"],
  properties: {
    summary: { type: "string" },
    key_ideas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["claim", "start_seconds", "quote"],
        properties: {
          claim: { type: "string" },
          start_seconds: { type: "number" },
          quote: { type: "string" },
        },
      },
    },
    definitions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["term", "definition", "start_seconds", "quote"],
        properties: {
          term: { type: "string" },
          definition: { type: "string" },
          start_seconds: { type: "number" },
          quote: { type: "string" },
        },
      },
    },
    walkthrough: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "start_seconds", "body", "quote"],
        properties: {
          heading: { type: "string" },
          start_seconds: { type: "number" },
          body: { type: "string" },
          quote: { type: "string" },
        },
      },
    },
    questions: { type: "array", items: { type: "string" } },
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunkCues(cues, windowSeconds = 12 * 60, overlapSeconds = 30) {
  if (!cues.length) return [];
  const end = cues[cues.length - 1].end || cues[cues.length - 1].start;
  if (end <= windowSeconds) return [{ start: cues[0].start, end, cues }];
  const chunks = [];
  let start = cues[0].start;
  while (start < end) {
    const chunkEnd = start + windowSeconds;
    const slice = cues.filter((cue) => cue.end > start && cue.start < chunkEnd + overlapSeconds);
    if (slice.length) chunks.push({ start, end: Math.min(end, chunkEnd), cues: slice });
    start += windowSeconds;
  }
  return chunks;
}

function cueBlock(cues) {
  return cues.map((cue) => `[${cue.id} | ${cue.start.toFixed(1)}s] ${cue.text}`).join("\n");
}

async function responsesJson({ apiKey, schemaName, schema, instructions, input }) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        instructions,
        input,
        text: {
          format: {
            type: "json_schema",
            name: schemaName,
            schema,
            strict: true,
          },
        },
      }),
    });
    if (response.status === 429 || response.status === 503) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) ? retryAfter * 1000 : 500 * 2 ** attempt;
      await sleep(wait);
      lastError = new Error(`OpenAI temporary error ${response.status}`);
      continue;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error?.message || `OpenAI request failed (${response.status})`);
      err.status = response.status === 401 ? 401 : 502;
      throw err;
    }
    const text = data.output_text
      || data.output?.flatMap((item) => item.content || []).map((part) => part.text || "").join("")
      || "";
    try {
      return JSON.parse(text);
    } catch {
      const err = new Error("OpenAI returned notes that were not valid JSON.");
      err.status = 502;
      throw err;
    }
  }
  const err = lastError || new Error("OpenAI request failed after retries.");
  err.status = 502;
  throw err;
}

export function openaiConfigured() {
  return Boolean(String(process.env.OPENAI_API_KEY || "").trim());
}

export async function generateStructuredNotes({ apiKey, title, videoId, cues, brainPrompt }) {
  const chunks = chunkCues(cues);
  const chunkNotes = [];
  const brain = String(brainPrompt || "").trim();
  for (const chunk of chunks) {
    const parsed = await responsesJson({
      apiKey,
      schemaName: "chunk_notes",
      schema: CHUNK_SCHEMA,
      instructions: brain
        ? `${brain}\n\nWrite study-note sections from this transcript chunk only. Use timestamps and cue ids that appear in the chunk. Do not invent quotations.`
        : "Write study-note sections from this transcript chunk only. Use timestamps and cue ids that appear in the chunk. Do not invent quotations.",
      input: `Title: ${title}\nVideo: ${videoId}\nWindow: ${chunk.start}-${chunk.end}s\n\n${cueBlock(chunk.cues)}`,
    });
    chunkNotes.push({ window: { start: chunk.start, end: chunk.end }, sections: parsed.sections || [] });
  }

  return responsesJson({
    apiKey,
    schemaName: "study_notes",
    schema: NOTE_SCHEMA,
    instructions: brain
      ? `${brain}\n\nMerge the chunk notes into one outline. Keep timestamps from the chunk notes. Quote only words that appear in those notes. Do not add claims that the chunk notes do not support. Return the JSON schema fields.`
      : "Merge the chunk notes into one outline. Keep timestamps from the chunk notes. Quote only words that appear in those notes. Do not add claims that the chunk notes do not support.",
    input: JSON.stringify({ title, videoId, chunkNotes }, null, 2),
  });
}
