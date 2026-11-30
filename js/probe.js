/**
 * CaptionCraft — on-device capability probe (DISPLAY ONLY)
 * ---------------------------------------------------------------------------
 * This probe answers one question for the status banner: "does this
 * browser report a Gemini Nano model?" It calls the Chrome Prompt API's
 * availability check and NOTHING else — no session is created and no
 * inference is ever run through it. All inference in CaptionCraft flows
 * through Firebase AI Logic (see js/firebase-engine.js), as the
 * #BuildHybridAI rules require.
 *
 * The normaliser is a pure function so every shape the API has shipped
 * (string enum, legacy object, missing API) is unit-testable.
 */

/**
 * Normalise any Prompt-API availability result into:
 *   "available" | "downloadable" | "downloading" | "unavailable" | "unknown"
 */
export function normalizeAvailability(raw) {
  if (raw == null) return "unknown";
  if (typeof raw === "string") {
    const s = raw.toLowerCase();
    if (s === "available" || s === "readily" || s === "yes") return "available";
    if (s === "downloadable" || s === "after-download") return "downloadable";
    if (s === "downloading") return "downloading";
    if (s === "unavailable" || s === "no") return "unavailable";
    return "unknown";
  }
  if (typeof raw === "object") {
    // Legacy shape: { available: "readily" | "after-download" | "no" }
    if ("available" in raw) return normalizeAvailability(raw.available);
    if (raw.status) return normalizeAvailability(raw.status);
  }
  return "unknown";
}

export const AVAILABILITY_TEXT = {
  available: "Gemini Nano: available on this device",
  downloadable: "Gemini Nano: downloadable on this device",
  downloading: "Gemini Nano: downloading…",
  unavailable: "Gemini Nano: not available on this device",
  unknown: "Gemini Nano: status unknown",
};

/**
 * Probe a window-like object for the Prompt API and report availability.
 * Never throws.
 * @param {object} win  Pass `window` in the browser; stubs in tests.
 */
export async function probeOnDevice(win) {
  try {
    const LM = win && (win.LanguageModel || (win.ai && win.ai.languageModel));
    if (!LM) return "unavailable";
    if (typeof LM.availability === "function") {
      return normalizeAvailability(await LM.availability({ languages: ["en"] }));
    }
    if (typeof LM.capabilities === "function") {
      return normalizeAvailability(await LM.capabilities());
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}
