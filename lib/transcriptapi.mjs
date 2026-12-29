const TRANSCRIPT_ENDPOINT = "https://transcriptapi.com/api/v2/youtube/transcript";

export function transcriptApiConfigured() {
  return Boolean(String(process.env.TRANSCRIPTAPI_API_KEY || "").trim());
}

export function missingTranscriptApiMessage() {
  return "Automated needs TRANSCRIPTAPI_API_KEY, and no key is configured. Use Manual and paste the transcript. youtubetotranscript.com is a free copy-paste site with no public API. TranscriptAPI needs an account and a Bearer key.";
}

function cueId(sourceId, index) {
  return `${sourceId}:cue:${String(index + 1).padStart(3, "0")}`;
}

export function segmentsToCues(segments, sourceId) {
  const cues = [];
  for (const segment of segments || []) {
    const text = String(segment.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const start = Number(segment.start) || 0;
    const duration = Number(segment.duration);
    const end = Number.isFinite(duration) ? start + duration : start + 2;
    cues.push({
      id: cueId(sourceId, cues.length),
      index: cues.length,
      start,
      end,
      text,
    });
  }
  if (!cues.length) {
    const err = new Error("TranscriptAPI returned no transcript lines.");
    err.status = 502;
    throw err;
  }
  return { format: "transcriptapi", cues };
}

export async function fetchTranscriptApi(videoUrl) {
  if (!transcriptApiConfigured()) {
    const err = new Error(missingTranscriptApiMessage());
    err.status = 400;
    err.code = "missing_transcript_key";
    throw err;
  }
  const endpoint = new URL(TRANSCRIPT_ENDPOINT);
  endpoint.searchParams.set("video_url", videoUrl);
  endpoint.searchParams.set("format", "json");
  endpoint.searchParams.set("include_timestamp", "true");
  endpoint.searchParams.set("send_metadata", "true");
  const response = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${process.env.TRANSCRIPTAPI_API_KEY}`,
      Accept: "application/json",
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.detail;
    const message =
      (detail && (detail.message || detail.code)) ||
      data.error ||
      `TranscriptAPI request failed (${response.status}).`;
    const err = new Error(String(message).trim());
    err.status = response.status === 401 ? 401 : 502;
    throw err;
  }
  return data;
}
