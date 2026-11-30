/**
 * CaptionCraft — the Brand Kit
 * ---------------------------------------------------------------------------
 * THE BRAND HALF OF THE CONSISTENCY PILLAR. The Voice Card (js/voice.js)
 * keeps the WORDS in one house voice whichever brain writes them. The
 * Brand Kit does the same job for the LOOK of the finished post: every
 * creator has a signature, and every post that leaves the app should
 * carry it — the same way, every time.
 *
 * It is a pipeline stage AFTER generation, exactly like the voice
 * guardrails, so it applies identically to every result:
 *
 *   - on-device, cloud, rich-pass and demo results all get the same
 *     sign-off line and credit line appended to the caption;
 *   - the creator's signature mark is composited onto the photo at the
 *     chosen corner and opacity, locally, on a canvas — the mark image
 *     is stored only in the browser (localStorage, as a data URL) and
 *     is never uploaded anywhere;
 *   - with no uploaded mark, the creator's name is drawn as a text
 *     signature instead.
 *
 * One brand profile per creator; profiles persist locally next to the
 * Voice Card. Creators bring their OWN marks — the app ships one neutral
 * sample profile so the stage is visible out of the box.
 *
 * Pure functions + an injected canvas factory — unit-tested in
 * tests/smoke.test.mjs.
 */

export const BRAND_PLACEMENTS = Object.freeze([
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
]);

export const DEFAULT_BRAND_PROFILE = Object.freeze({
  id: "profile-default",
  name: "",
  signOff: "",
  creditLine: "",
  creditOn: true,
  placement: "bottom-right",
  opacity: 0.9,
  markDataUrl: null,
});

/**
 * The one sample profile shipped with the app — a neutral demo creator
 * matching the built-in sample photos. Text signature only (no image
 * mark); real creators replace it with their own profile and artwork.
 */
export const SAMPLE_BRAND_PROFILE = Object.freeze({
  id: "demo-june",
  name: "June",
  signOff: "xo, June",
  creditLine: "© 2026 June — sample creator",
  creditOn: true,
  placement: "bottom-right",
  opacity: 0.9,
  markDataUrl: null,
});

const MIN_OPACITY = 0.1;

/** Coerce any value into a valid brand profile (defaults fill the gaps). */
export function normalizeBrandProfile(raw) {
  const p = { ...DEFAULT_BRAND_PROFILE, ...(raw && typeof raw === "object" ? raw : {}) };
  const opacity = Number(p.opacity);
  return {
    id: typeof p.id === "string" && p.id ? p.id : DEFAULT_BRAND_PROFILE.id,
    name: String(p.name || "").trim(),
    signOff: String(p.signOff || "").trim(),
    creditLine: String(p.creditLine || "").trim(),
    creditOn: p.creditOn !== false,
    placement: BRAND_PLACEMENTS.includes(p.placement) ? p.placement : "bottom-right",
    opacity: Number.isFinite(opacity)
      ? Math.min(1, Math.max(MIN_OPACITY, opacity))
      : DEFAULT_BRAND_PROFILE.opacity,
    // A mark is only ever a local image data URL — anything else is dropped.
    markDataUrl:
      typeof p.markDataUrl === "string" && p.markDataUrl.startsWith("data:image/")
        ? p.markDataUrl
        : null,
  };
}

/**
 * The persisted Brand Kit shape: { profiles: [...], activeId }.
 * Profiles without an id get a stable positional one; an activeId that
 * doesn't point at a real profile falls back to the first profile.
 */
export function normalizeBrandKit(raw) {
  const kit = raw && typeof raw === "object" ? raw : {};
  const list = Array.isArray(kit.profiles) ? kit.profiles : [];
  const profiles = list.map((p, i) => {
    const n = normalizeBrandProfile(p);
    if (!p || typeof p.id !== "string" || !p.id) n.id = `profile-${i + 1}`;
    return n;
  });
  const activeId = profiles.some((p) => p.id === kit.activeId)
    ? kit.activeId
    : profiles.length
      ? profiles[0].id
      : null;
  return { profiles, activeId };
}

/**
 * Append the profile's sign-off line and (if enabled) credit line to a
 * caption. Applied AFTER generation to every result identically —
 * on-device, cloud, rich pass, demo — so the finished post text carries
 * the creator's brand whoever wrote the words. Lines already present
 * are not duplicated.
 * Returns { text, applied: Array<"signOff"|"credit"> }.
 */
export function applyBrandToCaption(caption, profile) {
  const p = normalizeBrandProfile(profile);
  let text = String(caption || "").trim();
  const applied = [];
  if (p.signOff && !text.includes(p.signOff)) {
    text = text ? `${text}\n${p.signOff}` : p.signOff;
    applied.push("signOff");
  }
  if (p.creditOn && p.creditLine && !text.includes(p.creditLine)) {
    text = text ? `${text}\n${p.creditLine}` : p.creditLine;
    applied.push("credit");
  }
  return { text, applied };
}

/** Top-left corner for a mark of (markW × markH) inside (imgW × imgH). */
export function markPlacementRect(imgW, imgH, markW, markH, placement, margin) {
  const right = placement === "bottom-right" || placement === "top-right";
  const bottom = placement === "bottom-right" || placement === "bottom-left";
  return {
    x: right ? imgW - margin - markW : margin,
    y: bottom ? imgH - margin - markH : margin,
  };
}

/**
 * Composite the brand onto the photo: draw the photo full-frame, then
 * the signature mark (uploaded image) or a text signature (creator name)
 * at the profile's corner and opacity. Returns the canvas.
 *
 * @param {object} photoImage  image-like ({ width/naturalWidth, height/naturalHeight })
 * @param {object|null} markImage  image-like, or null for the text signature
 * @param {object} profile  brand profile (normalized here)
 * @param {() => object} createCanvas  canvas factory (document.createElement in the app)
 */
export function compositeBrandMark(photoImage, markImage, profile, createCanvas) {
  const p = normalizeBrandProfile(profile);
  const w = photoImage.naturalWidth || photoImage.width;
  const h = photoImage.naturalHeight || photoImage.height;
  const canvas = createCanvas();
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(photoImage, 0, 0, w, h);

  const margin = Math.max(8, Math.round(Math.min(w, h) * 0.03));
  ctx.globalAlpha = p.opacity;
  if (markImage) {
    const mw = Math.round(w * 0.24);
    const mh = Math.round(mw * ((markImage.naturalHeight || markImage.height) / (markImage.naturalWidth || markImage.width)));
    const { x, y } = markPlacementRect(w, h, mw, mh, p.placement, margin);
    ctx.drawImage(markImage, x, y, mw, mh);
  } else if (p.name) {
    const fontSize = Math.max(14, Math.round(w * 0.045));
    ctx.font = `italic 600 ${fontSize}px "Segoe Script", "Brush Script MT", cursive`;
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.18));
    const right = p.placement.endsWith("right");
    const bottom = p.placement.startsWith("bottom");
    ctx.textAlign = right ? "right" : "left";
    ctx.textBaseline = bottom ? "bottom" : "top";
    ctx.fillText(p.name, right ? w - margin : margin, bottom ? h - margin : margin);
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/** Short label for the brand chip shown on exported results. */
export function brandChipLabel(profile) {
  const p = normalizeBrandProfile(profile);
  return p.name ? `✒️ Brand Kit · ${p.name}` : "✒️ Brand Kit applied";
}
