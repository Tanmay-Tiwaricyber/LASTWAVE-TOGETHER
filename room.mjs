import { randomBytes, createHash } from 'node:crypto';

// Domain primitives only. Storage, Firebase ID-token validation, abuse control,
// consent UI, account recovery and HTTP endpoints are intentionally NOT provided.
export function createInvitation(ownerId, now = Date.now()) {
  if (typeof ownerId !== 'string' || !ownerId) throw new TypeError('owner identity required');
  const code = randomBytes(32).toString('base64url');
  return {
    code,
    record: { ownerId, inviteHash: createHash('sha256').update(code).digest('hex'), expiresAt: now + 86400000, guestId: null, revoked: false },
  };
}

// Must be used inside a single atomic database transaction. A caller must
// verify the Firebase ID token before passing uid; uid is never user input.
export function claimInvitation(room, code, uid, now = Date.now()) {
  if (!room || typeof uid !== 'string' || !uid || typeof code !== 'string') throw new Error('Invalid invitation');
  const hash = createHash('sha256').update(code).digest('hex');
  if (room.revoked || room.expiresAt <= now || room.inviteHash !== hash || room.guestId || room.ownerId === uid) {
    throw new Error('Invalid invitation');
  }
  return {...room, guestId: uid, inviteHash: null};
}

export function isParticipant(room, uid) {
  return !!room && !room.revoked && typeof uid === 'string' && uid.length > 0 && (uid === room.ownerId || uid === room.guestId);
}

export function revokeRoom(room, uid) {
  if (!isParticipant(room, uid)) throw new Error('Not authorized');
  // Remove references to consented contributions at the same time as access.
  return {...room, revoked: true, inviteHash: null, contributions: null, shared: null};
}
