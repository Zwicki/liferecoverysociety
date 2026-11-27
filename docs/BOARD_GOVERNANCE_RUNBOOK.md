# Board Portal — Owner Runbook

> Life Recovery Society Board Management & AI Governance Suite
> Portal: **https://liferecoverysociety.org/board** · Public page: **https://liferecoverysociety.org/transparency**
> Design and decisions: [BOARD_GOVERNANCE_PLAN.md](./BOARD_GOVERNANCE_PLAN.md)

---

## Part A — One-time setup (owner)

The code is deployed, but the portal needs these steps before it works. Each one requires your Google or Netlify login. Until they're done, `/board` loads but its actions show a "not configured yet" message. The public website is not affected.

### A1. Allow the website to use the shared login (2 minutes, required)
Firebase Console → project **gen-lang-client-0262683249** → **Authentication** → **Settings** → **Authorized domains** → **Add domain** → `liferecoverysociety.org`

### A2. Create the server key (5 minutes, required)
1. Google Cloud Console → **IAM & Admin → Service Accounts** (project `gen-lang-client-0262683249`) → **Create service account** named `lrs-board-functions`.
2. Grant these roles:
   - **Cloud Datastore User**
   - **Firebase Authentication Viewer**
   - **Storage Object Admin**
   - **Service Account Token Creator** (needed for signed upload URLs)
3. Open the account → **Keys → Add key → JSON**, and download it.
4. In Netlify → site **liferecoverysociety** → **Site configuration → Environment variables**, add these with scope **Functions** and mark them **secret**:
   - `FIREBASE_CLIENT_EMAIL` = the `client_email` value from the JSON
   - `FIREBASE_PRIVATE_KEY` = the `private_key` value from the JSON (paste it exactly, including `-----BEGIN PRIVATE KEY-----`)
   - `AUDIT_HASH_SALT` = any random 32+ character string
5. Delete the downloaded JSON file from your computer.

> Keep Functions-scoped variables small. Netlify functions have about a 4 KB total limit, so don't paste the whole JSON. The Firebase web settings (`VITE_FIREBASE_*`) are already set as **Builds-only**.

### A3. Publish the updated security rules (5 minutes, required)
These files were updated locally but **not committed**. They live in the Progress Path and PUSH repos, so they need your OK first:
- Canonical: `C:\Users\rfann\OneDrive\Progress Path\firestore.ecosystem.rules`
- Mirror (identical): `C:\Users\rfann\antigravity\PUSH-for-Recovery\firestore.rules`

What changed:
- **Security fix:** users can no longer give themselves `appRoles.lifeRecoverySociety`.
- New board helper functions.
- Read-only rules for all `lrs_board_*` collections. All writes go through the server.

To publish: Firebase Console → **Firestore** → database `ai-studio-pushforrecovery-…` → **Rules** → paste the canonical file → **Publish**. Before publishing, try these checks in the Rules Playground:
1. A signed-in user updates their own `users/{uid}` with `appRoles.lifeRecoverySociety: "admin"` → **denied**.
2. An unauthenticated user reads an `lrs_board_public_items` doc with `isPublished: true` → **allowed**.

### A4. Create database indexes (2 minutes, required)
Easiest way: use the portal. If a page shows "needs a database index", the browser console error includes a one-click link that creates it. Alternatively, with the Firebase CLI:
`firebase deploy --only firestore:indexes` using [board-firestore.indexes.json](./board-firestore.indexes.json), targeted at the named database.

### A5. Turn on email notifications (optional, recommended)
1. Create a free account at resend.com and verify the domain `liferecoverysociety.org`. Add the DNS records Resend gives you in **Netlify DNS**.
2. Add Netlify env vars (Functions scope):
   - `RESEND_API_KEY` (secret)
   - `BOARD_EMAIL_FROM` = `Life Recovery Society Board <board@liferecoverysociety.org>`

Without these, everything still works, but notifications are in-app only. Emails only ever contain a link, never meeting or document content.

### A6. Turn on meeting recording and transcription (optional; needed for AI minutes)
1. Storage bucket: `gen-lang-client-0262683249.firebasestorage.app`.
   - **Merge** this into your existing Storage rules. Don't replace other apps' rules:
     ```
     match /lrs_board_audio/{allPaths=**} { allow read, write: if false; }
     ```
   - Allow browser uploads by saving this as `cors.json`:
     ```json
     [{ "origin": ["https://liferecoverysociety.org", "http://localhost:8888", "http://localhost:5173"],
        "method": ["PUT", "GET"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600 }]
     ```
     Then run: `gcloud storage buckets update gs://gen-lang-client-0262683249.firebasestorage.app --cors-file=cors.json`
2. AssemblyAI: create an API key (a separate project from Progress Path is recommended, for clean billing). Add Netlify env vars (Functions, secret):
   - `ASSEMBLYAI_API_KEY`
   - `ASSEMBLYAI_WEBHOOK_SECRET` = any random 32+ character string

### A7. Turn on AI drafting (optional)
Add Netlify env vars (Functions):
- `GEMINI_API_KEY` (secret). Use a **paid-tier** key so prompts are not used for training.
- Optional: `GEMINI_MODEL_MINUTES` (default `gemini-2.5-pro`) and `GEMINI_MODEL_FAST` (default `gemini-2.5-flash`).

After adding or changing any env var: Netlify → **Deploys → Trigger deploy → Deploy site**.

### A8. First sign-in
1. Go to `/board` and sign in with **rfannin25@gmail.com**.
2. Click **Create board organization**. This makes you the first admin.
3. **Settings:** review the voting rules (they show "pending legal review") and add resident first names to **Sensitive terms**.
4. **Board Roster → Invite member** for each director. They sign in with the invited email and click **Accept invitation**.
5. **Bylaws & Policies → Add document:** paste each current document and tick "already adopted" with its original adoption date.

---

## Part B — Everyday use

| Task | Where | Who |
|---|---|---|
| Sign a policy | Bylaws & Policies → document → **Sign current version** | Every member |
| Suggest an edit | Document page → select text → **Suggest edit** | Every member |
| Accept edits and make a new version | Document page → accept suggestions → **Create new version** | Officers |
| AI review of a policy | Document page (draft) → **AI suggest edits** | Officers |
| Schedule a meeting | Meetings → **Schedule meeting** → add agenda items → **Send notice** | Officers |
| Run a meeting | Meeting → **Open live meeting console** → check in attendance → confirm recording notice → **Call to order** → **Start recording** | Secretary/Chair |
| Closed (executive) session | Live console → **Enter closed session** (recording stops automatically) → **End closed session** | Secretary/Chair |
| Make a motion and vote | Live console → **New motion** → second → **Open vote** → record votes or members vote on their phones → **Close vote** | Secretary/Chair |
| Transcript and privacy review | Meeting → **Transcript & redaction** → identify speakers → redact anything private → tick the checklist → **Approve** | Secretary/Chair/Admin |
| AI minutes | Transcript page → **Draft minutes with AI** (1–3 minutes) → resolve flagged issues → **Distribute to board** | Officers |
| Approve minutes | Next meeting → agenda item "Approval of minutes" → **Motion** → vote → close. The minutes lock automatically. | Board |
| Between-meeting action | Motions & Votes → **Between-meeting action** (unanimous written consent by default) | Officers propose and send; members respond |
| Publish to the public | Transparency (sidebar) → **Publish…** → summary → **Publish** | Chair/Admin |
| Prove nothing was altered | Audit Trail → **Verify chain**; **Export CSV** for offline records | Officers |
| Pause audio deletion (litigation or records request) | Settings → **Legal hold** | Chair/Admin |

**Privacy reminders:**
- Never discuss residents in open session if you can avoid it. Use the closed-session switch.
- The AI only ever sees the redacted transcript that the secretary approved.
- Raw audio is deleted automatically 30 days after the minutes are approved, unless legal hold is on.

---

## Part C — Developer notes

- **Build:** `npm.cmd run build`. Function type-check: `npm.cmd run typecheck:functions`.
- **Unit tests:** run them through a drive letter, because Vite can't handle the `#` in the real OneDrive folder name:
  `subst L: "C:\Users\rfann\OneDrive\#Life Recovery Society\life recovery society website"; Push-Location L:\; npx.cmd vitest run; Pop-Location; subst L: /D`
- **Code locations:**
  - Server functions: `netlify/functions/board-*.mts`, with shared server code in `netlify/lib/board/`
  - Shared types and logic: `src/shared/board/`
  - Board UI (lazy chunk): `src/board/`
  - Public page: `src/pages/TransparencyPage.tsx`
- **Privacy guard:** `netlify/lib/board/firebaseAdmin.ts` refuses any collection that isn't `lrs_board_*`, and a unit test enforces this.
