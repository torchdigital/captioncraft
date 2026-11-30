/**
 * CaptionCraft — Firebase AI Logic engine
 * ---------------------------------------------------------------------------
 * EVERY AI inference in this app flows through the Firebase AI Logic SDK.
 * That is both the architecture and the competition requirement
 * (#BuildHybridAI: "All of your app's AI inference should go through
 * Firebase AI Logic — don't call other model APIs directly").
 *
 * Hybrid inference on Web works like this:
 *   - `InferenceMode.ONLY_ON_DEVICE`  → Gemini Nano, on the user's machine,
 *     via Chrome's built-in AI (Prompt API) — wrapped by the SDK.
 *     Fast, private, free, works offline. Not on every device.
 *   - `InferenceMode.ONLY_IN_CLOUD`   → Gemini in the cloud.
 *     Available everywhere, stronger output.
 *   - The router (js/hybrid.js) tries on-device first in Auto mode and
 *     falls back to cloud — the same behaviour the SDK's PREFER_ON_DEVICE
 *     mode gives you, made explicit so the UI can show *which* brain
 *     answered and *why* it switched.
 *
 * The Firebase SDK is loaded lazily from the official CDN, and only when a
 * real config exists (see js/config.js). No config → this module is never
 * imported by the router and the app runs its labelled demo mode instead.
 */

import { firebaseConfig, appCheckSiteKey, CLOUD_MODEL, isFirebaseConfigured } from "./config.js";

const SDK_VERSION = "12.6.0";
const SDK_BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;

let sdkPromise = null;   // cached dynamic-import promise
let initPromise = null;  // cached { app, ai, InferenceMode } promise
let lastOnDeviceError = null;

/** Dynamically load the Firebase modular SDK from the official CDN. */
function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import(`${SDK_BASE}/firebase-app.js`),
      import(`${SDK_BASE}/firebase-ai.js`),
      import(`${SDK_BASE}/firebase-app-check.js`),
    ]).then(([appModule, aiModule, appCheckModule]) => ({
      appModule,
      aiModule,
      appCheckModule,
    }));
  }
  return sdkPromise;
}

/**
 * Initialise Firebase + App Check + AI Logic exactly once.
 * Returns { app, ai, InferenceMode }.
 * Throws if no real config is present.
 */
export function initFirebaseEngine() {
  if (!isFirebaseConfigured()) {
    return Promise.reject(new Error("Firebase is not configured (demo mode)."));
  }
  if (!initPromise) {
    initPromise = (async () => {
      const { appModule, aiModule, appCheckModule } = await loadSdk();
      const { initializeApp } = appModule;
      const { initializeAppCheck, ReCaptchaEnterpriseProvider } = appCheckModule;
      const { getAI, GoogleAIBackend, InferenceMode } = aiModule;

      const app = initializeApp(firebaseConfig);

      // Firebase AI Logic REQUIRES App Check. A site key turns it on for
      // real deployments; for local judging/testing, an App Check debug
      // token (registered in the console) is accepted instead — see README.
      if (appCheckSiteKey) {
        initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      } else if (typeof self !== "undefined") {
        // Debug-token path: set `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`
        // in the console before load and register the printed token in
        // Firebase console → App Check → Apps → Debug tokens.
        console.info(
          "[CaptionCraft] No App Check site key configured — relying on a registered App Check debug token, if any."
        );
      }

      const ai = getAI(app, { backend: new GoogleAIBackend() });
      return { app, ai, InferenceMode, getGenerativeModel: aiModule.getGenerativeModel };
    })();
  }
  return initPromise;
}

/** Build a Firebase AI Logic model pinned to one inference mode. */
async function modelFor(mode) {
  const { ai, InferenceMode, getGenerativeModel } = await initFirebaseEngine();
  return getGenerativeModel(ai, { model: CLOUD_MODEL, mode: InferenceMode[mode] });
}

/** Run one generateContent call and return trimmed text. */
async function generate(mode, parts, timeoutMs) {
  const model = await modelFor(mode);
  const call = model.generateContent(parts);
  const result = timeoutMs
    ? await Promise.race([
        call,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)
        ),
      ])
    : await call;
  const text = result.response.text();
  if (!text || !text.trim()) throw new Error("Model returned an empty response.");
  return text.trim();
}

/** Image part in the shape Firebase AI Logic expects. */
export function imagePartFromDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl || "");
  if (!match) throw new Error("Could not read that image.");
  return { inlineData: { mimeType: match[1], data: match[2] } };
}

/**
 * Caption + alt text ON-DEVICE (Gemini Nano via Firebase AI Logic).
 * Throws when the device/browser has no usable on-device model — the
 * router treats that throw as the hybrid fallback signal.
 */
export async function captionOnDevice(imageDataUrl, prompt) {
  try {
    const text = await generate(
      "ONLY_ON_DEVICE",
      [imagePartFromDataUrl(imageDataUrl), { text: prompt }],
      45_000
    );
    lastOnDeviceError = null;
    return text;
  } catch (err) {
    lastOnDeviceError = err;
    throw err;
  }
}

/** Caption + alt text in the CLOUD (Gemini via Firebase AI Logic). */
export async function captionInCloud(imageDataUrl, prompt) {
  return generate("ONLY_IN_CLOUD", [imagePartFromDataUrl(imageDataUrl), { text: prompt }], 60_000);
}

/** Rich cloud pass: rewrite an existing caption to a higher standard. */
export async function enhanceInCloud(imageDataUrl, draftCaption, prompt) {
  return generate(
    "ONLY_IN_CLOUD",
    [imagePartFromDataUrl(imageDataUrl), { text: `${prompt}\n\nDraft to improve:\n${draftCaption}` }],
    60_000
  );
}

/** The most recent on-device failure, for honest UI explanations. */
export function getLastOnDeviceError() {
  return lastOnDeviceError;
}
