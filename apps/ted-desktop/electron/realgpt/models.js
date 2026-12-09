// SPDX-License-Identifier: MIT
// Model catalogue of the signed-in ChatGPT account.

export const MODELS_URL = 'https://api.openai.com/v1/models';

const hasSlug = (m) => m && typeof m.slug === 'string' && m.slug;

// True when no entry of the catalogue carries a `visibility` field at all (the documented field is missing, review F4).
export const noVisibility = (body) => Array.isArray(body?.models) && body.models.length > 0 && !body.models.some((m) => m && 'visibility' in m);

// Keeps the models meant for display, in the server's order: show displayName, send slug.
// Returns null when the body is not the documented {models:[...]} shape. A catalogue in which no entry carries
// `visibility` (the shape changed) keeps every entry with a slug instead of an empty menu; entries that are marked
// anything but "list" are never shown.
export function pickModels(body) {
  if (!Array.isArray(body?.models)) return null;
  const all = noVisibility(body);
  return body.models
    .filter((m) => hasSlug(m) && (all || m.visibility === 'list'))
    .map((m) => ({
      slug: m.slug,
      displayName: typeof m.display_name === 'string' && m.display_name ? m.display_name : m.slug,
    }));
}
