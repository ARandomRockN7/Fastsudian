import { fallbackFields, renderFromTemplate } from "./template.mjs";
import { DEFAULT_NOTE_TEMPLATE } from "./brain.mjs";

export { claimSupported, filterStructuredNotes } from "./claims.mjs";

export function transcriptNote({ meta, cues, previousMarkdown, openaiMissing, template, styleGuide }) {
  return renderFromTemplate({
    template: template || DEFAULT_NOTE_TEMPLATE,
    meta,
    fields: fallbackFields(cues, styleGuide),
    cues,
    previousMarkdown,
    openaiMissing,
    fallback: true,
  });
}

export function structuredNote({
  meta,
  cues,
  notes,
  dropped,
  previousMarkdown,
  template,
  openaiMissing = false,
}) {
  return renderFromTemplate({
    template: template || DEFAULT_NOTE_TEMPLATE,
    meta,
    fields: {
      summary: notes.summary || "",
      key_ideas: notes.key_ideas || [],
      definitions: notes.definitions || [],
      walkthrough: notes.walkthrough || [],
      questions: notes.questions || [],
      links: notes.links || [],
    },
    cues,
    previousMarkdown,
    openaiMissing,
    fallback: false,
    dropped: dropped || [],
  });
}
