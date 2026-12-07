import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBlend } from './mix.mjs';
const t = (id, title = id, extra = {}) => ({id, source:'youtube', title, artist:'Artist', ...extra});
const u = tracks => ({consent:true, tracks});
test('requires explicit consent from both participants', () => {
  assert.throws(() => buildBlend(u([]), {tracks:[]}), /consent/);
  assert.throws(() => buildBlend({consent:false, tracks:[]}, u([])), /consent/);
});
test('identifies shared tracks and alternates individual picks', () => {
  const out = buildBlend(u([t('same'), t('a'), t('b')]), u([t('same'), t('c'), t('d')]), {limit:5});
  assert.equal(out.commonTrackCount, 1);
  assert.deepEqual(out.tracks.map(x => x.origin), ['both','you','them','you','them']);
});
test('deduplicates within a user, supports exclusion and limits', () => {
  const out = buildBlend(u([t('x'),t('x'),t('y')]),u([t('x'),t('z')]), {limit:2, excludedKeys:['id:youtube:y']});
  assert.equal(out.tracks.length,2);
  assert.equal(new Set(out.tracks.map(x=>x.key)).size,2);
  assert.ok(!out.tracks.some(x=>x.id==='y'));
});
test('different IDs for identical titles do not imply identical recordings', () => {
  const out = buildBlend(u([t('a','Same')]),u([t('b','Same')]));
  assert.equal(out.commonTrackCount,0);
});
test('fallback matches normalized metadata when both IDs absent', () => {
  const out = buildBlend(u([{title:'  Song ',artist:'ARTIST'}]),u([{title:'song',artist:'artist'}]));
  assert.equal(out.commonTrackCount,1);
});
test('handles empty lists and filters missing and excluded metadata', () => {
  const out = buildBlend(u([{},t('no','No',{excluded:true})]), u([]));
  assert.deepEqual(out.tracks,[]);
});
test('selection is deterministic and ranks likes before low play counts', () => {
  const input = u([t('z','Z'),t('a','A',{liked:true})]);
  const a=buildBlend(input,u([]));
  assert.equal(a.tracks[0].id,'a');
  assert.deepEqual(a,buildBlend(input,u([])));
});
test('either participant may veto a track from the entire mix', () => {
  const out = buildBlend(u([t('veto','Veto',{excluded:true})]),u([t('veto')]));
  assert.deepEqual(out.tracks, []);
});
