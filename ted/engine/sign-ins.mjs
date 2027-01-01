// The sign-ins that come from Supabase Auth, and whether a browser that gets notifications is still signed in.
import { secondStepOn } from './second-step.mjs';
import { sha256Hex } from './secrets.mjs';
import { nowIso } from './time.mjs';

/** @typedef {import('./store/store.mjs').UserStore} UserStore */

/**
 * What stands in `token_hash` of the row of a Supabase session. The two dots cannot be in a token of ours, so nobody can sign in with the name of a session.
 * @param {string} userId @param {string} ref  `sb_<session_id>`
 */
export const sessionHash = (userId, ref) => sha256Hex(`supabase:${userId}:${ref}`);

/**
 * The sign-in that allowed this browser to be told. One that names no sign-in counts as signed out.
 * @param {UserStore} store @param {{token_id:string|null}} sub
 * @returns {Promise<'live'|'waiting'|'ended'>} waiting: signed in with Supabase, but it still owes the code of the second step
 */
export async function signInOf(store, sub) {
  const token = sub.token_id ? await store.get('auth_tokens', sub.token_id) : null;
  if (!token || token.revoked_at !== null || (token.expires_at && token.expires_at <= nowIso())) return 'ended';
  if (token.kind !== 'supabase') return 'live';
  const step = (await store.get('profiles', store.userId))?.second_step;
  if (!secondStepOn(step)) return 'live';
  for (const ref of step.passed) if (await sessionHash(store.userId, ref) === token.token_hash) return 'live';
  return 'waiting';
}
