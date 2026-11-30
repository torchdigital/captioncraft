/**
 * CaptionCraft — DEMO engine (no Firebase config present)
 * ---------------------------------------------------------------------------
 * This engine exists so the app is fully demonstrable before a Firebase
 * project is wired in. It is a SIMULATION and the UI says so on every
 * result it produces ("Demo mode · simulated"). It never pretends to be a
 * model: captions are assembled locally from real, inspectable signals —
 * the sample-scene metadata for the built-in samples, or the uploaded
 * image's dominant colours / orientation / file name.
 *
 * The moment a real Firebase config is added (js/config.js), this engine
 * is bypassed and all inference runs through Firebase AI Logic.
 *
 * Pure functions only (no DOM, no imports) so the logic is unit-testable.
 */

/** Pick the friendliest name for a dominant RGB colour. */
export function nameColour([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 18) return max > 200 ? "white" : max < 55 ? "black" : "grey";
  if (r > g && r > b) return g > 150 ? "warm orange" : "red";
  if (g > r && g > b) return "green";
  if (b > r && b > g) return r > 110 ? "purple-blue" : "blue";
  if (r > b && g > b) return "golden yellow";
  return "mixed tones";
}

/** Orientation word from pixel dimensions. */
export function orientationOf(width, height) {
  if (!width || !height) return "square";
  const ratio = width / height;
  if (ratio > 1.15) return "landscape";
  if (ratio < 0.87) return "portrait";
  return "square";
}

/**
 * Build a simulated caption + alt text.
 * @param {object} input
 * @param {string} [input.sceneHint]  Known scene description (built-in samples).
 * @param {string[]} [input.colours]  Dominant colour names.
 * @param {string} [input.orientation]
 * @param {string} [input.fileName]
 * @returns {{caption: string, altText: string}}
 */
export function simulateCaption(input = {}) {
  const colours = (input.colours || []).filter(Boolean);
  const colourPhrase = colours.length
    ? ` in ${colours.slice(0, 2).join(" and ")} tones`
    : "";
  const orient = input.orientation || "square";

  if (input.sceneHint) {
    return {
      caption: `${capitalize(input.sceneHint)}${colourPhrase} — shot on a ${orient} frame, ready to post.`,
      altText: `${capitalize(input.sceneHint)}${colourPhrase}, ${orient} orientation.`,
    };
  }

  const subject = input.fileName
    ? `A photo (${input.fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ")})`
    : "A photo";
  return {
    caption: `${subject}${colourPhrase}, in a ${orient} frame. (Simulated caption — connect Firebase for real AI captions.)`,
    altText: `${subject}${colourPhrase}, ${orient} orientation. (Simulated alt text — connect Firebase for real AI alt text.)`,
  };
}

/** Simulated "rich pass": tightens a draft caption, still honestly labelled. */
export function simulateEnhancement(draftCaption) {
  const tightened = String(draftCaption || "")
    .replace(/\s+/g, " ")
    .replace(/\s—\s*shot on a .*?frame, ready to post\./, ".")
    .trim();
  return `${tightened} (Simulated rich pass — connect Firebase for a real Gemini rewrite.)`;
}

function capitalize(s) {
  const t = String(s || "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}
