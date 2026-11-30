/**
 * CaptionCraft — hybrid router
 * ---------------------------------------------------------------------------
 * This is the piece the competition is about, kept deliberately small and
 * legible: given a routing mode, decide WHICH brain answers, and when the
 * first brain can't, fall back — recording exactly what happened so the UI
 * can show it ("On-device answered in 0.8s", "On-device unavailable →
 * Cloud handled it", "Demo mode · simulated").
 *
 * Routing modes:
 *   "auto"   — on-device first; cloud fallback on any on-device failure.
 *   "device" — on-device only; surface the error if it can't (privacy mode:
 *              the photo never leaves the machine).
 *   "cloud"  — cloud only (e.g. you already know you want the rich model).
 *
 * CONSISTENCY: every engine receives the SAME prompt, built by the single
 * shared builder in js/voice.js from the user's Voice Card, and every
 * result passes through the same voice guardrails. The hybrid switch
 * changes where words are computed — never the brief, never the voice.
 *
 * SPEED: latencyMs is measured around the actual engine call
 * (performance.now), never estimated.
 *
 * Engines are injected, which keeps this file free of SDK imports and
 * unit-testable:
 *   engines.firebase = { captionOnDevice, captionInCloud, enhanceInCloud }
 *                      or null when Firebase is not configured
 *   engines.demo     = { caption(input) -> {caption, altText},
 *                        enhance(draft) -> string }
 *
 * Result object:
 *   { caption, altText, engine: "on-device" | "cloud" | "demo",
 *     model: string, latencyMs: number, fellBack: boolean, note: string,
 *     guardrails: { removedBanned: string[], trimmedHashtags: number } }
 */

import {
  buildCaptionPrompt,
  buildEnhancePrompt,
  applyVoiceGuardrails,
  DEFAULT_VOICE_CARD,
} from "./voice.js";

export const ENGINE_LABELS = {
  "on-device": "On-device · Gemini Nano",
  cloud: "Cloud · Gemini",
  demo: "Demo mode · simulated",
};

/** Split a model reply into { caption, altText }. Tolerant of loose formats. */
export function parseCaptionResponse(text) {
  const raw = String(text || "").trim();
  const capMatch = /CAPTION:\s*([\s\S]*?)(?=\n\s*ALT:|$)/i.exec(raw);
  const altMatch = /ALT:\s*([\s\S]*)$/i.exec(raw);
  if (capMatch || altMatch) {
    return {
      caption: (capMatch ? capMatch[1] : raw).trim(),
      altText: (altMatch ? altMatch[1] : "").trim(),
    };
  }
  return { caption: raw, altText: "" };
}

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Run both guardrails over a parsed result and merge the audit info. */
function guardrail(parsed, voice) {
  const cap = applyVoiceGuardrails(parsed.caption, voice);
  const alt = applyVoiceGuardrails(parsed.altText, voice);
  return {
    caption: cap.text,
    altText: alt.text,
    guardrails: {
      removedBanned: [...new Set([...cap.removedBanned, ...alt.removedBanned])],
      trimmedHashtags: cap.trimmedHashtags + alt.trimmedHashtags,
    },
  };
}

/**
 * Create the router.
 * @param {{firebase: object|null, demo: object, cloudModel?: string}} engines
 */
export function createRouter({ firebase, demo, cloudModel = "gemini-2.0-flash-lite" }) {
  const hasFirebase = Boolean(firebase);

  async function runFirebase(kind, imageDataUrl, voice) {
    const prompt = buildCaptionPrompt(voice); // identical for both engines
    const started = now();
    const raw =
      kind === "device"
        ? await firebase.captionOnDevice(imageDataUrl, prompt)
        : await firebase.captionInCloud(imageDataUrl, prompt);
    const latencyMs = Math.round(now() - started);
    const parsed = guardrail(parseCaptionResponse(raw), voice);
    return {
      ...parsed,
      engine: kind === "device" ? "on-device" : "cloud",
      model: kind === "device" ? "Gemini Nano (via Firebase AI Logic)" : `${cloudModel} (via Firebase AI Logic)`,
      latencyMs,
    };
  }

  function runDemo(imageMeta, simulatedEngine, voice) {
    const started = now();
    const out = demo.caption(imageMeta || {});
    const parsed = guardrail(out, voice);
    return {
      ...parsed,
      engine: "demo",
      model: "Local simulation (no Firebase config)",
      latencyMs: Math.round(now() - started),
      note:
        simulatedEngine === "device"
          ? "Demo mode: this simulates the on-device result. Add a Firebase config for real Gemini Nano inference."
          : "Demo mode: this simulates the cloud result. Add a Firebase config for real Gemini inference.",
    };
  }

  /**
   * Caption a photo.
   * @param {{imageDataUrl: string, imageMeta?: object, mode: "auto"|"device"|"cloud",
   *          forceFallback?: boolean, voice?: object}} req
   * forceFallback is a DEMO CONTROL: in Auto mode it bypasses the on-device
   * attempt so the cloud fallback can be demonstrated on any machine. The
   * result note says so, out loud — it is a routing demonstration, never a
   * disguised real failure.
   */
  async function caption({ imageDataUrl, imageMeta, mode = "auto", forceFallback = false, voice = DEFAULT_VOICE_CARD }) {
    if (!hasFirebase) {
      return { ...runDemo(imageMeta, mode === "cloud" ? "cloud" : "device", voice), fellBack: false };
    }

    if (mode === "cloud") {
      const r = await runFirebase("cloud", imageDataUrl, voice);
      return { ...r, fellBack: false, note: "Cloud only, as requested." };
    }

    if (mode === "device") {
      const r = await runFirebase("device", imageDataUrl, voice);
      return { ...r, fellBack: false, note: "Answered on-device — the photo never left this machine." };
    }

    // Auto with the fallback demo control on: show the switch, honestly.
    if (forceFallback) {
      const r = await runFirebase("cloud", imageDataUrl, voice);
      return {
        ...r,
        fellBack: true,
        note: "Demo control ON: the on-device step was bypassed to demonstrate the fallback → cloud handled it. On a device without Gemini Nano, Auto mode makes this same switch on its own.",
      };
    }

    // Auto: on-device first, cloud fallback — the hybrid promise.
    try {
      const r = await runFirebase("device", imageDataUrl, voice);
      return { ...r, fellBack: false, note: "On-device answered first (Auto mode)." };
    } catch (deviceError) {
      const r = await runFirebase("cloud", imageDataUrl, voice);
      return {
        ...r,
        fellBack: true,
        note: `On-device couldn't take this one (${shortError(deviceError)}) → cloud handled it. That switch is the hybrid design working as intended.`,
      };
    }
  }

  /**
   * CONSISTENCY PROOF: caption the SAME photo with BOTH brains, back to
   * back, under the same Voice Card. Returns [deviceResult, cloudResult];
   * a side that cannot run comes back as { error, compareSide } — shown
   * honestly in the UI, never silently replaced by the other brain.
   * In demo mode both sides are labelled simulations of their pass.
   */
  async function compare({ imageDataUrl, imageMeta, voice = DEFAULT_VOICE_CARD }) {
    if (!hasFirebase) {
      return [
        { ...runDemo(imageMeta, "device", voice), fellBack: false, compareSide: "device",
          note: "Demo mode: simulating the ON-DEVICE pass. Same Voice Card, same photo." },
        { ...runDemo(imageMeta, "cloud", voice), fellBack: false, compareSide: "cloud",
          note: "Demo mode: simulating the CLOUD pass. Same Voice Card, same photo." },
      ];
    }
    const settle = (p, side) =>
      p.then(
        (r) => ({ ...r, fellBack: false, compareSide: side, note: `Compare run — ${side === "device" ? "on-device" : "cloud"} brain, same Voice Card.` }),
        (err) => ({ error: shortError(err), compareSide: side, engine: null })
      );
    return Promise.all([
      settle(runFirebase("device", imageDataUrl, voice), "device"),
      settle(runFirebase("cloud", imageDataUrl, voice), "cloud"),
    ]);
  }

  /**
   * Rich pass: send an existing result to the cloud for a stronger rewrite,
   * under the same Voice Card. In demo mode, a labelled simulation.
   */
  async function enhance({ imageDataUrl, draftCaption, voice = DEFAULT_VOICE_CARD }) {
    if (!hasFirebase) {
      const parsed = guardrail({ caption: demo.enhance(draftCaption), altText: "" }, voice);
      return {
        ...parsed,
        engine: "demo",
        model: "Local simulation (no Firebase config)",
        latencyMs: 0,
        fellBack: false,
        note: "Demo mode: simulated rich pass.",
      };
    }
    const started = now();
    const raw = await firebase.enhanceInCloud(imageDataUrl, draftCaption, buildEnhancePrompt(voice));
    const parsed = guardrail(parseCaptionResponse(raw), voice);
    return {
      ...parsed,
      engine: "cloud",
      model: `${cloudModel} (via Firebase AI Logic)`,
      latencyMs: Math.round(now() - started),
      fellBack: false,
      note: "Rich pass by the cloud model — same Voice Card, stronger engine.",
    };
  }

  return { caption, compare, enhance, hasFirebase };
}

function shortError(err) {
  const msg = err && err.message ? String(err.message) : String(err || "unknown error");
  return msg.length > 90 ? `${msg.slice(0, 87)}…` : msg;
}
