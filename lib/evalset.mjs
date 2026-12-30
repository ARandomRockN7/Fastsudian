export const DEFAULT_EVAL_SET = [
  {
    id: "classroom-talk",
    title: "Classroom talk",
    youtubeUrl: "",
    transcript: [
      "0:02",
      "Today we will look at how plants move water from the roots to the leaves.",
      "0:08",
      "Xylem is the tissue that carries that water upward.",
      "0:14",
      "The pull starts when water evaporates from the leaf surface.",
      "0:20",
      "If the soil is dry, the plant closes its stomata and the pull slows down.",
    ].join("\n"),
  },
  {
    id: "library-talk",
    title: "Library talk",
    youtubeUrl: "",
    transcript: [
      "0:03",
      "A library catalog is useful only if the subject headings stay consistent.",
      "0:09",
      "When two books share a heading, a reader can find both from one search.",
      "0:16",
      "If the heading is too broad, the search returns too many unrelated books.",
      "0:22",
      "The practical habit is to write the heading you would actually search for later.",
    ].join("\n"),
  },
];

export function normalizeEvalItem(item = {}) {
  const transcript = String(item.transcript || "").trim();
  if (!transcript) return null;
  return {
    id: String(item.id || `eval-${Date.now()}`),
    title: String(item.title || "Held-out transcript").trim() || "Held-out transcript",
    youtubeUrl: String(item.youtubeUrl || "").trim(),
    transcript,
  };
}

export function defaultEvalSet() {
  return DEFAULT_EVAL_SET.map((item) => ({ ...item }));
}
