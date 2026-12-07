// LastWave Together: deterministic, consent-gated two-person mix core.
// Only explicitly supplied track metadata is processed; no networking or storage.
const LIMIT = 200;
function normalize(text) {
  return String(text ?? '').normalize('NFKC').trim().toLocaleLowerCase('und').replace(/\s+/g, ' ');
}
function cleanText(value, length = 200) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}
function canonical(track) {
  const id = cleanText(track.id, 120);
  // Identifiers must be qualified by source. A title/artist key is only used
  // where there is no ID, to avoid collapsing different recordings.
  return id ? `id:${normalize(track.source || 'unknown')}:${normalize(id)}` :
    `meta:${normalize(track.title)}|${normalize(track.artist)}`;
}
function prepare(user) {
  if (!user || user.consent !== true) throw new Error('Both participants must consent before generating a mix');
  if (!Array.isArray(user.tracks)) throw new TypeError('tracks must be an array');
  const tracks = new Map();
  for (const t of user.tracks.slice(0, 5000)) {
    if (!t || typeof t !== 'object') continue;
    const title = cleanText(t.title), artist = cleanText(t.artist);
    if (!title || !artist || t.excluded === true) continue;
    const item = {
      id: cleanText(t.id, 120), source: cleanText(t.source, 40), title, artist,
      artworkUrl: cleanText(t.artworkUrl, 2048), liked: t.liked === true,
      plays: Number.isFinite(t.plays) ? Math.max(0, Math.min(10000, Math.floor(t.plays))) : 0,
    };
    const key = canonical(item);
    const old = tracks.get(key);
    if (!old || score(item) > score(old)) tracks.set(key, item);
  }
  return tracks;
}
function score(track) { return (track.liked ? 20 : 0) + Math.log2(1 + track.plays); }
function sortItems(items) {
  return items.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}
/**
 * Create a balanced mix from two opt-in lists. Exact source-qualified IDs are
 * shared tracks; absent IDs fall back to normalized title + artist. Scores are
 * local heuristics, not a claim about relationship compatibility. No auto-fetch.
 */
export function buildBlend(first, second, options = {}) {
  const a = prepare(first), b = prepare(second);
  const size = Number.isInteger(options.limit) ? Math.max(1, Math.min(LIMIT, options.limit)) : 30;
  const excluded = new Set((options.excludedKeys ?? []).filter(x => typeof x === 'string'));
  // Either participant can veto a track even if the other included it.
  for (const user of [first, second]) {
    for (const track of user.tracks.slice(0, 5000)) {
      if (track && typeof track === 'object' && track.excluded === true &&
          ((typeof track.id === 'string' && track.id.trim()) ||
           (typeof track.title === 'string' && track.title.trim() && typeof track.artist === 'string' && track.artist.trim()))) {
        excluded.add(canonical(track));
      }
    }
  }
  const both = [], yours = [], theirs = [];
  for (const [key, track] of a) {
    if (excluded.has(key)) continue;
    if (b.has(key)) both.push({key, track, origin: 'both', score: score(track) + score(b.get(key))});
    else yours.push({key, track, origin: 'you', score: score(track)});
  }
  for (const [key, track] of b) {
    if (!a.has(key) && !excluded.has(key)) theirs.push({key, track, origin: 'them', score: score(track)});
  }
  sortItems(both); sortItems(yours); sortItems(theirs);
  // Cap shared picks at one third to leave space for both people's discoveries.
  const selected = both.splice(0, Math.ceil(size / 3));
  while (selected.length < size && (yours.length || theirs.length)) {
    if (yours.length && selected.length < size) selected.push(yours.shift());
    if (theirs.length && selected.length < size) selected.push(theirs.shift());
  }
  while (selected.length < size && both.length) selected.push(both.shift());
  return {
    tracks: selected.map(({key, track, origin}) => ({key, ...track, origin})),
    commonTrackCount: [...a.keys()].filter(k => b.has(k) && !excluded.has(k)).length,
  };
}
