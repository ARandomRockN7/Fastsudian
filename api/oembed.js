import { fetchOembed, parseYoutubeUrl } from "../lib/youtube.mjs";

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const youtubeUrl = url.searchParams.get("url") || "";
    const parsed = parseYoutubeUrl(youtubeUrl);
    const oembed = await fetchOembed(parsed.watchUrl);
    return Response.json(
      {
        videoId: parsed.videoId,
        watchUrl: parsed.watchUrl,
        title: oembed.title,
        channel: oembed.channel,
        ok: oembed.ok,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return Response.json({ error: err.message || "Could not read that YouTube link." }, { status: err.status || 500 });
  }
}
