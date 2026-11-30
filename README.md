# CaptionCraft — Hybrid AI Captions & Alt Text

**One photo in. A social-ready caption and screen-reader alt text out — written on-device when the device can, in the cloud when it can't.**

CaptionCraft is a web app for content creators, built for **#BuildHybridAI 2026**. Every photo a creator posts needs two pieces of writing: a caption people want to read, and alt text that lets blind and low-vision audiences in. Most photos get neither, because writing both is slow. CaptionCraft makes it one click — and it is built on the three problems hybrid inference actually has to solve:

- **🔒 Privacy** — first drafts of unreleased work are sensitive. When the caption is written on-device, the photo never leaves the machine: no upload, no queue, nothing to leak.
- **🎙️ Consistency** — hybrid's hidden flaw is that swapping the brain swaps the voice — and an unbranded post swaps the brand. CaptionCraft's **Voice Card** (below) briefs both engines identically, so a caption sounds like the same house voice whoever wrote it; its **Brand Kit** (below) then drops the creator's signature mark, sign-off and © line onto every exported post. One spec for the voice, one spec for the brand — every post.
- **⚡ Speed of delivery** — on-device answers in about a second with no network round trip, and every result is stamped with its **measured** time, so the speed claim is a receipt, not a slogan.

## The hybrid architecture

All AI inference flows through **Firebase AI Logic** — no other model API is called, anywhere. The SDK offers per-model inference modes; CaptionCraft creates a separate model instance per mode and routes explicitly, so the choice is inspectable in the code and visible in the UI:

```
                    ┌─────────────────────────────────────────────┐
   photo ─────────► │              HYBRID ROUTER                  │
                    │              (js/hybrid.js)                 │
                    └──────┬───────────────────────┬──────────────┘
                           │                       │
              Auto / On-device only          Auto (fallback) / Cloud
                           ▼                       ▼
              ┌─────────────────────┐   ┌─────────────────────┐
              │  Firebase AI Logic  │   │  Firebase AI Logic  │
              │  ONLY_ON_DEVICE     │   │  ONLY_IN_CLOUD      │
              │  → Gemini Nano      │   │  → Gemini 2.0       │
              │  (Chrome built-in   │   │  Flash-Lite (cloud) │
              │   AI, on the        │   │                     │
              │   user's machine)   │   │                     │
              └─────────────────────┘   └─────────────────────┘
                fast · private · free     everywhere · richest output
                photo never leaves
                the device
```

Routing modes, chosen per run:

| Mode | Behaviour |
|---|---|
| **Auto** | Try on-device first. Any on-device failure (no Nano, unsupported browser, error) falls back to the cloud — the result card says it happened and why. |
| **On-device only** | Privacy mode. If the device can't run Nano, the app says so honestly instead of silently uploading your photo. |
| **Cloud** | Straight to Gemini in the cloud. |

Every result is stamped with the brain that wrote it — **⚡ On-device · Gemini Nano · 0.8s**, **☁️ Cloud · Gemini · 2.6s** (times are measured around the actual engine call) — plus a plain-language privacy line, and a **Rich pass** button that sends an on-device draft to the cloud model for a stronger rewrite. A routing-path diagram and session stats at the top of the results panel make the switching legible at a glance. A clearly-labelled **demo control** can simulate a device without Nano so the fallback can be demonstrated on any machine.

## The Voice Card — how the voice survives the switch

The Voice Card is a single style spec the creator edits in the app (it persists locally):

- **Tone** — e.g. "Warm, confident, plain-spoken."
- **Caption structure** — e.g. "Hook line first, one vivid detail, gentle call to action last."
- **Hashtag policy** — none, up to 2, or up to 3.
- **Alt-text format** — what every alt text must contain and how it should read.
- **Banned words** — never used, on any result.

It drives both engines two ways, both in [`js/voice.js`](js/voice.js):

1. **One shared prompt builder.** `buildCaptionPrompt()` is the only caption prompt in the codebase. The router hands the *identical* string to the on-device model and the cloud model (this identity is unit-tested). The hybrid switch changes where the words are computed — never the brief they follow.
2. **Guardrails after generation.** Prompts ask; guardrails guarantee. Every result — either engine, rich pass, even demo output — passes through `applyVoiceGuardrails()`: banned words are removed and excess hashtags are trimmed to policy. When a guardrail fires, the result card says so.

The **"Caption with BOTH brains"** button runs the same photo through both engines back to back under the current Voice Card, so the consistency is something you can see, not just read about: two cards, same voice, different badges. If one brain can't run, its card says that honestly instead of being silently replaced.

## The Brand Kit — the signature survives the switch too

Consistency is more than voice: a creator's post carries her brand. The **Brand Kit** is a per-creator profile (several can be saved; they persist locally next to the Voice Card) holding:

- **Signature mark** — the creator's own PNG/SVG, uploaded in the panel and stored *only* in the browser as a data URL. It is never uploaded anywhere. With no image set, the creator's name is drawn as a text signature instead.
- **Placement + opacity** — any of the four corners, at the creator's chosen strength.
- **Sign-off line** — appended to the caption (e.g. "xo, June").
- **Credit line** — the small © line, with an on/off toggle.

**Export post-ready** (on every result card) produces one package: the photo with the mark composited in locally on a canvas (downloadable), the caption with sign-off and credit applied, and the alt text. Like the guardrails, the brand layer is a pipeline stage *after* generation — in [`js/brand.js`](js/brand.js) — so it lands **identically** on on-device, cloud, rich-pass and demo results alike. The engine wrote the words; the brand is the creator's, every time. Exported cards carry a ✒️ Brand Kit chip.

The app ships one neutral sample profile (a text signature for the sample creator) so the stage is visible out of the box — creators bring their own marks and profiles.

## Run it

It's a static site — no build step.

```bash
# from this folder
python3 -m http.server 8080
# then open http://localhost:8080 in Chrome
```

(Any static host works — Firebase Hosting, GitHub Pages, Netlify. Serve over HTTP(S): ES modules don't load from `file://`.)

### Demo mode (no setup)

With no Firebase config, the app runs in **demo mode**: the full UI, routing visualisation and badges work, and generated text comes from a small local simulation that is labelled as simulated on every single result. Nothing fake is ever presented as a real model output. Demo mode exists so the experience can be evaluated before any account is created.

### Go live (2 minutes)

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com), add a **Web app**, and paste the `firebaseConfig` it gives you into [`js/config.js`](js/config.js) (replace the `REPLACE_ME` values).
2. In the console: **Build → AI Logic → Get started**, choose the **Gemini Developer API** backend (free tier is fine).
3. **App Check** (required by Firebase AI Logic): register the web app under **Build → App Check** with reCAPTCHA Enterprise and put the site key in `appCheckSiteKey` in `js/config.js`.
   - *Local testing instead:* in Chrome DevTools, run `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`, reload, copy the printed debug token, and register it in **App Check → Apps → ⋮ → Manage debug tokens**. Debug tokens are accepted for hackathon submissions. **Never commit a debug token to this repo.**
4. Reload the app. The cloud pill turns green and every result is real inference through Firebase AI Logic.

### On-device requirements (for the ⚡ path)

On-device inference runs in **Chrome** on devices that support Gemini Nano. Per the Firebase team's guidance, enable it via `chrome://flags` → search **"Gemma 4 for Built-in AI"** → Enable, then restart Chrome; the model may need a short download the first time. The status pill at the top of the app reports what your browser says (available / downloadable / downloading / unavailable). On any other browser or device, Auto mode simply lands on the cloud — which is the point of hybrid.

## Project structure

```
index.html                  the app shell
css/styles.css              studio-dark theme; engine colours: green = on-device, blue = cloud, amber = demo
js/config.js                ← paste your Firebase config here (the only file you must edit)
js/firebase-engine.js       Firebase AI Logic integration: SDK load, App Check, on-device/cloud model calls
js/hybrid.js                the router: mode logic, fallback, compare-both-brains, result stamping (unit-tested)
js/voice.js                 the Voice Card: the single shared prompt builder + post-generation guardrails
js/brand.js                 the Brand Kit: per-creator profiles, caption sign-off/credit stage, canvas mark composite
js/probe.js                 Gemini Nano availability probe — display only, never used for inference
js/demo-engine.js           labelled local simulation used when no Firebase config exists
js/app.js                   UI controller: input, routing visual, results, session stats
assets/samples/             three built-in sample photos (self-drawn SVGs, no external assets)
docs/DEMO-VIDEO-SCRIPT.md   the ≤3-minute demo video script
docs/SUBMISSION-CHECKLIST.md  Devpost submission checklist with deadline math
docs/RULES-SNAPSHOT.md      the official requirements as verified on build night
```

## Testing

The router, response parser, Voice Card prompt builder and guardrails, Brand Kit (profile normalisation, caption brand stage, mark placement and composite), demo engine and availability normaliser are pure/injected modules, covered by a smoke suite (28 tests) you can run with Node:

```bash
npm test
```

(or open the app, pick a sample, and exercise all three modes — the routing diagram shows each path.)

## Privacy

In **On-device only** and successful **Auto** runs, your photo is processed by Gemini Nano on your own machine and is never uploaded. In **Cloud** runs (and Auto fallbacks, and Rich pass), the photo is sent to Gemini via Firebase AI Logic under Google's terms. Demo mode sends nothing anywhere. The app has no accounts, no analytics and no storage of your photos — results live in the page until you close it. Your Voice Card and Brand Kit persist only in your own browser's local storage (an uploaded signature mark is kept there as a data URL) and are never sent anywhere.

## Credits

Built by **Torch Digital** for #BuildHybridAI 2026.

<img src="assets/team/torch-logo.png" alt="Torch Digital" width="220" />

**Carlo Mark Spicola** — Founder, Torch Digital · **Katie Wilson** — Partner & Lead AI Strategist, Torch Digital

## License

Apache License 2.0 — see [LICENSE](LICENSE). Built for #BuildHybridAI 2026 (Firebase AI Logic hybrid inference hackathon).
