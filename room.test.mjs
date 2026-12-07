import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInvitation, claimInvitation, isParticipant, revokeRoom} from './room.mjs';
test('invitation is random, expiring, and stores no raw code', () => {
  const a = createInvitation('owner',1000), b = createInvitation('owner',1000);
  assert.notEqual(a.code,b.code); assert.equal(a.record.expiresAt,86401000); assert.notEqual(a.record.inviteHash,a.code);
});
test('only another user with an unexpired code can claim once', () => {
  const {code,record} = createInvitation('owner',1000);
  assert.throws(() => claimInvitation(record,code,'owner',2000));
  assert.throws(() => claimInvitation(record,'wrong','guest',2000));
  assert.throws(() => claimInvitation(record,code,'guest',record.expiresAt));
  const joined = claimInvitation(record,code,'guest',2000);
  assert.equal(joined.inviteHash,null); assert.equal(joined.guestId,'guest');
  assert.throws(() => claimInvitation(joined,code,'intruder',2000));
});
test('membership and either-participant revocation', () => {
  const {code,record}=createInvitation('owner',1000);
  const room=claimInvitation(record,code,'guest',2000);
  assert.equal(isParticipant(room,'guest'),true); assert.equal(isParticipant(room,'other'),false);
  assert.throws(() => revokeRoom(room,'other'));
  const revoked=revokeRoom({...room,contributions:{some:'track'}},'guest');
  assert.equal(revoked.contributions,null); assert.equal(isParticipant(revoked,'owner'),false);
});
