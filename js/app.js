/**
 * CaptionCraft — UI controller
 * ---------------------------------------------------------------------------
 * Wires the page to the hybrid router (js/hybrid.js). The router decides
 * which brain answers; this file only renders what the router reports —
 * engine badge, latency, fallback note, routing path — so what the user
 * sees is always what actually happened.
 */

import { isFirebaseConfigured, CLOUD_MODEL } from "./config.js";
import { createRouter, ENGINE_LABELS } from "./hybrid.js";
import { probeOnDevice, AVAILABILITY_TEXT } from "./probe.js";
import { simulateCaption, simulateEnhancement, nameColour, orientationOf } from "./demo-engine.js";
import { DEFAULT_VOICE_CARD } from "./voice.js";
import {
  normalizeBrandKit,
  applyBrandToCaption,
  compositeBrandMark,
  brandChipLabel,
  SAMPLE_BRAND_PROFILE,
} from "./brand.js";

/* ---------------- sample catalogue ---------------- */
const SAMPLES = {
  "june-fashion": {
    src: "assets/samples/sample-june-fashion.svg",
    label: "June's fashion flat-lay (sample)",
    sceneHint: "a fashion flat-lay on a blush pink background: a coral-red dress, nude strappy heels, sunglasses, a small cream handbag, a coffee cup and a smartphone",
  },
  "june-beauty": {
    src: "assets/samples/sample-june-beauty.svg",
    label: "June's beauty flat-lay (sample)",
    sceneHint: "a beauty flat-lay on a pale marble surface: a red lipstick, makeup brushes in a pink cup, an open powder compact, nail polish and a perfume bottle",
  },
  "beach-dog": {
    src: "assets/samples/sample-beach-dog.svg",
    label: "Beach dog (sample)",
    sceneHint: "a brown dog sitting on a sandy beach at sunset, facing a large orange sun over a teal sea, with a red ball beside it",
  },
};

/* ---------------- dom ---------------- */
const $ = (id) => document.getElementById(id);
const els = {
  nanoStatus: $("nano-status"),
  cloudStatus: $("cloud-status"),
  dropzone: $("dropzone"),
  fileInput: $("file-input"),
  previewWrap: $("preview-wrap"),
  previewImg: $("preview-img"),
  previewName: $("preview-name"),
  generateBtn: $("generate-btn"),
  compareBtn: $("compare-btn"),
  statusLine: $("status-line"),
  forceFallback: $("force-fallback"),
  voice: {
    tone: $("voice-tone"),
    structure: $("voice-structure"),
    hashtags: $("voice-hashtags"),
    alt: $("voice-alt"),
    banned: $("voice-banned"),
    reset: $("voice-reset"),
  },
  brand: {
    profile: $("brand-profile"),
    add: $("brand-add"),
    del: $("brand-delete"),
    name: $("brand-name"),
    markFile: $("brand-mark-file"),
    markPreview: $("brand-mark-preview"),
    markClear: $("brand-mark-clear"),
    placement: $("brand-placement"),
    opacity: $("brand-opacity"),
    opacityVal: $("brand-opacity-val"),
    signoff: $("brand-signoff"),
    credit: $("brand-credit"),
    creditOn: $("brand-credit-on"),
  },
  results: $("results"),
  emptyResults: $("empty-results"),
  route: {
    photo: $("route-photo"),
    device: $("route-device"),
    cloud: $("route-cloud"),
    result: $("route-result"),
  },
  stats: {
    device: $("stat-device"),
    cloud: $("stat-cloud"),
    demo: $("stat-demo"),
    avg: $("stat-avg"),
  },
};

/* ---------------- state ---------------- */
let current = null; // { dataUrl, meta: { sceneHint?, colours, orientation, fileName } }
const stats = {
  counts: { "on-device": 0, cloud: 0, demo: 0 },
  latencies: { "on-device": [], cloud: [], demo: [] },
};

/* ---------------- voice card ----------------
   One Voice Card drives BOTH engines (see js/voice.js). Edited here,
   persisted locally, passed into every router call unchanged. */
const VOICE_KEY = "captioncraft.voice";
let currentVoice = loadVoice();

function loadVoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_KEY) || "null");
    return saved ? { ...DEFAULT_VOICE_CARD, ...saved } : { ...DEFAULT_VOICE_CARD };
  } catch {
    return { ...DEFAULT_VOICE_CARD };
  }
}

function paintVoicePanel() {
  els.voice.tone.value = currentVoice.tone;
  els.voice.structure.value = currentVoice.structure;
  els.voice.hashtags.value = currentVoice.hashtagPolicy;
  els.voice.alt.value = currentVoice.altTextFormat;
  els.voice.banned.value = currentVoice.bannedWords;
}

function readVoicePanel() {
  currentVoice = {
    tone: els.voice.tone.value,
    structure: els.voice.structure.value,
    hashtagPolicy: els.voice.hashtags.value,
    altTextFormat: els.voice.alt.value,
    bannedWords: els.voice.banned.value,
  };
  try {
    localStorage.setItem(VOICE_KEY, JSON.stringify(currentVoice));
  } catch {
    /* private mode etc. — the panel still works for the session */
  }
}

for (const field of [els.voice.tone, els.voice.structure, els.voice.hashtags, els.voice.alt, els.voice.banned]) {
  field.addEventListener("input", readVoicePanel);
  field.addEventListener("change", readVoicePanel);
}
els.voice.reset.addEventListener("click", () => {
  currentVoice = { ...DEFAULT_VOICE_CARD };
  paintVoicePanel();
  readVoicePanel();
  setStatus("Voice Card reset to the house voice.");
});
paintVoicePanel();

/* ---------------- brand kit ----------------
   The brand half of Consistency (see js/brand.js). Profiles persist
   locally next to the Voice Card; the active profile is applied at
   EXPORT time — after generation — identically to every result. */
const BRAND_KEY = "captioncraft.brandkit";
let brandKit = loadBrandKit();

function loadBrandKit() {
  try {
    const saved = JSON.parse(localStorage.getItem(BRAND_KEY) || "null");
    if (saved) return normalizeBrandKit(saved);
  } catch {
    /* fall through to the seeded kit */
  }
  // First run: seed the one neutral sample profile so the stage is visible.
  return normalizeBrandKit({ profiles: [{ ...SAMPLE_BRAND_PROFILE }], activeId: SAMPLE_BRAND_PROFILE.id });
}

function saveBrandKit() {
  try {
    localStorage.setItem(BRAND_KEY, JSON.stringify(brandKit));
  } catch {
    setStatus("Brand Kit couldn't be saved in this browser (storage full?) — it still applies for this session.", true);
  }
}

function activeBrandProfile() {
  return (
    brandKit.profiles.find((p) => p.id === brandKit.activeId) ||
    brandKit.profiles[0] || { ...SAMPLE_BRAND_PROFILE }
  );
}

function paintBrandPanel() {
  els.brand.profile.innerHTML = "";
  for (const p of brandKit.profiles) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name || "Unnamed profile";
    els.brand.profile.appendChild(opt);
  }
  els.brand.profile.value = brandKit.activeId;
  els.brand.del.disabled = brandKit.profiles.length <= 1;
  paintBrandFields();
}

function paintBrandFields() {
  const p = activeBrandProfile();
  els.brand.name.value = p.name;
  els.brand.signoff.value = p.signOff;
  els.brand.credit.value = p.creditLine;
  els.brand.creditOn.checked = p.creditOn;
  els.brand.placement.value = p.placement;
  els.brand.opacity.value = String(Math.round(p.opacity * 100));
  els.brand.opacityVal.textContent = `${Math.round(p.opacity * 100)}%`;
  if (p.markDataUrl) {
    els.brand.markPreview.src = p.markDataUrl;
    els.brand.markPreview.hidden = false;
    els.brand.markClear.hidden = false;
  } else {
    els.brand.markPreview.hidden = true;
    els.brand.markClear.hidden = true;
  }
}

function readBrandPanel() {
  const p = activeBrandProfile();
  p.name = els.brand.name.value.trim();
  p.signOff = els.brand.signoff.value.trim();
  p.creditLine = els.brand.credit.value.trim();
  p.creditOn = els.brand.creditOn.checked;
  p.placement = els.brand.placement.value;
  p.opacity = Number(els.brand.opacity.value) / 100;
  els.brand.opacityVal.textContent = `${els.brand.opacity.value}%`;
  const selected = els.brand.profile.selectedOptions[0];
  if (selected) selected.textContent = p.name || "Unnamed profile";
  saveBrandKit();
}

for (const field of [els.brand.name, els.brand.signoff, els.brand.credit, els.brand.placement, els.brand.opacity, els.brand.creditOn]) {
  field.addEventListener("input", readBrandPanel);
  field.addEventListener("change", readBrandPanel);
}
els.brand.profile.addEventListener("change", () => {
  brandKit.activeId = els.brand.profile.value;
  saveBrandKit();
  paintBrandFields();
});
els.brand.add.addEventListener("click", () => {
  const id = `profile-${Date.now()}`;
  brandKit.profiles.push({
    id, name: "", signOff: "", creditLine: "", creditOn: true,
    placement: "bottom-right", opacity: 0.9, markDataUrl: null,
  });
  brandKit.activeId = id;
  saveBrandKit();
  paintBrandPanel();
  els.brand.name.focus();
  setStatus("New brand profile — give it a name, a sign-off and your signature mark.");
});
els.brand.del.addEventListener("click", () => {
  if (brandKit.profiles.length <= 1) return;
  brandKit.profiles = brandKit.profiles.filter((p) => p.id !== brandKit.activeId);
  brandKit.activeId = brandKit.profiles[0].id;
  saveBrandKit();
  paintBrandPanel();
  setStatus("Brand profile deleted.");
});
els.brand.markClear.addEventListener("click", () => {
  activeBrandProfile().markDataUrl = null;
  els.brand.markFile.value = "";
  saveBrandKit();
  paintBrandFields();
});
els.brand.markFile.addEventListener("change", async () => {
  const file = els.brand.markFile.files[0];
  if (!file || !/^image\//.test(file.type)) return;
  try {
    const raw = await readFileAsDataUrl(file);
    let dataUrl = raw;
    if (file.type !== "image/svg+xml") {
      // Downscale big raster marks so localStorage stays comfortable.
      const img = await loadImage(raw);
      const max = 512;
      const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      if (scale < 1) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round((img.naturalWidth || 1) * scale);
        canvas.height = Math.round((img.naturalHeight || 1) * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL("image/png");
      }
    }
    activeBrandProfile().markDataUrl = dataUrl; // stays in this browser — never uploaded
    saveBrandKit();
    paintBrandFields();
    setStatus("Signature mark saved locally — it will be composited onto exported photos.");
  } catch (err) {
    setStatus(`That mark couldn't be read: ${err.message}`, true);
  }
});
paintBrandPanel();

/** Measured-time label for badges: 812ms → "0.8s", 40ms → "<0.1s". */
function formatLatency(ms) {
  if (!ms || ms <= 0) return null;
  return ms < 100 ? "<0.1s" : `${(ms / 1000).toFixed(1)}s`;
}

/* ---------------- router ---------------- */
let routerPromise = null;
function getRouter() {
  if (!routerPromise) {
    routerPromise = (async () => {
      const demo = {
        caption: (meta) => simulateCaption(meta),
        enhance: (draft) => simulateEnhancement(draft),
      };
      if (!isFirebaseConfigured()) {
        return createRouter({ firebase: null, demo, cloudModel: CLOUD_MODEL });
      }
      // Lazy-load the Firebase engine ONLY when a real config exists.
      const fb = await import("./firebase-engine.js");
      return createRouter({
        firebase: {
          captionOnDevice: fb.captionOnDevice,
          captionInCloud: fb.captionInCloud,
          enhanceInCloud: fb.enhanceInCloud,
        },
        demo,
        cloudModel: CLOUD_MODEL,
      });
    })();
  }
  return routerPromise;
}

/* ---------------- status pills ---------------- */
async function initStatusPills() {
  const availability = await probeOnDevice(window);
  els.nanoStatus.textContent = AVAILABILITY_TEXT[availability];
  els.nanoStatus.classList.add(
    availability === "available" ? "is-good" : availability === "unavailable" ? "is-bad" : "is-warn"
  );
  if (isFirebaseConfigured()) {
    els.cloudStatus.textContent = "Cloud: Firebase configured — live";
    els.cloudStatus.classList.add("is-good");
  } else {
    els.cloudStatus.textContent = "Demo mode — add a Firebase config for live inference";
    els.cloudStatus.classList.add("is-warn");
  }
}

/* ---------------- image handling ---------------- */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That image could not be loaded."));
    img.src = src;
  });
}

/** Rasterise any image source to a JPEG data URL (max 1024px) + sample its colours. */
async function rasterize(src, fileName, sceneHint) {
  const img = await loadImage(src);
  const naturalW = img.naturalWidth || 800;
  const naturalH = img.naturalHeight || 600;
  const scale = Math.min(1, 1024 / Math.max(naturalW, naturalH));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return {
    dataUrl,
    meta: {
      sceneHint: sceneHint || undefined,
      fileName,
      orientation: orientationOf(naturalW, naturalH),
      colours: dominantColours(ctx, w, h),
    },
  };
}

/** Crude dominant-colour read: average a 6×6 grid, name the two most common tones. */
function dominantColours(ctx, w, h) {
  try {
    const counts = new Map();
    const cells = 6;
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++) {
        const cw = Math.floor(w / cells);
        const ch = Math.floor(h / cells);
        const data = ctx.getImageData(gx * cw, gy * ch, cw, ch).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 16) {
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        }
        if (!n) continue;
        const name = nameColour([Math.round(r / n), Math.round(g / n), Math.round(b / n)]);
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
  } catch {
    return [];
  }
}

async function setCurrentImage(image) {
  current = image;
  els.previewImg.src = image.dataUrl;
  els.previewName.textContent = image.meta.fileName || "Selected photo";
  els.previewWrap.hidden = false;
  els.generateBtn.disabled = false;
  els.compareBtn.disabled = false;
  setStatus("Photo ready. Choose a brain and hit “Write my caption”.");
  resetRoute();
  markRoute("photo", "is-used-device");
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("That file could not be read."));
    reader.readAsDataURL(file);
  });
}

async function handleFile(file) {
  if (!file || !/^image\//.test(file.type)) {
    setStatus("Please choose an image file.", true);
    return;
  }
  try {
    const raw = await readFileAsDataUrl(file);
    await setCurrentImage(await rasterize(raw, file.name, undefined));
  } catch (err) {
    setStatus(err.message, true);
  }
}

/* ---------------- routing visual + stats ---------------- */
function markRoute(node, cls) {
  const el = els.route[node];
  el.classList.remove("is-active", "is-used-device", "is-used-cloud", "is-skipped", "is-failed");
  if (cls) el.classList.add(cls);
}
function resetRoute() {
  for (const node of Object.keys(els.route)) markRoute(node, null);
}

function paintRoute(result, { forceFallback }) {
  markRoute("photo", "is-used-device");
  if (result.engine === "on-device") {
    markRoute("device", "is-used-device");
    markRoute("cloud", "is-skipped");
  } else if (result.engine === "cloud") {
    markRoute("device", result.fellBack ? (forceFallback ? "is-skipped" : "is-failed") : "is-skipped");
    markRoute("cloud", "is-used-cloud");
  } else {
    markRoute("device", "is-skipped");
    markRoute("cloud", "is-skipped");
  }
  markRoute("result", result.engine === "cloud" ? "is-used-cloud" : "is-used-device");
}

function recordStats(result) {
  stats.counts[result.engine] = (stats.counts[result.engine] || 0) + 1;
  if (result.latencyMs) stats.latencies[result.engine].push(result.latencyMs);
  els.stats.device.textContent = `On-device × ${stats.counts["on-device"]}`;
  els.stats.cloud.textContent = `Cloud × ${stats.counts.cloud}`;
  els.stats.demo.textContent = `Demo × ${stats.counts.demo}`;
  const all = Object.entries(stats.latencies)
    .filter(([, v]) => v.length)
    .map(([k, v]) => `${k}: ${(v.reduce((a, b) => a + b, 0) / v.length / 1000).toFixed(1)}s`);
  els.stats.avg.textContent = all.length ? `Avg latency — ${all.join(" · ")}` : "Avg latency: —";
}

/* ---------------- results ---------------- */
const PRIVACY_LINES = {
  "on-device": ["🔒 Private run — the photo never left this device.", "private"],
  cloud: ["☁️ Cloud run — the photo was sent to Gemini in Google Cloud.", "shared"],
  demo: ["🧪 Demo run — simulated locally; no model was called and nothing was sent anywhere.", "demo"],
};

function renderResult(result, { isEnhancement = false } = {}) {
  els.emptyResults.hidden = true;
  const card = document.createElement("article");
  card.className = `result-card engine-${result.engine}`;

  const head = document.createElement("div");
  head.className = "result-head";
  const badge = document.createElement("span");
  badge.className = `badge engine-${result.engine}`;
  // SPEED PILLAR: the badge carries the measured time of the actual run.
  const latency = formatLatency(result.latencyMs);
  badge.textContent =
    (isEnhancement ? "Rich pass · " : "") +
    ENGINE_LABELS[result.engine] +
    (latency ? ` · ${latency}` : "");
  head.appendChild(badge);
  if (result.fellBack) {
    const chip = document.createElement("span");
    chip.className = "chip fellback";
    chip.textContent = "↪ fell back to cloud";
    head.appendChild(chip);
  }
  const modelChip = document.createElement("span");
  modelChip.className = "chip";
  modelChip.textContent = result.model;
  head.appendChild(modelChip);
  // CONSISTENCY PILLAR: every card shows the Voice Card governed it, and
  // calls out any guardrail that actually fired on this result.
  const voiceChip = document.createElement("span");
  voiceChip.className = "chip voice";
  voiceChip.textContent = "🎙️ Voice Card applied";
  head.appendChild(voiceChip);
  const g = result.guardrails || { removedBanned: [], trimmedHashtags: 0 };
  if (g.removedBanned.length || g.trimmedHashtags) {
    const gChip = document.createElement("span");
    gChip.className = "chip guardrail";
    const parts = [];
    if (g.removedBanned.length) parts.push(`removed banned word${g.removedBanned.length > 1 ? "s" : ""}: ${g.removedBanned.join(", ")}`);
    if (g.trimmedHashtags) parts.push(`trimmed ${g.trimmedHashtags} hashtag${g.trimmedHashtags > 1 ? "s" : ""} to policy`);
    gChip.textContent = `🛡️ Guardrails: ${parts.join(" · ")}`;
    head.appendChild(gChip);
  }
  card.appendChild(head);

  if (current) {
    const thumb = document.createElement("img");
    thumb.className = "result-thumb";
    thumb.src = current.dataUrl;
    thumb.alt = result.altText || "Captioned photo";
    card.appendChild(thumb);
  }

  const capLabel = document.createElement("p");
  capLabel.className = "result-label";
  capLabel.textContent = "Caption";
  const cap = document.createElement("p");
  cap.className = "result-text";
  cap.textContent = result.caption;
  card.append(capLabel, cap);

  if (result.altText) {
    const altLabel = document.createElement("p");
    altLabel.className = "result-label";
    altLabel.textContent = "Alt text (for screen readers)";
    const alt = document.createElement("p");
    alt.className = "result-alt";
    alt.textContent = result.altText;
    card.append(altLabel, alt);
  }

  const [privacyText, privacyCls] = PRIVACY_LINES[result.engine];
  const privacy = document.createElement("p");
  privacy.className = `result-privacy ${privacyCls}`;
  privacy.textContent = privacyText;
  card.appendChild(privacy);

  if (result.note) {
    const note = document.createElement("p");
    note.className = "result-note";
    note.textContent = result.note;
    card.appendChild(note);
  }

  const actions = document.createElement("div");
  actions.className = "result-actions";
  actions.appendChild(copyButton("Copy caption", result.caption));
  if (result.altText) actions.appendChild(copyButton("Copy alt text", result.altText));
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "btn brand-export";
  exportBtn.textContent = "✒️ Export post-ready";
  exportBtn.addEventListener("click", () => exportPostReady(result, card, actions, exportBtn));
  actions.appendChild(exportBtn);
  if (!isEnhancement && result.engine !== "cloud") {
    const enhanceBtn = document.createElement("button");
    enhanceBtn.type = "button";
    enhanceBtn.className = "btn enhance";
    enhanceBtn.textContent = "☁️ Rich pass — upgrade with the cloud";
    enhanceBtn.addEventListener("click", () => runEnhancement(result, enhanceBtn));
    actions.appendChild(enhanceBtn);
  }
  card.appendChild(actions);

  els.results.prepend(card);
}

/* ---------------- export: the brand stage ----------------
   One package, post-ready: (a) the photo with the signature mark
   composited at the profile's corner/opacity, (b) the caption with the
   sign-off + credit line applied, (c) the alt text. The brand layer
   runs AFTER generation, so it lands identically on on-device, cloud,
   rich-pass and demo results alike. */
async function exportPostReady(result, card, actions, btn) {
  if (!current) return;
  const profile = activeBrandProfile();
  btn.disabled = true;
  btn.textContent = "✒️ Branding…";
  try {
    const branded = applyBrandToCaption(result.caption, profile);
    const photoImg = await loadImage(current.dataUrl);
    let markImg = null;
    if (profile.markDataUrl) {
      try {
        markImg = await loadImage(profile.markDataUrl);
      } catch {
        markImg = null; // unreadable mark → fall back to the text signature
      }
    }
    const canvas = compositeBrandMark(photoImg, markImg, profile, () => document.createElement("canvas"));
    const imgUrl = canvas.toDataURL("image/png");

    const head = card.querySelector(".result-head");
    if (head && !head.querySelector(".chip.brand")) {
      const chip = document.createElement("span");
      chip.className = "chip brand";
      chip.textContent = brandChipLabel(profile);
      head.appendChild(chip);
    }

    const old = card.querySelector(".export-block");
    if (old) old.remove();
    const block = document.createElement("div");
    block.className = "export-block";
    const img = document.createElement("img");
    img.className = "export-img";
    img.src = imgUrl;
    img.alt = result.altText || "Branded, post-ready photo";
    block.appendChild(img);
    const capLabel = document.createElement("p");
    capLabel.className = "result-label";
    capLabel.textContent = "Post-ready caption (brand applied)";
    const capText = document.createElement("p");
    capText.className = "result-text export-text";
    capText.textContent = branded.text;
    block.append(capLabel, capText);
    if (result.altText) {
      const altLabel = document.createElement("p");
      altLabel.className = "result-label";
      altLabel.textContent = "Alt text";
      const altText = document.createElement("p");
      altText.className = "result-alt";
      altText.textContent = result.altText;
      block.append(altLabel, altText);
    }
    const exportActions = document.createElement("div");
    exportActions.className = "result-actions";
    const download = document.createElement("a");
    download.className = "btn";
    download.href = imgUrl;
    download.download = "captioncraft-post.png";
    download.textContent = "Download branded photo";
    exportActions.appendChild(download);
    exportActions.appendChild(copyButton("Copy post text", branded.text));
    block.appendChild(exportActions);
    card.insertBefore(block, actions);
    setStatus(
      `Post-ready export built — ${profile.name ? `${profile.name}'s` : "your"} signature, sign-off and credit line applied. Same brand, whichever brain wrote it.`
    );
  } catch (err) {
    setStatus(`Export failed: ${err.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "✒️ Export post-ready";
  }
}

function copyButton(label, text) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn";
  btn.textContent = label;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied ✓";
      setTimeout(() => (btn.textContent = label), 1500);
    } catch {
      setStatus("Copy failed — your browser blocked clipboard access.", true);
    }
  });
  return btn;
}

/* ---------------- actions ---------------- */
function setStatus(message, isError = false) {
  els.statusLine.textContent = message;
  els.statusLine.classList.toggle("is-error", isError);
}

function selectedMode() {
  const checked = document.querySelector('input[name="mode"]:checked');
  return checked ? checked.value : "auto";
}

async function runGenerate() {
  if (!current) return;
  const mode = selectedMode();
  const forceFallback = els.forceFallback.checked;
  els.generateBtn.disabled = true;
  setStatus("Thinking… watch the routing path above the results.");
  resetRoute();
  markRoute("photo", "is-used-device");
  markRoute(mode === "cloud" ? "cloud" : "device", "is-active");
  try {
    const router = await getRouter();
    const result = await router.caption({
      imageDataUrl: current.dataUrl,
      imageMeta: current.meta,
      mode,
      forceFallback,
      voice: currentVoice,
    });
    paintRoute(result, { forceFallback });
    renderResult(result);
    recordStats(result);
    setStatus(`Done — written by ${ENGINE_LABELS[result.engine]}.`);
  } catch (err) {
    markRoute("device", mode === "cloud" ? "is-skipped" : "is-failed");
    if (mode === "cloud") markRoute("cloud", "is-failed");
    setStatus(
      mode === "device"
        ? `On-device couldn't run here (${err.message}). That's the honest limit of On-device only mode — switch to Auto and the cloud will catch it.`
        : `Something went wrong: ${err.message}`,
      true
    );
  } finally {
    els.generateBtn.disabled = false;
  }
}

async function runEnhancement(originalResult, btn) {  if (!current) return;
  btn.disabled = true;
  btn.textContent = "☁️ Enhancing…";
  try {
    const router = await getRouter();
    const result = await router.enhance({
      imageDataUrl: current.dataUrl,
      draftCaption: originalResult.caption,
      voice: currentVoice,
    });
    renderResult(result, { isEnhancement: true });
    recordStats(result);
    setStatus("Rich pass added above the original — compare the two brains.");
  } catch (err) {
    setStatus(`Rich pass failed: ${err.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "☁️ Rich pass — upgrade with the cloud";
  }
}

/* ---------------- compare: both brains, one voice ---------------- */
function renderCompareError(side, message) {
  els.emptyResults.hidden = true;
  const card = document.createElement("article");
  card.className = "result-card engine-error";
  const head = document.createElement("div");
  head.className = "result-head";
  const badge = document.createElement("span");
  badge.className = "badge engine-error";
  badge.textContent = side === "device" ? "On-device · couldn't run" : "Cloud · couldn't run";
  head.appendChild(badge);
  const text = document.createElement("p");
  text.className = "result-text";
  text.textContent = `This brain couldn't caption the photo here: ${message}. The other card shows the brain that could — nothing was silently swapped.`;
  card.append(head, text);
  els.results.prepend(card);
}

async function runCompare() {
  if (!current) return;
  els.compareBtn.disabled = true;
  els.generateBtn.disabled = true;
  setStatus("Running BOTH brains on the same photo, same Voice Card…");
  try {
    const router = await getRouter();
    const [deviceResult, cloudResult] = await router.compare({
      imageDataUrl: current.dataUrl,
      imageMeta: current.meta,
      voice: currentVoice,
    });
    // Render cloud first so the on-device card lands on top.
    for (const r of [cloudResult, deviceResult]) {
      if (r.error) {
        renderCompareError(r.compareSide, r.error);
      } else {
        renderResult(r);
        recordStats(r);
      }
    }
    setStatus("Compare done — same photo, same Voice Card, two brains. Read both cards: the voice holds, the badge changes.");
  } catch (err) {
    setStatus(`Compare failed: ${err.message}`, true);
  } finally {
    els.compareBtn.disabled = false;
    els.generateBtn.disabled = false;
  }
}

/* ---------------- wiring ---------------- */
els.dropzone.addEventListener("click", () => els.fileInput.click());
els.dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.fileInput.click();
  }
});
els.fileInput.addEventListener("change", () => handleFile(els.fileInput.files[0]));
for (const evt of ["dragenter", "dragover"]) {
  els.dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    els.dropzone.classList.add("is-dragging");
  });
}
for (const evt of ["dragleave", "drop"]) {
  els.dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("is-dragging");
  });
}
els.dropzone.addEventListener("drop", (e) => handleFile(e.dataTransfer.files[0]));

document.querySelectorAll(".sample-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll(".sample-btn").forEach((b) => b.classList.remove("is-selected"));
    btn.classList.add("is-selected");
    const sample = SAMPLES[btn.dataset.sample];
    if (!sample) return;
    try {
      await setCurrentImage(await rasterize(sample.src, sample.label, sample.sceneHint));
    } catch (err) {
      setStatus(err.message, true);
    }
  });
});

els.generateBtn.addEventListener("click", runGenerate);
els.compareBtn.addEventListener("click", runCompare);

initStatusPills();
