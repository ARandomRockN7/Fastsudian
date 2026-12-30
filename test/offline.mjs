delete process.env.OPENAI_API_KEY;
delete process.env.TRANSCRIPTAPI_API_KEY;

const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url || input.href);
  if (url.origin === "https://www.youtube.com" && url.pathname === "/oembed") {
    const video = new URL(url.searchParams.get("url")).searchParams.get("v");
    if (video === "iG9CE55wbtY") {
      return Response.json({ title: "Do schools kill creativity? | Sir Ken Robinson | TED", author_name: "TED" });
    }
    return new Response(null, { status: 404 });
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return original(input, init);
  throw new Error(`Unexpected fetch blocked in offline test: ${url.href}`);
};
