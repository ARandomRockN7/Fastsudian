import { normalizeBrain } from "./brain.mjs";

export const AB_CHOICE = "summary-length";

function withSummaryRule(brain, sentences) {
  const current = normalizeBrain(brain);
  const rule = `The summary is ${sentences} sentence${sentences === 1 ? "" : "s"}.`;
  return {
    ...current,
    styleGuide: `${current.styleGuide.trim()}\n${rule}`,
  };
}

export function brainsForAb(brain) {
  return {
    choice: AB_CHOICE,
    a: {
      id: "A",
      label: "Shorter summary",
      rule: "The summary is 1 sentence.",
      brain: withSummaryRule(brain, 1),
    },
    b: {
      id: "B",
      label: "Longer summary",
      rule: "The summary is 4 sentences.",
      brain: withSummaryRule(brain, 4),
    },
  };
}

export function preferenceEntry({ choice = AB_CHOICE, winner, loser, winnerMarkdown, loserMarkdown }) {
  return {
    savedAt: new Date().toISOString(),
    choice,
    winner,
    loser,
    winnerMarkdown: String(winnerMarkdown || ""),
    loserMarkdown: String(loserMarkdown || ""),
  };
}
