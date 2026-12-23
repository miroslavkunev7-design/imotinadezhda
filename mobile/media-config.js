/* Public media origin. Leave base empty to serve cached copies from /api/media.
   After Storage moves to Cloudflare R2 or another CDN, set:
     window.ND_MEDIA = { base: "https://cdn.example.com", origin: "cdn" };
   Listing cards then load that origin and skip Supabase Storage egress. */
window.ND_MEDIA = window.ND_MEDIA || { base: "", origin: "proxy" };
window.ndMediaUrl = function (path, width) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path) || path.charAt(0) === "/") return path;
  var cfg = window.ND_MEDIA || {};
  var w = width || 480;
  if (cfg.base) return String(cfg.base).replace(/\/$/, "") + "/" + String(path).split("/").map(encodeURIComponent).join("/") + (w ? "?w=" + w : "");
  return "/api/media?p=" + encodeURIComponent(path) + (w ? "&w=" + w : "");
};
