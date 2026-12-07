import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { randomBytes, createHash } from 'node:crypto';
import { buildBlend } from '../mix.mjs';
import { createInvitation, claimInvitation, isParticipant, revokeRoom } from '../room.mjs';

// This prototype MUST NOT be deployed to production until rate limiting,
// secure credential provisioning, integration testing, and privacy review.
function admin() {
  if (!getApps().length) {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON || !process.env.FIREBASE_DATABASE_URL) throw new Error('Server not configured');
    initializeApp({credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)), databaseURL: process.env.FIREBASE_DATABASE_URL});
  }
  return {auth:getAuth(), db:getDatabase()};
}
const ROOM_ID = /^[A-Za-z0-9_-]{22}$/;
const CODE = /^[A-Za-z0-9_-]{43}$/;
const nonempty = s => typeof s === 'string' && s.length > 0;
// This is a per-account safeguard only: anonymous identities can be recreated.
// It does not replace IP/app attestation and external abuse controls.
async function allowRequest(db, uid, now = Date.now()) {
  const key = createHash('sha256').update(uid).digest('hex');
  const bucket = Math.floor(now / 60000);
  const result = await db.ref(`lastwaveTogether/limits/${key}`).transaction(current => {
    const count = current?.bucket === bucket ? current.count : 0;
    if (!Number.isInteger(count) || count >= 60) return;
    return {bucket, count: count + 1};
  }, undefined, false);
  return result.committed;
}
function safeTracks(tracks) {
  if (!Array.isArray(tracks) || tracks.length > 200) throw new Error('Invalid track list');
  return tracks.map(t => {
    if (!t || !nonempty(t.title) || !nonempty(t.artist) || t.title.length > 200 || t.artist.length > 200 ||
        (t.id != null && (typeof t.id !== 'string' || t.id.length > 120)) ||
        (t.source != null && (typeof t.source !== 'string' || t.source.length > 40))) throw new Error('Invalid track');
    return {title:t.title,artist:t.artist,id:t.id || '',source:t.source || '', liked:t.liked === true,
      plays:Number.isInteger(t.plays) ? Math.max(0,Math.min(10000,t.plays)) : 0};
  });
}
export function makeHandler(getAdmin = admin) {
return async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
  try {
    const bearer = req.headers.authorization || '';
    if (!bearer.startsWith('Bearer ') || bearer.length > 8192) return res.status(401).json({error:'Authentication required'});
    const {auth,db}=getAdmin();
    let uid;
    try { uid=(await auth.verifyIdToken(bearer.slice(7),true)).uid; }
    catch { return res.status(401).json({error:'Authentication required'}); }
    if (!await allowRequest(db,uid)) return res.status(429).json({error:'Too many requests'});
    const body = req.body || {};
    if (body.action === 'create') {
      const id=randomBytes(16).toString('base64url');
      const {code,record}=createInvitation(uid);
      await db.ref(`lastwaveTogether/rooms/${id}`).set(record);
      return res.status(201).json({roomId:id, inviteCode:code, expiresAt:record.expiresAt});
    }
    if (!ROOM_ID.test(body.roomId || '')) return res.status(400).json({error:'Invalid request'});
    const ref=db.ref(`lastwaveTogether/rooms/${body.roomId}`);
    // Prime the RTDB SDK cache. On a cold connection transaction callbacks
    // may otherwise see null and abort before the server value is loaded.
    if (body.action === 'join' || body.action === 'leave' || body.action === 'contribute') await ref.get();
    if (body.action === 'join') {
      if (!CODE.test(body.inviteCode || '')) return res.status(400).json({error:'Invalid invitation'});
      const result = await ref.transaction(room => {
        // A transaction may start with an empty local cache. Returning null
        // lets RTDB retry against the server; undefined would abort immediately.
        if (room === null) return null;
        try { return claimInvitation(room,body.inviteCode,uid); } catch { return; }
      },undefined,false);
      if (!result.committed || result.snapshot.val()?.guestId !== uid) return res.status(403).json({error:'Invalid or expired invitation'});
      return res.status(200).json({joined:true});
    }
    if (body.action === 'leave') {
      const result = await ref.transaction(room => {
        if (room === null) return null;
        try { return revokeRoom(room,uid); } catch { return; }
      },undefined,false);
      const revokedRoom = result.snapshot?.val();
      return result.committed && revokedRoom?.revoked && (revokedRoom.ownerId === uid || revokedRoom.guestId === uid) ? res.status(200).json({left:true}) : res.status(403).json({error:'Not authorized'});
    }
    if (body.action === 'contribute') {
      if (body.consent !== true) return res.status(400).json({error:'Explicit consent required'});
      const tracks=safeTracks(body.tracks);
      const result=await ref.transaction(room => {
        if (room === null) return null;
        if (!isParticipant(room,uid)) return;
        const which=room.ownerId === uid ? 'owner' : 'guest';
        return {...room, contributions:{...room.contributions,[which]:{consent:true,tracks}}};
      },undefined,false);
      return result.committed && isParticipant(result.snapshot?.val(),uid) ? res.status(200).json({saved:true}) : res.status(403).json({error:'Not authorized'});
    }
    if (body.action === 'mix') {
      const room=(await ref.get()).val();
      if (!isParticipant(room,uid)) return res.status(403).json({error:'Not authorized'});
      const owner=room.contributions?.owner, guest=room.contributions?.guest;
      if (!owner?.consent || !guest?.consent) return res.status(200).json({ready:false});
      // RTDB may omit an empty array, so restore it as an empty contribution.
      const a={consent:true,tracks:owner.tracks || []}, b={consent:true,tracks:guest.tracks || []};
      const result=uid===room.ownerId ? buildBlend(a,b) : buildBlend(b,a);
      return res.status(200).json({ready:true,...result});
    }
    return res.status(400).json({error:'Unknown action'});
  } catch (error) {
    // Never log identity tokens, invitation codes, or music data.
    if (error.message === 'Invalid track list' || error.message === 'Invalid track') return res.status(400).json({error:'Invalid track list'});
    return res.status(500).json({error:'Service unavailable'});
  }
}

}
export default makeHandler();
