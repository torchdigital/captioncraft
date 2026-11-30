/**
 * CaptionCraft — the Voice Card
 * ---------------------------------------------------------------------------
 * THE CONSISTENCY PILLAR. Hybrid inference has a hidden flaw: swap the
 * brain and you swap the voice. A caption written by Gemini Nano on-device
 * and one written by Gemini in the cloud can sound like two different
 * brands — and for a creator or a business, that inconsistency is a real
 * cost.
 *
 * CaptionCraft's answer is one Voice Card: a single style spec — tone,
 * caption structure, hashtag policy, alt-text format, banned words — that
 * drives BOTH engines identically:
 *
 *   1. `buildCaptionPrompt()` / `buildEnhancePrompt()` are the ONLY prompt
 *      builders in the app. The router hands the exact same prompt string
 *      to the on-device model and to the cloud model. The hybrid switch
 *      changes where the words are computed — never the brief they follow.
 *   2. `applyVoiceGuardrails()` post-processes every result the same way:
 *      banned words are removed and the hashtag cap is enforced, whichever
 *      engine produced the text. (Prompts ask; guardrails guarantee.)
 *
 * Pure functions, no imports — unit-tested in tests/smoke.test.mjs.
 */

export const DEFAULT_VOICE_CARD = Object.freeze({
  tone: "Warm, confident, plain-spoken. Sound like a knowledgeable friend, not an ad.",
  structure: "Hook line first, one vivid detail, gentle call to action last.",
  hashtagPolicy: "up-to-2", // "none" | "up-to-2" | "up-to-3"
  altTextFormat:
    "Subject, setting, colours, mood. One or two factual sentences. No 'image of' opener.",
  bannedWords: "",
});

export const HASHTAG_LIMITS = { none: 0, "up-to-2": 2, "up-to-3": 3 };

/** Comma/newline separated banned-words string → clean array. */
export function parseBannedWords(raw) {
  return String(raw || "")
    .split(/[,\n]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

function hashtagLimit(voice) {
  const limit = HASHTAG_LIMITS[voice && voice.hashtagPolicy];
  return typeof limit === "number" ? limit : 2;
}

function voiceLines(voice) {
  const v = { ...DEFAULT_VOICE_CARD, ...(voice || {}) };
  const limit = hashtagLimit(v);
  const hashtagLine =
    limit === 0
      ? "Hashtags: none. Do not use any hashtags."
      : `Hashtags: at most ${limit}, only if they truly fit.`;
  const banned = parseBannedWords(v.bannedWords);
  return {
    lines: [
      `Tone: ${v.tone}`,
      `Caption structure: ${v.structure}`,
      hashtagLine,
      `Alt text format: ${v.altTextFormat}`,
      ...(banned.length ? [`Never use these words: ${banned.join(", ")}.`] : []),
    ],
    limit,
    banned,
  };
}

/**
 * THE shared caption prompt. Both engines receive this exact string —
 * that identity is the consistency mechanism, and it is unit-tested.
 */
export function buildCaptionPrompt(voice) {
  const { lines } = voiceLines(voice);
  return [
    "You are CaptionCraft, writing for a content creator.",
    "Follow this Voice Card exactly — it defines the house voice:",
    ...lines.map((l) => `- ${l}`),
    "Look at the photo and reply with EXACTLY two parts:",
    "CAPTION: the social-media caption, at most 220 characters before any hashtags.",
    "ALT: the alt-text description, at most 300 characters.",
    "Do not add any other text.",
  ].join("\n");
}

/** THE shared rich-pass prompt (cloud upgrade path). Same Voice Card. */
export function buildEnhancePrompt(voice) {
  const { lines } = voiceLines(voice);
  return [
    "You are CaptionCraft's cloud editor. Rewrite the draft caption below into a richer,",
    "more vivid version — WITHOUT changing the house voice. The same Voice Card applies:",
    ...lines.map((l) => `- ${l}`),
    "Reply with EXACTLY two parts:",
    "CAPTION: the improved caption, at most 280 characters before any hashtags.",
    "ALT: an improved alt-text description, at most 300 characters.",
  ].join("\n");
}

/**
 * Post-generation guardrails — applied identically to every engine's
 * output (and to demo output), so the policy holds even when a model
 * ignores the prompt:
 *   - banned words removed (whole-word, case-insensitive), spacing tidied
 *   - hashtags beyond the Voice Card cap removed, in order
 * Returns { text, removedBanned: string[], trimmedHashtags: number }.
 */
export function applyVoiceGuardrails(text, voice) {
  const { limit, banned } = voiceLines(voice);
  let out = String(text || "");
  const removedBanned = [];
  for (const word of banned) {
    const pattern = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
    if (pattern.test(out)) removedBanned.push(word);
    out = out.replace(pattern, "");
  }
  let seen = 0;
  let trimmedHashtags = 0;
  out = out.replace(/#[\p{L}\p{N}_]+/gu, (tag) => {
    seen += 1;
    if (seen > limit) {
      trimmedHashtags += 1;
      return "";
    }
    return tag;
  });
  out = out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/^\s+|\s+$/gm, "")
    .trim();
  return { text: out, removedBanned, trimmedHashtags };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
