// Versions of an edited message, kept on it as `versions` in the order they
// were written: null for the one on screen (the chat itself), and
// { content, ts?, after } for the others. Older PeerSky reads the chat as shown.

export const MAX_VERSIONS = 20;

function plain(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanVersion(value) {
  if (!plain(value) || typeof value.content !== 'string' || !Array.isArray(value.after)) return null;
  if (!value.after.every(m => plain(m) && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')) return null;
  const out = { content: value.content, after: value.after };
  if (typeof value.ts === 'string') out.ts = value.ts;
  return out;
}

// { list, at } with list[at] null for the one on screen, or null when there
// are none or they don't read. The messages after each are checked when drawn.
export function cleanVersions(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_VERSIONS) return null;
  let at = -1;
  const list = [];
  for (const [i, v] of value.entries()) {
    if (v === null) {
      if (at >= 0) return null;
      at = i;
      list.push(null);
      continue;
    }
    const version = cleanVersion(v);
    if (!version) return null;
    list.push(version);
  }
  return at < 0 ? null : { list, at };
}

// After an edit: `shown` (its words and the chat after it) is kept, and the
// new words go last, on screen. Past MAX_VERSIONS the oldest goes.
export function withEdit(versions, shown) {
  const list = versions ? [...versions.list] : [null];
  list[versions ? versions.at : 0] = shown;
  list.push(null);
  while (list.length > MAX_VERSIONS) list.splice(list.findIndex(v => v !== null), 1);
  return { list, at: list.length - 1 };
}

// { versions, next } with `to` on screen in place of `shown`, next being the
// version to show, or null when there is none to switch to.
export function switched(versions, to, shown) {
  if (!versions || !Number.isInteger(to) || to < 0 || to >= versions.list.length || to === versions.at) return null;
  const list = [...versions.list];
  const next = list[to];
  list[versions.at] = shown;
  list[to] = null;
  return { versions: { list, at: to }, next };
}

/** "2/3": the version on screen, of how many. */
export function versionText(versions) {
  return versions ? `${versions.at + 1}/${versions.list.length}` : '';
}
