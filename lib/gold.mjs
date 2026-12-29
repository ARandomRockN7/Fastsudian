export const GOLD_ACTIVE_LIMIT = 5;

const GOLD_BLOCK = /(?=^(?:Active|Inactive) example \d+:)/m;

function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

export function goldBlocks(text) {
  return normalizeNewlines(text)
    .split(GOLD_BLOCK)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function formatGold(blocks) {
  return (blocks || [])
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join("\n\n");
}

export function goldExampleLabel(block) {
  return (String(block || "").match(/^(?:Active|Inactive) example \d+:\s*(.*)$/m) || [])[1] || "Gold example";
}

export function goldExampleSummary(block) {
  const match = String(block || "").match(/^## (?:Summary|Overview)[ \t]*\n([\s\S]*?)(?=^## |\Z)/m);
  return match ? match[1].replace(/\s+/g, " ").trim() : "";
}

export function nextGoldIndex(active, log) {
  const numbers = [...goldBlocks(active), ...goldBlocks(log)]
    .map((block) => Number((block.match(/example (\d+):/) || [])[1]))
    .filter((value) => Number.isFinite(value));
  return (numbers.length ? Math.max(...numbers) : 0) + 1;
}

export function capActiveGold(active, log = "") {
  const parts = goldBlocks(active);
  const inactive = goldBlocks(log);
  while (parts.length > GOLD_ACTIVE_LIMIT) inactive.push(parts.shift());
  return {
    goldExamples: formatGold(parts),
    goldLog: formatGold(inactive),
  };
}

export function addGoldExample(brain, block) {
  const gold = `${String(brain?.goldExamples || "").trim()}\n\n${String(block || "").trim()}`.trim();
  return capActiveGold(gold, brain?.goldLog);
}

export function swapGoldFromLog(brain, index) {
  const inactive = goldBlocks(brain?.goldLog);
  const chosen = inactive[index];
  if (!chosen) {
    return {
      goldExamples: formatGold(goldBlocks(brain?.goldExamples)),
      goldLog: formatGold(inactive),
    };
  }
  inactive.splice(index, 1);
  const active = goldBlocks(brain?.goldExamples);
  if (active.length >= GOLD_ACTIVE_LIMIT) inactive.push(active.shift());
  active.push(chosen);
  return {
    goldExamples: formatGold(active),
    goldLog: formatGold(inactive),
  };
}
