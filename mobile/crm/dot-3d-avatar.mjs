/* Drive-ready 3D glass Dot avatars. Uses Miro's transparent WebP pack, not WebGL. */
const SHAPES = ["robot", "star", "orb", "droplet", "crystal", "cloud"];
const SAPPHIRE = "#0C48FF";

function hexHue(hex) {
  const h = String(hex || SAPPHIRE).replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
  const r = parseInt(n.slice(0, 2), 16) / 255, g = parseInt(n.slice(2, 4), 16) / 255, b = parseInt(n.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  let hue = 0;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  return (hue * 60 + 360) % 360;
}
function normShape(shape) {
  const s = String(shape || "").toLowerCase();
  if (s === "drop") return "droplet";
  if (s === "capsule" || s === "pill") return "orb";
  if (s === "gem") return "crystal";
  return SHAPES.includes(s) ? s : "robot";
}
function resolveHex(color) {
  const v = String(color || SAPPHIRE).trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
    if (v.length === 4) return ("#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toUpperCase();
    return v.toUpperCase();
  }
  return SAPPHIRE;
}
export function colorFilter(hex) {
  const color = resolveHex(hex);
  const glow = "drop-shadow(0 0 12px " + color + "99)";
  if (color === "#E7F1FF") return "saturate(0.18) brightness(1.42) contrast(1.05) " + glow;
  if (color === SAPPHIRE) return glow;
  const delta = hexHue(color) - hexHue(SAPPHIRE);
  return "hue-rotate(" + delta.toFixed(1) + "deg) saturate(1.14) " + glow;
}
export function namedListAvatar(shape, color) {
  const kind = normShape(shape);
  const hex = resolveHex(color);
  if (kind === "robot" && hex === SAPPHIRE) return "/mobile/assets/dot/my/avatar-blue-rounded-robot-256-alpha.webp";
  if (kind === "star" && (hex === "#FF9309" || hex === "#F97316")) return "/mobile/assets/dot/my/avatar-orange-star-256-alpha.webp";
  if ((kind === "orb" || kind === "cloud") && (hex === "#F700C8" || hex === "#EC4899")) return "/mobile/assets/dot/my/avatar-magenta-capsule-256-alpha.webp";
  if (kind === "droplet" && (hex === "#7336EE" || hex === "#8B5CF6")) return "/mobile/assets/dot/my/avatar-violet-droplet-256-alpha.webp";
  if (kind === "crystal" && (hex === "#08D543" || hex === "#10B981")) return "/mobile/assets/dot/my/avatar-emerald-crystal-256-alpha.webp";
  return "";
}
export function shapeSrc(shape, size) {
  const kind = normShape(shape);
  const px = Number(size) || 256;
  if (kind === "robot" && px >= 400) return "/mobile/assets/dot/robot-head-640-alpha.webp";
  if (px >= 400) return "/mobile/assets/dot/shapes/" + kind + "-512.webp";
  if (kind === "robot" && px <= 128) return "/mobile/assets/dot/robot-head-128-alpha.webp";
  return "/mobile/assets/dot/shapes/" + kind + "-256.webp";
}
export function avatarSrc(shape, color, size) {
  return namedListAvatar(shape, color) || shapeSrc(shape, size);
}

function applyAvatar(img, shape, color, size, preferNamed) {
  const named = preferNamed ? namedListAvatar(shape, color) : "";
  img.src = named || shapeSrc(shape, size);
  img.dataset.shape = normShape(shape);
  img.dataset.color = resolveHex(color);
  img.style.setProperty("--dot-accent", resolveHex(color));
  img.style.filter = named ? "drop-shadow(0 0 10px " + resolveHex(color) + "88)" : colorFilter(color);
}

export function paintDotThumb(el, shape, color) {
  if (!el) return;
  if (el.tagName === "IMG") {
    applyAvatar(el, shape, color, 256, true);
    return;
  }
  const img = document.createElement("img");
  img.className = el.className || "nda-mydot-avatar";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  applyAvatar(img, shape, color, 256, true);
  el.replaceWith(img);
}

export function mountDot3D(host, opts) {
  if (!host) return null;
  const img = document.createElement("img");
  img.className = ((opts && opts.className) || "nda-dot-3d") + " nda-dot-glass-avatar";
  if (opts && opts.hero) img.setAttribute("data-dot-hero", "1");
  if (opts && opts.preview) img.setAttribute("data-preview", "1");
  img.setAttribute("aria-hidden", "true");
  img.alt = "";
  img.draggable = false;
  const state = {
    shape: normShape(opts && opts.shape),
    color: resolveHex(opts && opts.color),
    size: (opts && opts.hero) ? 640 : 512
  };
  applyAvatar(img, state.shape, state.color, state.size, false);
  host.replaceChildren(img);
  return {
    canvas: img,
    img,
    setShape(shape) { state.shape = normShape(shape); applyAvatar(img, state.shape, state.color, state.size, false); },
    setColor(color) { state.color = resolveHex(color); applyAvatar(img, state.shape, state.color, state.size, false); },
    destroy() { img.remove(); }
  };
}

export function mountDotList(root) {
  if (!root) return;
  root.querySelectorAll("[data-dot-thumb]").forEach((el) => {
    paintDotThumb(el, el.getAttribute("data-shape"), el.getAttribute("data-color"));
  });
}
