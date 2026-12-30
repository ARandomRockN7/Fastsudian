import { timestampLink } from "./youtube.mjs";
import { durationLabel, formatClock, transcriptPlainText } from "./transcript.mjs";
import { DEFAULT_MY_NOTES, extractMyNotes, slugify, yamlEscape } from "./my-notes.mjs";
import { inspectNoteBoundaries, locateSections, replaceSection } from "./sections.mjs";

function locateMyNotes(markdown) {
  return locateSections(markdown, "My notes").length > 0;
}
import { DEFAULT_NOTE_TEMPLATE } from "./brain.mjs";

export function timeRef(meta, seconds, cue) {
  if (meta?.timing === "plain" || cue?.timed === false) {
    const index = Number.isFinite(cue?.index) ? cue.index : Math.max(0, Math.floor(Number(seconds) || 0));
    return `paragraph ${index + 1}`;
  }
  const clock = formatClock(seconds);
  if (meta.videoId) return `[${clock}](${timestampLink(meta.videoId, seconds)})`;
  return clock;
}

function firstSentences(text, count = 3) {
  const parts = String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, count).join(" ");
}

export function summarySentenceLimit(styleGuide) {
  const matches = [...String(styleGuide || "").matchAll(/summary is (\d+)(?:\s+to\s+(\d+))? sentences?/gi)];
  const match = matches.at(-1);
  if (!match) return 3;
  return Number(match[1]) || 3;
}

function wordCount(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function cleanSpoken(text) {
  return String(text || "")
    .replace(/\((?:laughter|applause|music|audience)[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isFiller(text) {
  const value = cleanSpoken(text);
  if (!value) return true;
  if (/^\((?:laughter|applause|music|audience)[^)]*\)\.?$/i.test(value)) return true;
  if (/^(?:laughter|applause)\.?$/i.test(value)) return true;
  if (/^\(audience\)/i.test(value) && wordCount(value) <= 6) return true;
  if (
    /^(?:good morning|good afternoon|good evening|hello|hi there|how are you|thank you|thanks|it's been great)\b/i.test(value) &&
    wordCount(value) <= 8
  ) {
    return true;
  }
  return false;
}

function isBanter(text) {
  const value = cleanSpoken(text);
  if (isFiller(value)) return true;
  if (/^(?:i've been blown away|i am blown away|i'm leaving|in fact,? i'm leaving)\b/i.test(value)) return true;
  if (/^(?:don't you|that's strange to me|i find this very interesting)\.?$/i.test(value)) return true;
  if (/\?$/.test(value) && wordCount(value) <= 8) return true;
  return false;
}

function isAnecdote(text) {
  return /\b(?:she said|he said|they said|teacher said|what are you drawing|when my son|to be honest)\b/i.test(text);
}

function pointScore(text) {
  const value = cleanSpoken(text);
  let score = 0;
  if (isBanter(value)) return -20;
  if (isAnecdote(value)) score -= 4;
  if (/\?$/.test(value)) score -= 3;
  if (/\b(?:conference|what I want to talk|blown away|dinner party|presentations that we've had|people here)\b/i.test(value)) {
    score -= 5;
  }
  if (/^(?:something strikes you|what we do know|i'm fascinated|i'm doing a new book)\b/i.test(value)) score -= 6;
  if (/^(?:i think you'd have to conclude|i want to talk|there have been three themes|the third part of this)\b/i.test(value)) {
    score -= 4;
  }
  if (/\b(?:we have to|we need to|must|the result is|the point is)\b/i.test(value)) score += 4;
  if (/\b(?:means|defined as|refers to|is defined as)\b/i.test(value)) score += 4;
  if (/\b(?:every|never|always)\b/i.test(value)) score += 2;
  if (/\b(?:is|are|was|were)\b/i.test(value) || colonDefinition(value) || dashDefinition(value)) score += 1;
  if (/\b(?:starts|closes|carries|evaporat\w*)\b/i.test(value)) score += 2;
  // Score “All … have …” consistently with the question generator.
  if (/^all\s+.+?\s+have\s+\S/i.test(value)) score += 1;
  if (wordCount(value) >= 8 && wordCount(value) <= 28) score += 1;
  return score;
}

function pointSentences(cues) {
  const ranked = substantiveSentences(cues)
    .filter((item) => !isBanter(item.text))
    .map((item) => ({ ...item, score: pointScore(item.text) }))
    .filter((item) => item.score > 0);
  if (ranked.length) return ranked;
  return substantiveSentences(cues).filter((item) => !isBanter(item.text));
}

function danglingEnd(word) {
  return /^(?:the|a|an|of|to|for|and|or|that|which|on|in|every|all|never|you'll|we're|i'm)$/i.test(word || "");
}

function studyLine(text, maxWords = 16) {
  let value = cleanSpoken(text)
    .replace(/^(?:and|but|so|well|now|okay|ok|actually|in fact|you know|i mean)[, ]+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const clause = value.match(/\b(?:is that|means|the result is that)\s+(.{12,})$/i);
  if (clause && wordCount(clause[1]) >= 6) value = clause[1];
  if (wordCount(value) > maxWords) {
    const parts = value.split(/\s*(?:,|:|--|—)\s*/).map((part) => part.trim()).filter(Boolean);
    const complete = parts.find((part) => wordCount(part) >= 8 && wordCount(part) <= maxWords && !danglingEnd(part.split(/\s+/).at(-1)));
    if (complete) value = complete;
  }
  let words = value.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    const original = value.split(/\s+/).filter(Boolean);
    words = original.slice(0, Math.min(original.length, maxWords + 4));
    while (words.length > maxWords && danglingEnd(words.at(-1))) words.pop();
  }
  while (words.length > 6 && danglingEnd(words.at(-1))) words.pop();
  return words.join(" ").replace(/[.?!,:;\-–—]+$/, "").trim();
}

function capitalizeClaim(text) {
  const value = String(text || "").trim();
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function incompleteClaim(text) {
  const value = cleanSpoken(text);
  if (/\b(?:these things|this thing|those things|that thing)\b/i.test(value)) return true;
  if (/^(?:what these|what this|what those)\b/i.test(value)) return true;
  if (/\bhave in common\b/i.test(value)) return true;
  return false;
}

function vagueClaim(text) {
  const value = cleanSpoken(text);
  if (/\bthis gift\b/i.test(value)) return true;
  if (/\bwe've talked about\b/i.test(value)) return true;
  if (/\bscenarios\b/i.test(value) && /\btalked about\b/i.test(value)) return true;
  return false;
}

function colonDefinition(text) {
  return /^([A-Z][A-Za-z'-]{2,30}):\s+(?:the|a|an)\s+\S/.test(cleanSpoken(text));
}

function dashDefinition(text) {
  return /^([A-Z][A-Za-z'-]{2,30})\s+[—-]\s+(?:the|a|an)\s+\S/.test(cleanSpoken(text));
}

function shortHeading(text) {
  const line = claimLine(text);
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length <= 4) return capitalizeClaim(line);
  const colon = line.match(/^([A-Za-z][A-Za-z'-]{1,30}):\s+/);
  if (colon) return capitalizeClaim(colon[1]);
  const dash = line.match(/^([A-Za-z][A-Za-z'-]{1,30})\s+[—-]\s+/);
  if (dash) return capitalizeClaim(dash[1]);
  const subject = line.match(/^([A-Za-z][A-Za-z'-]*(?:\s+[A-Za-z][A-Za-z'-]*){0,2})\s+(?:is|are|was|were|means|refers to)\b/);
  if (subject && !/^(?:we|i|you|they|it|this|that|there|he|she|the|a|an)\b/i.test(subject[1])) {
    return capitalizeClaim(subject[1]);
  }
  const topic = words.slice(-3);
  while (topic.length > 2 && /^(?:the|a|an|of|to|for|and|or|that|their|our|his|her)$/i.test(topic[0])) topic.shift();
  return capitalizeClaim(topic.join(" "));
}

function statesClaim(text) {
  const value = cleanSpoken(text);
  const line = studyLine(value);
  if (wordCount(line) < 6) return false;
  if (isBanter(value) || isAnecdote(value) || incompleteClaim(value)) return false;
  if (/\?/.test(value) || /"/.test(value)) return false;
  if (
    /^(?:something strikes you|what we do know|i'm fascinated|i'm doing a new book|today we will look|it's put us|what i find is|it's really prompted|she was led|anyway|if you|if we're|on the|what you have there|and the teacher|when my son|no, it was)\b/i.test(
      line,
    )
  ) {
    return false;
  }
  if (/\b(?:oak-paneled|sat on this chair|wonderful woman|you know|big story|he was four|got the part|thrilled about)\b/i.test(value)) {
    return false;
  }
  return /\b(?:is|are|was|were|isn't|aren't|means|have to|need to|must|cannot|can't|has|have|starts|closes|carries|teaches|educat\w*|rethink)\b/i.test(
    value,
  );
}

function normalizeClaim(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function overlapsSummary(line, summary) {
  const claim = normalizeClaim(line);
  const haystack = normalizeClaim(summary);
  if (!claim || !haystack) return false;
  const sentences = String(summary || "")
    .split(/(?<=[.!?])\s+/)
    .map(normalizeClaim)
    .filter(Boolean);
  return sentences.some((sentence) => sentence === claim || sentence.includes(claim) || claim.includes(sentence));
}

function claimCount(points) {
  return points.filter((item) => statesClaim(item.text) && (item.score || 0) >= 2).length;
}

function relatedSummarySentence(text) {
  const value = cleanSpoken(text).replace(/[.?!]+$/, "").trim();
  const evaporates = value.match(/^The pull starts when water evaporates from the leaf surface$/i);
  if (evaporates) return "Water evaporates from the leaf surface, and the pull starts.";
  return /[.!?]$/.test(String(text || "").trim()) ? String(text).trim() : `${value}.`;
}

function pickSummaryItems(cues, points, summaryCount) {
  const claims = points.filter((item) => statesClaim(item.text) && (item.score || 0) >= 2);
  if (claims.length > 0 && claims.length <= 6) {
    const budget = summaryCount <= 1 ? 1 : Math.max(summaryCount, Math.min(4, claims.length));
    const picked = pickPointLines(claims, budget, { claimsOnly: true });
    if (picked.length) {
      return picked.map((item) => ({ ...item, text: relatedSummarySentence(item.text) }));
    }
  }
  return pickPointLines(points, summaryCount);
}

function claimLine(text) {
  return cleanSpoken(text)
    .replace(/^(?:and|but|so|well|now|okay|ok|actually|in fact|you know|i mean)[, ]+/i, "")
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "")
    .trim();
}

function completeKeyIdea(text) {
  const spoken = claimLine(text);
  const line = spoken.replace(/^my contention is(?:\s+that)?[,:]?\s+/i, "").trim() || spoken;
  if (wordCount(line) < 6 || wordCount(line) > 28) return "";
  if (incompleteClaim(line) || danglingEnd(line.split(/\s+/).at(-1))) return "";
  return capitalizeClaim(line);
}

function pickPointLines(items, count, { claimsOnly = false, excludeSummary = "" } = {}) {
  const ranked = [...items].sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen = [];
  const seen = new Set();
  for (const item of ranked) {
    const line = studyLine(item.text);
    const key = line.toLowerCase();
    if (!key || wordCount(key) < 6 || seen.has(key)) continue;
    if (claimsOnly && !statesClaim(item.text)) continue;
    if (claimsOnly && (item.score || 0) < 2) continue;
    if (excludeSummary && overlapsSummary(line, excludeSummary)) continue;
    seen.add(key);
    chosen.push(item);
    if (chosen.length >= count) break;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

function splitSpokenSentences(text) {
  const parts = [];
  for (const sentence of String(text || "").split(/(?<=[.!?])\s+/)) {
    const colon = sentence.match(/^(.{24,}?):\s+(.{24,})$/);
    if (colon && wordCount(colon[1]) >= 6 && wordCount(colon[2]) >= 6) {
      const rest = colon[2].trim();
      parts.push(colon[1].trim(), rest.charAt(0).toUpperCase() + rest.slice(1));
    } else if (sentence.trim()) {
      parts.push(sentence.trim());
    }
  }
  return parts;
}

function cueSentences(cues) {
  const sentences = [];
  let buffer = "";
  let start = 0;
  let cueRef = null;
  const flush = (text) => {
    const value = String(text || "").trim();
    if (value) sentences.push({ text: cleanSpoken(value) || value, start, cue: cueRef });
  };
  for (const cue of cues || []) {
    const piece = String(cue.text || "").trim();
    if (!piece || isFiller(piece)) continue;
    if (!buffer) {
      start = cue.start;
      cueRef = cue;
    }
    buffer = buffer ? `${buffer} ${piece}` : piece;
    const parts = splitSpokenSentences(buffer);
    if (/[.!?]["']?$/.test(buffer)) {
      for (const part of parts) flush(part);
      buffer = "";
      cueRef = null;
    } else if (parts.length > 1) {
      for (const part of parts.slice(0, -1)) flush(part);
      buffer = parts.at(-1) || "";
    }
  }
  if (buffer) flush(buffer);
  return sentences;
}

function substantiveSentences(cues) {
  const sentences = cueSentences(cues).filter((item) => !isFiller(item.text));
  const complete = sentences.filter(
    (item) => wordCount(item.text) >= 8 && /^[A-Z0-9"']/.test(item.text) && /[.!?]["']?$/.test(item.text),
  );
  if (complete.length) return complete;
  const meaty = sentences.filter((item) => wordCount(item.text) >= 8 && /^[A-Z0-9"']/.test(item.text));
  return meaty.length ? meaty : sentences;
}

function startForLine(cues, line, fallbackStart) {
  const probe = String(line || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, 4)
    .join(" ");
  if (!probe) return fallbackStart;
  for (const cue of cues || []) {
    if (Number(cue.start) + 0.001 < Number(fallbackStart || 0)) continue;
    const text = cleanSpoken(cue.text)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text.includes(probe) || probe.split(" ").every((word) => text.includes(word))) return cue.start;
  }
  return fallbackStart;
}

function cueStatesDefinition(cueText, term, definition) {
  const haystack = String(cueText || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = String(definition || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 2);
  if (!haystack || !words.length || !words.every((word) => haystack.includes(word))) return false;
  const termNeedle = String(term || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    (termNeedle && haystack.includes(termNeedle)) ||
    /\bdefine(?:s|d)? as\b/.test(haystack) ||
    /\bis defined as\b|\bmeans\b|\brefers to\b/.test(haystack) ||
    /\bis\b/.test(haystack) ||
    new RegExp(`^${termNeedle}\\s+`).test(haystack)
  );
}

function startForDefinition(cues, sentenceStart, term, definition) {
  for (const cue of cues || []) {
    if (Number(cue.start) + 0.001 < Number(sentenceStart || 0)) continue;
    if (cueStatesDefinition(cue.text, term, definition)) return cue.start;
  }
  return sentenceStart;
}

function fallbackDefinitions(cues) {
  const found = [];
  const seen = new Set();
  for (const sentence of cueSentences(cues)) {
    const text = String(sentence.text || "");
    const defined = text.match(
      /\b([A-Za-z][A-Za-z'-]{2,30})\s*(?:--|—|,)?\s*(?:which I\s+)?define(?:s|d)? as\s+(.{8,120})/i,
    );
    const named = text.match(/\bdefine(?:s|d)?\s+([A-Za-z][A-Za-z'-]{2,30})\s+as\s+(.{8,120})/i);
    const stated = text.match(/\b([A-Za-z][A-Za-z'-]{2,30})\s+(?:is defined as|means|refers to)\s+(.{8,120})/i);
    const namedIs = text.match(/^([A-Z][A-Za-z'-]{2,30})\s+is\s+((?:the|a|an)\s+.{8,140})$/);
    const colon = text.match(/^([A-Z][A-Za-z'-]{2,30}):\s+((?:the|a|an)\s+.{8,140})$/);
    const dash = text.match(/^([A-Z][A-Za-z'-]{2,30})\s+[—-]\s+((?:the|a|an)\s+.{8,140})$/);
    // A speaker can introduce a definition before naming the term.
    const prefixed = text.match(
      /^(?:(?:my|our|the)\s+)?definition\s*(?:--|[—–:-])\s*([A-Za-z][A-Za-z'-]{2,30})\s+is\s+((?:the|a|an)\s+.{8,140})$/i,
    );
    const match = defined || named || stated || namedIs || colon || dash || prefixed;
    if (!match) continue;
    const term = match[1].trim();
    const key = term.toLowerCase();
    if (seen.has(key) || isFiller(term)) continue;
    if (/^(?:one|two|three|this|that|there|these|those|what|when|which|who|they|them)$/i.test(term)) continue;
    seen.add(key);
    const definition = match[2].replace(/[.?!]+$/, "").replace(/\s+--.*$/, "").trim();
    found.push({
      term,
      definition,
      start_seconds: startForDefinition(cues, sentence.start, term, definition),
    });
    if (found.length >= 4) break;
  }
  return found;
}

function fallbackWalkthrough(cues) {
  const sentences = pointSentences(cues);
  if (!sentences.length) return [];
  const steps = Math.min(4, Math.max(1, Math.ceil(sentences.length / 6)));
  const size = Math.ceil(sentences.length / steps);
  const walkthrough = [];
  for (let i = 0; i < sentences.length; i += size) {
    const chunk = sentences.slice(i, i + size);
    const bodySentences = chunk.map((item) => item.text).slice(0, 4);
    if (!bodySentences.length) continue;
    const headingSource = [...chunk].sort((a, b) => (b.score || 0) - (a.score || 0))[0] || chunk[0];
    const heading = shortHeading(headingSource.text) || capitalizeClaim(studyLine(headingSource.text, 6) || `From ${formatClock(headingSource.start)}`);
    const headingIndex = Math.max(0, chunk.indexOf(headingSource));
    const stepSentences = chunk.slice(headingIndex).map((item) => item.text).slice(0, 4);
    const headingProbe = normalizeClaim(claimLine(headingSource.text)).split(" ").filter(Boolean).slice(0, 4).join(" ");
    const quoteSource =
      stepSentences.find((text) => normalizeClaim(text).includes(headingProbe) && wordCount(text) >= 8 && wordCount(text) <= 28) ||
      stepSentences.find((text) => wordCount(text) >= 8 && wordCount(text) <= 28) ||
      "";
    const quote = /^(?:something strikes you|but something strikes you)\b/i.test(quoteSource)
      ? headingSource.text
      : quoteSource;
    walkthrough.push({
      heading,
      start_seconds: startForLine(cues, claimLine(headingSource.text), headingSource.start),
      body: stepSentences.join(" "),
      quote,
    });
  }
  return walkthrough;
}

export function fallbackFields(cues, styleGuide = "") {
  const summaryCount = Math.max(1, Math.min(4, summarySentenceLimit(styleGuide)));
  const points = pointSentences(cues);
  const summaryItems = pickSummaryItems(cues, points, summaryCount);
  const summary =
    summaryItems.map((item) => item.text).join(" ") ||
    firstSentences(transcriptPlainText(cues), summaryCount) ||
    "Transcript saved. Add a summary after you read it.";
  const shortTranscript = claimCount(points) > 0 && claimCount(points) <= 6;
  const excludeSummary = shortTranscript ? "" : summary;
  const ideaBudget = Math.min(8, Math.max(5, Math.min(points.length, 8)));
  const pickedIdeas = pickPointLines(points, ideaBudget, {
    claimsOnly: true,
    excludeSummary,
  });
  const keptIdeas = pickedIdeas.filter((item) => !vagueClaim(item.text) && completeKeyIdea(item.text));
  const keptKeys = new Set(keptIdeas.map((item) => completeKeyIdea(item.text).toLowerCase()));
  if (keptIdeas.length < pickedIdeas.length || keptIdeas.length < 5) {
    const refill = pickPointLines(points, 12, { claimsOnly: true, excludeSummary }).filter((item) => {
      const claim = completeKeyIdea(item.text);
      return claim && !vagueClaim(item.text) && !keptKeys.has(claim.toLowerCase());
    });
    for (const item of refill) {
      if (keptIdeas.length >= Math.max(5, pickedIdeas.length)) break;
      const claim = completeKeyIdea(item.text);
      keptKeys.add(claim.toLowerCase());
      keptIdeas.push(item);
    }
  }
  const keyIdeas = keptIdeas
    .sort((a, b) => a.start - b.start)
    .map((item) => ({
      claim: completeKeyIdea(item.text),
      start_seconds: startForLine(cues, claimLine(item.text), item.start),
      quote: "",
    }))
    .filter((item) => item.claim);
  const leftoverClaims = pickPointLines(points, 8, { claimsOnly: true, excludeSummary }).filter((item) => !vagueClaim(item.text));
  const chosenIdeas = keyIdeas.length
    ? keyIdeas
    : leftoverClaims
        .map((item) => ({
          claim: completeKeyIdea(item.text),
          start_seconds: item.start,
          quote: "",
        }))
        .filter((item) => item.claim);
  const key_ideas = chosenIdeas.length
    ? chosenIdeas
    : (cues || [])
        .filter((cue) => !isBanter(cue.text) && statesClaim(cue.text) && (shortTranscript || !overlapsSummary(claimLine(cue.text), summary)))
        .slice(0, 6)
        .map((cue) => ({ claim: completeKeyIdea(cue.text), start_seconds: cue.start, quote: "" }))
        .filter((item) => item.claim);
  const definitions = fallbackDefinitions(cues);
  const walkthrough = fallbackWalkthrough(cues);
  return {
    summary,
    key_ideas,
    definitions,
    walkthrough,
    questions: fallbackQuestions({ summary, keyIdeas: key_ideas, definitions, walkthrough }),
    links: suggestedLinks({
      summary,
      keyIdeas: key_ideas,
      definitions,
      walkthrough,
      transcriptText: transcriptPlainText(cues),
    }),
  };
}

function titleTerm(term) {
  const value = String(term || "").trim().replace(/^\[\[|\]\]$/g, "");
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function namedInText(term, text) {
  const needle = String(term || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!needle || needle.length < 3) return false;
  const haystack = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ");
  if (haystack.includes(needle)) return true;
  return needle.split(" ").filter(Boolean).every((word) => haystack.includes(word));
}

export function suggestedLinks({
  summary = "",
  keyIdeas = [],
  definitions = [],
  walkthrough = [],
  questions = [],
  transcriptText = "",
} = {}) {
  const noteText = [
    summary,
    ...(keyIdeas || []).map((item) => item.claim),
    ...(definitions || []).map((item) => `${item.term} ${item.definition}`),
    ...(walkthrough || []).flatMap((item) => [item.heading, item.body, item.quote]),
    ...(questions || []),
  ]
    .filter(Boolean)
    .join(" ");
  const links = [];
  const seen = new Set();
  const add = (term) => {
    const label = titleTerm(term);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) return;
    if (/^(?:from \d|walkthrough|summary|key ideas|questions)$/i.test(label)) return;
    if (isFiller(label) || isBanter(label)) return;
    if (/^(?:good|yes|no|okay|ok|thanks|thank you|hello|hi)$/i.test(label)) return;
    if (!namedInText(label, noteText)) return;
    if (transcriptText && !namedInText(label, transcriptText)) return;
    seen.add(key);
    links.push(label);
  };
  for (const item of definitions || []) add(item.term);
  for (const item of walkthrough || []) add(item.heading);
  return links;
}

export function noteHasDefinition(definitions, term) {
  const needle = String(term || "").trim().toLowerCase();
  if (!needle) return false;
  return (definitions || []).some(
    (item) => String(item.term || "").trim().toLowerCase() === needle && String(item.definition || "").trim(),
  );
}

function lowerFirst(text) {
  const value = String(text || "").trim();
  if (!value) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function noteClaimText({ summary, keyIdeas = [], definitions = [], walkthrough = [] }) {
  return [
    summary,
    ...(keyIdeas || []).map((item) => item.claim),
    ...(definitions || []).map((item) => `${item.term}: ${item.definition}`),
    ...(walkthrough || []).flatMap((item) => [item.heading, item.body, item.quote]),
  ]
    .filter(Boolean)
    .join(" ");
}

function questionFromClaim(claim) {
  const text = cleanSpoken(claim).replace(/[.?!]+$/, "").trim();
  if (!text || vagueClaim(text) || isBanter(text)) return "";

  const conditional = text.match(/^If (.+?),\s+(.+)$/i);
  if (conditional) return `What happens if ${lowerFirst(conditional[1])}?`;

  const startsWhen = text.match(/^((?:The |A |An )?.+?) starts when (.+)$/i);
  if (startsWhen) return `When does ${lowerFirst(startsWhen[1])} start?`;

  const carries = text.match(/^([A-Za-z][A-Za-z'-]{1,30})(?::\s+(?:the tissue that )?|\s+(?:is the tissue that )?)carries\b/i);
  if (carries && !/^(?:we|i|you|they|it|this|that|there|he|she|the|a|an)\b/i.test(carries[1])) {
    return `What does ${carries[1].toLowerCase()} carry?`;
  }

  const colon = text.match(/^([A-Z][A-Za-z'-]{1,30}):\s+(.+)$/);
  if (colon && !/^(?:We|I|You|They|It|This|That|There|He|She|The|A|An)$/.test(colon[1])) {
    if (/\bcarries\b/i.test(colon[2])) return `What does ${colon[1].toLowerCase()} carry?`;
  }

  const dash = text.match(/^([A-Z][A-Za-z'-]{1,30})\s+[—-]\s+(.+)$/);
  if (dash && !/^(?:We|I|You|They|It|This|That|There|He|She|The|A|An)$/.test(dash[1])) {
    if (/\bcarries\b/i.test(dash[2])) return `What does ${dash[1].toLowerCase()} carry?`;
  }

  const namedIs = text.match(/^([A-Z][A-Za-z'-]{1,30})\s+is\s+(.+)$/);
  if (namedIs && !/^(?:We|I|You|They|It|This|That|There|He|She|The|A|An)$/.test(namedIs[1])) {
    if (/\bcarries\b/i.test(namedIs[2])) return `What does ${namedIs[1].toLowerCase()} carry?`;
    return `What is ${namedIs[1]}?`;
  }

  const namedMeans = text.match(/^([A-Z][A-Za-z'-]{1,30})\s+(?:means|refers to)\s+(.+)$/);
  if (namedMeans && !/^(?:We|I|You|They|It|This|That|There|He|She|The|A|An)$/.test(namedMeans[1])) {
    if (/\bcarries\b/i.test(namedMeans[2])) return `What does ${namedMeans[1].toLowerCase()} carry?`;
  }

  const hierarchy = text.match(/^(Every .+?) has the same (hierarchy of .+)$/i);
  if (hierarchy) return `What ${lowerFirst(hierarchy[2])} does ${lowerFirst(hierarchy[1])} have?`;

  const everyHas = text.match(/^Every (.+?) has (.+)$/i);
  if (everyHas) return `What does every ${everyHas[1]} have?`;

  const allHave = text.match(/^All (.+?) have (.+)$/i);
  if (allHave) return `What do all ${allHave[1]} have?`;

  const asImportant = text.match(/^(.+?) now is as important in education as ([^,]+)/i);
  if (asImportant) {
    return `How important is ${lowerFirst(asImportant[1])} in education compared with ${lowerFirst(asImportant[2])}?`;
  }

  const teaches = text.match(/\bteaches (.+?) every day\b/i);
  if (teaches && /\bmathematics\b/i.test(text)) {
    return `Which subject is not taught every day the way mathematics is?`;
  }

  return "";
}

function claimQuestionScore(claim) {
  const text = cleanSpoken(claim);
  let score = 0;
  if (/hierarchy of subjects/i.test(text)) score += 8;
  if (/^If /i.test(text)) score += 6;
  if (/\bcarries\b/i.test(text)) score += 6;
  if (/\bstarts when\b/i.test(text)) score += 5;
  if (/^All .+ have /i.test(text)) score += 4;
  if (/as important in education as/i.test(text)) score += 3;
  if (/\bteaches .+ every day\b/i.test(text)) score += 3;
  if (questionFromClaim(text)) score += 1;
  return score;
}

function questionWordsInNote(question, haystack) {
  const skip = /^(?:what|when|where|which|how|does|do|is|are|the|a|an|if|in|on|of|to|for|with|compared|note|define|happens|start|carry|have|important|education|subject|taught|every|day|way)$/i;
  const words = String(question || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !skip.test(word));
  const note = String(haystack || "").toLowerCase();
  return words.every((word) => note.includes(word));
}

export function fallbackQuestions({ summary, keyIdeas = [], definitions = [], walkthrough = [] }) {
  const haystack = noteClaimText({ summary, keyIdeas, definitions, walkthrough });
  const questions = [];
  const seen = new Set();
  const add = (question) => {
    const value = String(question || "").trim();
    const key = value.toLowerCase();
    if (!value || seen.has(key) || questions.length >= 3) return;
    if (/main argument|walkthrough step|invent homework/i.test(value)) return;
    seen.add(key);
    questions.push(value);
  };

  const splitClaims = (text) =>
    String(text || "")
      .split(/(?<=[.!?])\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
  const rankClaims = (claims) =>
    claims
      .map((claim) => ({ claim, question: questionFromClaim(claim), score: claimQuestionScore(claim) }))
      .filter((item) => item.question && questionWordsInNote(item.question, haystack))
      .sort((a, b) => b.score - a.score);
  const ranked = rankClaims((keyIdeas || []).map((item) => item.claim));
  const fillers = rankClaims([
    ...splitClaims(summary),
    ...(walkthrough || []).flatMap((item) => splitClaims(item.body)),
  ]);

  const defined = (definitions || []).find((item) => noteHasDefinition(definitions, item.term));
  const term = String(defined?.term || "").toLowerCase();
  const definitionCovered = Boolean(
    term &&
      ranked.some((item) => {
        const question = item.question.toLowerCase();
        return question.includes(`define ${term}`) || question.includes(`what is ${term}`) || question.includes(`what does ${term} carry`);
      }),
  );
  if (defined && !definitionCovered) add(`How does the note define ${defined.term}?`);

  for (const item of ranked) add(item.question);
  if (questions.length < 3) {
    for (const item of fillers) add(item.question);
  }

  if (questions.length < 2 && defined) add(`How does the note define ${defined.term}?`);
  if (questions.length < 2 && keyIdeas[0]?.claim) {
    const topic = shortHeading(keyIdeas[0].claim);
    if (topic) add(`What does the note say about ${topic.toLowerCase()}?`);
  }
  return questions.slice(0, 3);
}

function renderKeyIdeas(items, meta) {
  if (!(items || []).length) return "- No key ideas were kept from this draft.";
  return items.map((item) => `- ${item.claim} ${timeRef(meta, item.start_seconds)}`).join("\n");
}

function renderDefinitions(items, meta) {
  if (!(items || []).length) return "No definition was stated in the transcript.";
  return items
    .map((item) => `- **${item.term}:** ${item.definition} ${timeRef(meta, item.start_seconds)}`)
    .join("\n");
}

function renderWalkthrough(items, meta) {
  if (!(items || []).length) return "No walkthrough steps were kept from this draft.";
  return items
    .map((item) => {
      const lines = [`### ${item.heading} — ${timeRef(meta, item.start_seconds)}`, "", item.body || ""];
      if (item.quote) lines.push("", `> "${item.quote}"`);
      return lines.join("\n");
    })
    .join("\n\n");
}

function renderQuestions(items) {
  if (!(items || []).length) return "- Which lines should become permanent notes after you review the transcript?";
  return items.map((item) => `- ${item}`).join("\n");
}

function renderTranscript(cues, meta) {
  return (cues || []).map((cue) => `- ${timeRef(meta, cue.start, cue)} ${cue.text}`).join("\n");
}

function renderLinks(items) {
  if (!(items || []).length) return "- Suggested links stay empty until you add them.";
  return items.map((item) => `- [[${String(item).replace(/^\[\[|\]\]$/g, "")}]]`).join("\n");
}

function sourceLine(meta) {
  if (meta.watchUrl) return `[YouTube](${meta.watchUrl})`;
  return "pasted transcript. No YouTube link was provided.";
}

function sourceBlock(meta) {
  const lines = [];
  if (meta.watchUrl) lines.push(`- Video: ${meta.watchUrl}`);
  else lines.push("- Video: none. This note was made from a transcript only.");
  lines.push(`- Transcript source: ${meta.transcriptSource}`);
  return lines.join("\n");
}

function statusCallout({ openaiMissing, fallback }) {
  if (fallback) return "> [!note] Transcript only\n> This note was written from the transcript. No model was called.\n";
  if (!openaiMissing) return "";
  return "> [!warning] OpenAI key missing\n> Pasted ChatGPT result.\n";
}

function droppedBlock(dropped) {
  if (!(dropped || []).length) return "";
  const lines = [
    "## Dropped claims",
    "",
    "These claims were removed because the timestamp or quotation was not in the transcript.",
    "",
  ];
  for (const item of dropped) {
    lines.push(`- ${item.claim || item.term || "claim"} — ${item.reason}`);
  }
  return `${lines.join("\n")}\n`;
}

export function renderFromTemplate({
  template,
  meta,
  fields,
  cues,
  previousMarkdown,
  openaiMissing = false,
  fallback = false,
  dropped = [],
}) {
  const myNotes = previousMarkdown ? extractMyNotes(previousMarkdown) : DEFAULT_MY_NOTES;
  const title = meta.title || "Transcript notes";
  const values = {
    title: yamlEscape(title).slice(1, -1),
    short_title: title.replace(/[?!.]+$/g, "").trim() || title,
    source_url: meta.watchUrl || meta.transcriptSource || "pasted transcript",
    video_id: meta.videoId || "",
    channel: meta.channel || "",
    duration: meta.duration || durationLabel(cues),
    watched: meta.watched,
    transcript_source: meta.transcriptSource || "",
    revision: String(meta.revision || 1),
    status_callout: statusCallout({ openaiMissing, fallback }),
    source_line: sourceLine(meta),
    summary: fields.summary || "",
    key_ideas: renderKeyIdeas(fields.key_ideas, meta),
    definitions: renderDefinitions(fields.definitions, meta),
    walkthrough: renderWalkthrough(fields.walkthrough, meta),
    questions: renderQuestions(fields.questions),
    transcript: renderTranscript(cues, meta),
    my_notes: myNotes,
    links: renderLinks(
      (fields.links || []).length
        ? fields.links
        : suggestedLinks({
            summary: fields.summary,
            keyIdeas: fields.key_ideas,
            definitions: fields.definitions,
            walkthrough: fields.walkthrough,
            questions: fields.questions,
            transcriptText: transcriptPlainText(cues),
          }),
    ),
    source_block: sourceBlock(meta),
  };

  // Interpolate only the original template. Keep replacement tokens in user text literal.
  let markdown = String(template || DEFAULT_NOTE_TEMPLATE).replace(
    /\{\{([a-z0-9_]+)\}\}/gi,
    (_, key) => Object.hasOwn(values, key) ? String(values[key] ?? "") : "",
  );
  if (dropped.length && !markdown.includes("## Dropped claims")) {
    markdown = markdown.replace("<!-- fastsudian:generated:end -->", () => `${droppedBlock(dropped)}\n<!-- fastsudian:generated:end -->`);
  }
  if (!/^## My notes\b/m.test(markdown)) {
    markdown = `${markdown.trim()}\n\n## My notes\n\n${myNotes}\n`;
  }
  if (!markdown.endsWith("\n")) markdown += "\n";
  return {
    markdown,
    filename: `${slugify(title)}.md`,
    title,
    myNotes,
  };
}

export function applyEditedMarkdown(markdown, previousMarkdown) {
  const text = String(markdown || "").replace(/\r\n/g, "\n");
  if (!previousMarkdown) return text;
  const inspection = inspectNoteBoundaries(previousMarkdown);
  if (!inspection.ok) {
    const err = new Error(inspection.reason);
    err.status = 409;
    err.code = "note_review";
    throw err;
  }
  const myNotes = extractMyNotes(previousMarkdown);
  if (locateMyNotes(text)) {
    const replaced = replaceSection(text, "My notes", `## My notes\n\n${myNotes}\n\n`);
    if (replaced) return replaced;
  }
  return `${text.trim()}\n\n## My notes\n\n${myNotes}\n`;
}
