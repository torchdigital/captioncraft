/**
 * CaptionCraft — configuration
 * ---------------------------------------------------------------------------
 * HOW TO MAKE THIS APP FULLY LIVE (2 minutes, in the Firebase console):
 *
 *   1. Go to https://console.firebase.google.com and create a project
 *      (or use an existing one).
 *   2. In the project, add a **Web app** (</> icon) and copy the
 *      `firebaseConfig` object Firebase shows you.
 *   3. Paste it below, replacing every "REPLACE_ME" value.
 *   4. In the console, open **Build → AI Logic** and enable the
 *      **Gemini Developer API** backend (free tier is fine).
 *   5. In the console, open **Build → App Check** and register your web app
 *      (reCAPTCHA Enterprise), then paste the site key into
 *      `appCheckSiteKey` below. (For local testing you may instead use an
 *      App Check debug token — see README. Never commit a debug token.)
 *
 * Until a real config is pasted in, the app runs in **DEMO MODE**: the full
 * UI, routing logic and hybrid badges work, but generated text comes from a
 * clearly-labelled local simulation so nothing fake is ever shown as real.
 * The moment a real config is present, all inference flows through the
 * Firebase AI Logic SDK — on-device (Gemini Nano) and cloud (Gemini) —
 * exactly as wired in js/firebase-engine.js.
 */

export const firebaseConfig = {
  apiKey: "REPLACE_ME",
  authDomain: "REPLACE_ME",
  projectId: "REPLACE_ME",
  storageBucket: "REPLACE_ME",
  messagingSenderId: "REPLACE_ME",
  appId: "REPLACE_ME",
};

/** App Check reCAPTCHA Enterprise site key (public by design). */
export const appCheckSiteKey = "";

/** Cloud model used for the cloud / rich-pass path. */
export const CLOUD_MODEL = "gemini-2.0-flash-lite";

/** True only when a real Firebase config has been pasted in above. */
export function isFirebaseConfigured() {
  return (
    firebaseConfig &&
    typeof firebaseConfig.apiKey === "string" &&
    firebaseConfig.apiKey !== "REPLACE_ME" &&
    firebaseConfig.projectId !== "REPLACE_ME"
  );
}
