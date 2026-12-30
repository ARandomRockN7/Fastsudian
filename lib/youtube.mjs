const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function parseYoutubeUrl(input, { required = true } = {}) {
  const raw = String(input || "").trim();
  if (!raw) {
    if (!required) return { videoId: "", watchUrl: "" };
    const err = new Error("Paste a YouTube link.");
    err.status = 400;
    throw err;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    const err = new Error("That does not look like a YouTube link.");
    err.status = 400;
    throw err;
  }
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    const err = new Error("Only YouTube links are accepted.");
    err.status = 400;
    throw err;
  }
  let videoId = "";
  if (host === "youtu.be" || host === "www.youtu.be") {
    videoId = url.pathname.split("/").filter(Boolean)[0] || "";
  } else if (url.pathname.startsWith("/shorts/") || url.pathname.startsWith("/embed/") || url.pathname.startsWith("/live/")) {
    videoId = url.pathname.split("/").filter(Boolean)[1] || "";
  } else {
    videoId = url.searchParams.get("v") || "";
  }
  videoId = videoId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    const err = new Error("Could not read a YouTube video id from that link.");
    err.status = 400;
    throw err;
  }
  return {
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function timestampLink(videoId, seconds) {
  const t = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!videoId) return "";
  return `https://www.youtube.com/watch?v=${videoId}&t=${t}s`;
}

export async function fetchOembed(watchUrl) {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
  const response = await fetch(endpoint, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    return { title: "", channel: "", ok: false, status: response.status };
  }
  const data = await response.json();
  return {
    title: String(data.title || "").trim(),
    channel: String(data.author_name || "").trim(),
    ok: true,
    status: response.status,
  };
}
