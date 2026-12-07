# LastWave Together backend (prototype)

An Express / Firebase Admin prototype for LastWave Together. **Not production-ready.** The Android app is not connected to it yet. Deploying this service alone does not add Together to an APK.

## Status and safety

The service has early endpoint and mix tests. Live Firebase credentials, actual Firebase transactions, Android integration and end-to-end behavior have not been verified. The per-IP in-memory rate limiter is not shared across instances and can reset; the per-account limiter can be evaded using new anonymous accounts. It needs distributed abuse protection, tested privacy/deletion/retention policies, security review and real Firebase integration tests before use with actual users. Do not claim this prototype is a secure public release.

Firebase Admin bypasses Realtime Database Security Rules and a powerful service account may access the entire Firebase project. This is especially sensitive when sharing a project with other apps. Use a separate project when possible; restrict project access and credentials. Keep RTDB rules locked to direct clients. Avoid real user data until the system has been tested.

## Required environment variables

Set these in Render's **Environment** tab, not in GitHub:

- `FIREBASE_DATABASE_URL`: HTTPS URL of your Realtime Database.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: complete service-account JSON, set as a secret environment variable. **Never commit it or share it in chat.** Rotate any previously exposed key before using a new one.
- `PORT`: Render supplies this automatically; for local use it defaults to 3000.

The server initializes Firebase when an authenticated API request is made. `GET /health` only checks that the server is running: it **does not** verify database credentials or Firebase connectivity.

## Run locally

```sh
npm ci
npm test
npm start
```

A `GET /health` request returns a minimal status. Requests to `POST /api/together` require a valid Firebase ID token in the `Authorization: Bearer ...` header. Never put tokens or invitation codes in URLs, logs or screenshots.

## Render setup (private testing only)

1. Upload this folder to a **new private GitHub repository**. Do not add `.env` or service-account JSON files.
2. In Render, create a **Web Service** from that repository.
3. Runtime: **Node**. Build command: `npm ci`. Start command: `npm start`.
4. Add the two required environment variables in Render, without posting their values in chat. Confirm Render's pricing and usage limits before creating the service.
5. Deploy, then open `/health`. A healthy response is not proof that Firebase or Together works.
6. Send only the service URL, never credentials. The Android client still needs to be implemented and tested with the URL before an APK can be delivered.

## Prototype API

POST `/api/together` with a Firebase ID token and JSON. Actions: `create`, `join`, `contribute`, `mix`, `leave`. Invite creation returns a room ID and a high-entropy single-use code. Input contributions require `consent: true`. This is an early API contract, subject to change while client and security work are completed.

## Notes for maintainers

- Never deploy credentials from source control.
- Never log bearer tokens, invite codes or listening data.
- `leave` revokes access and clears contribution data in a transaction, but complete retention and deletion procedures are not yet implemented.
- `/health` is deliberately unauthenticated and exposes no configuration or user data.
- Restrict access to the Render dashboard: the Firebase Admin credential is highly privileged.
