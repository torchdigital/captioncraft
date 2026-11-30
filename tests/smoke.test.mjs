/**
 * CaptionCraft smoke tests — run with:  npm test   (or: node --test tests/)
 *
 * Covers the pure / dependency-injected modules a judge can verify without
 * any Firebase account: the hybrid router in all three modes (including
 * the Auto fallback and the demo-control fallback), the response parser,
 * the demo engine, and the on-device availability normaliser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createRouter, parseCaptionResponse } from "../js/hybrid.js";
import { simulateCaption, simulateEnhancement, nameColour, orientationOf } from "../js/demo-engine.js";
import { normalizeAvailability, probeOnDevice } from "../js/probe.js";
import { buildCaptionPrompt, applyVoiceGuardrails, parseBannedWords, DEFAULT_VOICE_CARD } from "../js/voice.js";
import {
  normalizeBrandProfile,
  normalizeBrandKit,
  applyBrandToCaption,
  markPlacementRect,
  compositeBrandMark,
  SAMPLE_BRAND_PROFILE,
} from "../js/brand.js";

const DEMO = {
  caption: (meta) => simulateCaption(meta),
  enhance: (draft) => simulateEnhancement(draft),
};
const SAMPLE_META = { sceneHint: "a dog on a beach", colours: ["warm orange"], orientation: "landscape" };
const IMG = "data:image/jpeg;base64,AAAA";

/* ---------- parser ---------- */
test("parser splits CAPTION:/ALT: replies", () => {
  const out = parseCaptionResponse("CAPTION: Golden hour, good boy.\nALT: A dog on sand.");
  assert.equal(out.caption, "Golden hour, good boy.");
  assert.equal(out.altText, "A dog on sand.");
});

test("parser tolerates a loose reply", () => {
  const out = parseCaptionResponse("Just a caption with no labels");
  assert.equal(out.caption, "Just a caption with no labels");
  assert.equal(out.altText, "");
});

/* ---------- router: demo mode ---------- */
test("demo mode returns a labelled simulated result", async () => {
  const router = createRouter({ firebase: null, demo: DEMO });
  const r = await router.caption({ imageDataUrl: IMG, imageMeta: SAMPLE_META, mode: "auto" });
  assert.equal(r.engine, "demo");
  assert.match(r.model, /simulation/i);
  assert.match(r.caption, /dog on a beach/i);
});

/* ---------- router: firebase modes ---------- */
const okFirebase = {
  captionOnDevice: async () => "CAPTION: From the device.\nALT: Device alt.",
  captionInCloud: async () => "CAPTION: From the cloud.\nALT: Cloud alt.",
  enhanceInCloud: async () => "CAPTION: Richer caption.\nALT: Richer alt.",
};
const noDeviceFirebase = {
  ...okFirebase,
  captionOnDevice: async () => {
    throw new Error("on-device model unavailable");
  },
};

test("auto mode uses on-device when it works", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const r = await router.caption({ imageDataUrl: IMG, mode: "auto" });
  assert.equal(r.engine, "on-device");
  assert.equal(r.fellBack, false);
});

test("auto mode falls back to cloud when on-device fails", async () => {
  const router = createRouter({ firebase: noDeviceFirebase, demo: DEMO });
  const r = await router.caption({ imageDataUrl: IMG, mode: "auto" });
  assert.equal(r.engine, "cloud");
  assert.equal(r.fellBack, true);
  assert.match(r.note, /couldn't take this one/i);
});

test("device-only mode surfaces the failure honestly", async () => {
  const router = createRouter({ firebase: noDeviceFirebase, demo: DEMO });
  await assert.rejects(() => router.caption({ imageDataUrl: IMG, mode: "device" }), /unavailable/);
});

test("cloud mode goes straight to cloud", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const r = await router.caption({ imageDataUrl: IMG, mode: "cloud" });
  assert.equal(r.engine, "cloud");
  assert.equal(r.fellBack, false);
});

test("demo control demonstrates the fallback, labelled as a demonstration", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const r = await router.caption({ imageDataUrl: IMG, mode: "auto", forceFallback: true });
  assert.equal(r.engine, "cloud");
  assert.equal(r.fellBack, true);
  assert.match(r.note, /Demo control ON/);
});

test("rich pass routes to the cloud model", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const r = await router.enhance({ imageDataUrl: IMG, draftCaption: "Draft." });
  assert.equal(r.engine, "cloud");
  assert.match(r.caption, /Richer caption/);
});

/* ---------- voice card: consistency pillar ---------- */
const VOICE = { ...DEFAULT_VOICE_CARD, tone: "Dry and witty.", bannedWords: "epic, must-have" };

test("both engines receive the IDENTICAL Voice Card prompt", async () => {
  const seen = [];
  const capturing = {
    captionOnDevice: async (_img, prompt) => { seen.push(prompt); return "CAPTION: D.\nALT: D alt."; },
    captionInCloud: async (_img, prompt) => { seen.push(prompt); return "CAPTION: C.\nALT: C alt."; },
    enhanceInCloud: async () => "CAPTION: E.\nALT: E alt.",
  };
  const router = createRouter({ firebase: capturing, demo: DEMO });
  await router.caption({ imageDataUrl: IMG, mode: "device", voice: VOICE });
  await router.caption({ imageDataUrl: IMG, mode: "cloud", voice: VOICE });
  assert.equal(seen.length, 2);
  assert.equal(seen[0], seen[1]); // one brief, both brains — the consistency mechanism
  assert.match(seen[0], /Dry and witty/);
  assert.match(seen[0], /Never use these words: epic, must-have/);
  assert.equal(seen[0], buildCaptionPrompt(VOICE));
});

test("guardrails strip banned words and enforce the hashtag cap on any engine", async () => {
  const wild = {
    ...okFirebase,
    captionOnDevice: async () => "CAPTION: An epic sunset #sun #sea #sky\nALT: Epic view.",
  };
  const router = createRouter({ firebase: wild, demo: DEMO });
  const voice = { ...DEFAULT_VOICE_CARD, hashtagPolicy: "none", bannedWords: "epic" };
  const r = await router.caption({ imageDataUrl: IMG, mode: "device", voice });
  assert.doesNotMatch(r.caption, /epic/i);
  assert.doesNotMatch(r.caption, /#/);
  assert.deepEqual(r.guardrails.removedBanned, ["epic"]);
  assert.equal(r.guardrails.trimmedHashtags, 3);
});

test("guardrail hashtag cap keeps the first N tags", () => {
  const out = applyVoiceGuardrails("Nice #one #two #three #four", { ...DEFAULT_VOICE_CARD, hashtagPolicy: "up-to-2" });
  assert.match(out.text, /#one #two/);
  assert.equal(out.trimmedHashtags, 2);
  assert.deepEqual(parseBannedWords(" Epic, cheap ,, wow "), ["epic", "cheap", "wow"]);
});

test("compare runs both brains on the same photo under one voice", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const [device, cloud] = await router.compare({ imageDataUrl: IMG, voice: VOICE });
  assert.equal(device.engine, "on-device");
  assert.equal(device.compareSide, "device");
  assert.equal(cloud.engine, "cloud");
  assert.equal(cloud.compareSide, "cloud");
});

test("compare reports a dead brain honestly instead of swapping it", async () => {
  const router = createRouter({ firebase: noDeviceFirebase, demo: DEMO });
  const [device, cloud] = await router.compare({ imageDataUrl: IMG });
  assert.equal(device.engine, null);
  assert.match(device.error, /unavailable/);
  assert.equal(cloud.engine, "cloud");
});

test("demo-mode compare labels both passes as simulations", async () => {
  const router = createRouter({ firebase: null, demo: DEMO });
  const [device, cloud] = await router.compare({ imageDataUrl: IMG, imageMeta: SAMPLE_META });
  assert.equal(device.engine, "demo");
  assert.equal(cloud.engine, "demo");
  assert.match(device.note, /ON-DEVICE pass/);
  assert.match(cloud.note, /CLOUD pass/);
});

/* ---------- demo engine ---------- */
test("demo engine builds scene captions from hints", () => {
  const out = simulateCaption(SAMPLE_META);
  assert.match(out.caption, /dog on a beach/i);
  assert.match(out.altText, /landscape/i);
});

test("colour naming and orientation helpers", () => {
  assert.equal(nameColour([220, 60, 40]), "red");
  assert.equal(nameColour([40, 90, 200]), "blue");
  assert.equal(nameColour([240, 240, 240]), "white");
  assert.equal(orientationOf(1600, 900), "landscape");
  assert.equal(orientationOf(900, 1600), "portrait");
  assert.equal(orientationOf(1000, 1000), "square");
});

/* ---------- brand kit: the brand half of consistency ---------- */
const BRAND = { name: "June", signOff: "xo, June", creditLine: "© 2026 June", creditOn: true, placement: "bottom-right", opacity: 0.9, markDataUrl: null };

test("brand profile normalisation coerces, clamps and defaults", () => {
  const p = normalizeBrandProfile({ name: "  June  ", placement: "middle", opacity: 5, creditOn: false });
  assert.equal(p.name, "June");
  assert.equal(p.placement, "bottom-right"); // unknown placement → default corner
  assert.equal(p.opacity, 1); // clamped to the top of the range
  assert.equal(p.creditOn, false); // an explicit off survives
  assert.equal(normalizeBrandProfile({ opacity: 0.02 }).opacity, 0.1); // clamped to the floor
  assert.equal(normalizeBrandProfile({ opacity: "soon" }).opacity, 0.9); // junk → default
  assert.equal(normalizeBrandProfile(null).placement, "bottom-right");
  assert.equal(SAMPLE_BRAND_PROFILE.name, "June"); // the shipped sample profile
});

test("a signature mark is only ever a local image data URL", () => {
  assert.equal(normalizeBrandProfile({ markDataUrl: "https://example.com/mark.png" }).markDataUrl, null);
  assert.equal(normalizeBrandProfile({ markDataUrl: "data:text/html;base64,AAAA" }).markDataUrl, null);
  assert.equal(
    normalizeBrandProfile({ markDataUrl: "data:image/png;base64,AAAA" }).markDataUrl,
    "data:image/png;base64,AAAA"
  );
});

test("brand kit persistence shape: profiles + a valid activeId", () => {
  const kit = normalizeBrandKit({ profiles: [{ name: "A" }, { id: "b2", name: "B" }], activeId: "b2" });
  assert.equal(kit.profiles.length, 2);
  assert.equal(kit.profiles[0].id, "profile-1"); // missing id gets a stable positional one
  assert.equal(kit.activeId, "b2");
  const stale = normalizeBrandKit({ profiles: [{ id: "x", name: "X" }], activeId: "gone" });
  assert.equal(stale.activeId, "x"); // stale pointer falls back to the first profile
  assert.deepEqual(normalizeBrandKit(null), { profiles: [], activeId: null });
  // round-trips through JSON exactly as localStorage would store it
  assert.deepEqual(normalizeBrandKit(JSON.parse(JSON.stringify(kit))), kit);
});

test("brand caption stage appends the sign-off and the credit line", () => {
  const out = applyBrandToCaption("Golden hour, good boy.", BRAND);
  assert.equal(out.text, "Golden hour, good boy.\nxo, June\n© 2026 June");
  assert.deepEqual(out.applied, ["signOff", "credit"]);
});

test("brand caption stage respects the credit toggle and never duplicates", () => {
  const off = applyBrandToCaption("Hi.", { ...BRAND, creditOn: false });
  assert.equal(off.text, "Hi.\nxo, June");
  assert.deepEqual(off.applied, ["signOff"]);
  const branded = applyBrandToCaption("Golden hour, good boy.", BRAND).text;
  const again = applyBrandToCaption(branded, BRAND); // re-export must not stack lines
  assert.equal(again.text, branded);
  assert.deepEqual(again.applied, []);
  const bare = applyBrandToCaption("Plain.", { ...BRAND, signOff: "", creditLine: "" });
  assert.equal(bare.text, "Plain.");
});

test("brand lands IDENTICALLY on both brains' results", async () => {
  const router = createRouter({ firebase: okFirebase, demo: DEMO });
  const [device, cloud] = await router.compare({ imageDataUrl: IMG, voice: VOICE });
  const suffix = "\nxo, June\n© 2026 June";
  assert.ok(applyBrandToCaption(device.caption, BRAND).text.endsWith(suffix));
  assert.ok(applyBrandToCaption(cloud.caption, BRAND).text.endsWith(suffix));
  // …and on a demo-mode result too — the stage is engine-blind by design
  const demoRouter = createRouter({ firebase: null, demo: DEMO });
  const demoResult = await demoRouter.caption({ imageDataUrl: IMG, imageMeta: SAMPLE_META, mode: "auto" });
  assert.ok(applyBrandToCaption(demoResult.caption, BRAND).text.endsWith(suffix));
});

test("mark placement rect covers all four corners", () => {
  assert.deepEqual(markPlacementRect(1000, 800, 240, 120, "bottom-right", 24), { x: 736, y: 656 });
  assert.deepEqual(markPlacementRect(1000, 800, 240, 120, "bottom-left", 24), { x: 24, y: 656 });
  assert.deepEqual(markPlacementRect(1000, 800, 240, 120, "top-right", 24), { x: 736, y: 24 });
  assert.deepEqual(markPlacementRect(1000, 800, 240, 120, "top-left", 24), { x: 24, y: 24 });
});

/** A recording fake canvas — the composite is tested without a browser. */
function fakeCanvasKit() {
  const calls = [];
  const ctx = {
    globalAlpha: 1, font: "", fillStyle: "", shadowColor: "", shadowBlur: 0, textAlign: "", textBaseline: "",
    drawImage: (...args) => calls.push({ op: "drawImage", args, alpha: ctx.globalAlpha }),
    fillText: (...args) => calls.push({ op: "fillText", args, alpha: ctx.globalAlpha }),
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,FAKE" };
  return { calls, ctx, canvas, create: () => canvas };
}
const PHOTO = { naturalWidth: 1000, naturalHeight: 800, width: 1000, height: 800 };
const MARK = { naturalWidth: 200, naturalHeight: 100, width: 200, height: 100 };

test("composite draws the photo full-frame, then the mark at corner + opacity", () => {
  const kit = fakeCanvasKit();
  const canvas = compositeBrandMark(PHOTO, MARK, { ...BRAND, opacity: 0.5 }, kit.create);
  assert.equal(canvas.width, 1000);
  assert.equal(canvas.height, 800);
  assert.equal(kit.calls.length, 2);
  assert.deepEqual(kit.calls[0].args, [PHOTO, 0, 0, 1000, 800]);
  assert.equal(kit.calls[0].alpha, 1);
  // mark: 24% of photo width = 240, aspect kept → 120 high; margin 24 → (736, 656)
  assert.deepEqual(kit.calls[1].args, [MARK, 736, 656, 240, 120]);
  assert.equal(kit.calls[1].alpha, 0.5); // the profile's opacity, on the mark only
  assert.equal(kit.ctx.globalAlpha, 1); // …and restored afterwards
});

test("composite falls back to a text signature when no mark image is set", () => {
  const kit = fakeCanvasKit();
  compositeBrandMark(PHOTO, null, { ...BRAND, placement: "bottom-left" }, kit.create);
  assert.equal(kit.calls.length, 2);
  assert.equal(kit.calls[1].op, "fillText");
  assert.equal(kit.calls[1].args[0], "June"); // the creator's name IS the signature
  assert.equal(kit.calls[1].args[1], 24); // left margin
  assert.equal(kit.calls[1].args[2], 776); // baseline at the bottom margin
  assert.equal(kit.ctx.textAlign, "left");
  assert.equal(kit.ctx.textBaseline, "bottom");
});

/* ---------- probe ---------- */
test("availability normaliser handles every shipped shape", () => {
  assert.equal(normalizeAvailability("available"), "available");
  assert.equal(normalizeAvailability("readily"), "available");
  assert.equal(normalizeAvailability("after-download"), "downloadable");
  assert.equal(normalizeAvailability({ available: "no" }), "unavailable");
  assert.equal(normalizeAvailability(null), "unknown");
  assert.equal(normalizeAvailability(42), "unknown");
});

test("probe never throws and reports missing API as unavailable", async () => {
  assert.equal(await probeOnDevice({}), "unavailable");
  assert.equal(
    await probeOnDevice({ LanguageModel: { availability: async () => "available" } }),
    "available"
  );
  assert.equal(
    await probeOnDevice({
      ai: { languageModel: { capabilities: async () => ({ available: "after-download" }) } },
    }),
    "downloadable"
  );
  assert.equal(
    await probeOnDevice({
      LanguageModel: {
        availability: async () => {
          throw new Error("boom");
        },
      },
    }),
    "unknown"
  );
});
