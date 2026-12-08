// Pure, server-independent primitives for a future Together update.
// Not wired to the live API; do not treat as a deployed feature.
import { createHash } from 'node:crypto';

const normalized = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('und').replace(/\s+/g, ' ');
const keyOf = track => track?.id ? `id:${normalized(track.source || 'unknown')}:${normalized(track.id)}` : `meta:${normalized(track?.title)}|${normalized(track?.artist)}`;
const validTracks = list => Array.isArray(list) ? list.filter(t => t && typeof t.title === 'string' && t.title.trim() && typeof t.artist === 'string' && t.artist.trim()).slice(0, 200) : [];
const unique = tracks => [...new Map(validTracks(tracks).map(t => [keyOf(t),t])).entries()];

/** Track-overlap score; an estimate of shared music, not relationship compatibility. */
export function tasteMatch(a, b) {
  const first = new Map(unique(a)), second = new Map(unique(b));
  const overlap = [...first.keys()].filter(k => second.has(k));
  const union = new Set([...first.keys(), ...second.keys()]).size;
  return {score: union ? Math.round(100 * overlap.length / union) : null, sharedTracks: overlap.length, basis: 'track overlap'};
}

/** Date-seeded, deterministic ordering. Does not call a recommendation provider. */
export function dailyBlend(a, b, {date, balance = 50, limit = 30} = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new TypeError('Date must be YYYY-MM-DD');
  if (!Number.isInteger(balance) || balance < 0 || balance > 100) throw new RangeError('Balance must be from 0 to 100');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Invalid limit');
  const left = new Map(unique(a)), right = new Map(unique(b));
  const rank = key => createHash('sha256').update(`${date}\0${key}`).digest('hex');
  const order = xs => xs.sort((x,y)=>rank(x.key).localeCompare(rank(y.key)) || x.key.localeCompare(y.key));
  const shared = [], yours = [], theirs = [];
  for (const [key, track] of left) (right.has(key) ? shared : yours).push({key,track,origin:right.has(key) ? 'both' : 'you'});
  for (const [key, track] of right) if (!left.has(key)) theirs.push({key,track,origin:'them'});
  order(shared);order(yours);order(theirs);
  const result = shared.splice(0, Math.min(shared.length, Math.ceil(limit / 3)));
  const target = Math.round((limit-result.length)*balance/100);
  let leftCount=0, rightCount=0;
  while (result.length < limit && (yours.length || theirs.length)) {
    if (yours.length && (!theirs.length || leftCount < target && leftCount/(leftCount+rightCount+1) < balance/100)) { result.push(yours.shift());leftCount++; }
    else if (theirs.length) { result.push(theirs.shift());rightCount++; }
    else {result.push(yours.shift());leftCount++;}
  }
  return result.concat(shared.slice(0, Math.max(0,limit-result.length)));
}

export function validateNote(note) {
  if (typeof note !== 'string' || note.trim().length > 280) throw new TypeError('Note must be at most 280 characters');
  return note.trim();
}

export function validAnniversary(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10) === date;
}
