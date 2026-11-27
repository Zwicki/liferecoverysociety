# Board Management & AI Governance Suite — Build Plan

> **Project:** Life Recovery Society website (`Zwicki/liferecoverysociety`, Netlify site `liferecoverysociety`, Site ID `b4bde738-decb-4ef5-8301-367f4ff61b74`)
> **Punchlist ID:** `lrs-nonprofit-board-ai-governance` (Progress Path `docs/MASTER_FEATURE_PUNCHLIST.md`, Section 7)
> **Privacy layer:** Layer 4 (Public / Nonprofit — **ZERO PHI**)
> **Plan author:** Planning architect session, 2026-11-27. **Builder:** Gemini, in a separate session.
> **Status:** PLAN ONLY. Nothing here has been built yet.

---

## 0. How to read this plan

- Sections 1–5 explain **what** to build and **why**.
- Section 6 is the **step-by-step build order** (4 phases). Do the phases in order. Do not start a phase until the previous phase passes its acceptance criteria.
- Section 7 has the **exact AI prompts and JSON schemas**.
- Section 10 (**BUILDER HANDOFF**) has the rules the builder must follow. Read it before writing any code.
- Words in `code font` are exact names (files, fields, collections, env vars). Use them exactly.

---

## 1. Summary and settled decisions

### 1.1 What we are building

A private board portal at `https://liferecoverysociety.org/board` that lets the Life Recovery Society board:

1. Keep a **board roster** with roles, and log in with the shared ecosystem Firebase login.
2. Keep a **bylaws and policies library** with version history, suggested edits (redlines), review reminders, approval votes, and each member's dated sign-off.
3. **Record board meetings**, transcribe them, **redact private details**, and have AI **draft formal minutes** (attendance, quorum, motions, seconds, votes, action items). The AI flags anything unclear. The secretary corrects it, drafts go to all members, and the board approves the minutes at the next meeting.
4. Run **motions and votes** (roll call, in-meeting electronic ballots, and between-meeting written consent) with Aye / Nay / Abstain / Recuse (conflict of interest), automatic **quorum checks**, and a **permanent, tamper-evident audit trail**.
5. Publish selected approved items to a public **Transparency page** (`/transparency`) for donors and grant reviewers.

Every record carries `organizationId` so other nonprofits can license the suite later. Life Recovery Society's `organizationId` is **`lrs`**.

### 1.2 Decisions settled in the interview

| # | Decision | Choice | Reason |
|---|---|---|---|
| D1 | Where it lives | Inside `liferecoverysociety.org` at `/board/*`, as a **separate lazy-loaded code chunk** | One deploy and one domain. Public visitors never download board code or the Firebase SDK, so the public site stays fast and its SEO isn't affected. |
| D2 | Login and roles | Shared ecosystem Firebase Auth. **Two layers:** (a) a coarse gate `users/{uid}.appRoles.lifeRecoverySociety` ∈ `admin` / `board_chair` / `secretary` / `board_member` / `none`; (b) the **real authority** is an org-scoped membership doc `lrs_board_members/{organizationId}_{uid}` | `appRoles` holds one role per user, which can't support a person who sits on two licensed nonprofits' boards. Membership docs scale to multi-tenant licensing. The `appRoles` key keeps the ecosystem's role map consistent across the other apps. |
| D3 | Speech-to-text | **Reuse Progress Path's scribe engine.** It runs on **AssemblyAI** (`universal-3-pro`, falling back to `universal-2`, with speaker labels), and that code is **copied** into this repo and adapted for board meetings | The code is already proven in the ecosystem and handles speaker separation (diarization). It is copied, not shared, so board data never touches Progress Path's clinical storage (`progress-path-audio-chunks` blob store) or its clinical vocabulary. |
| D4 | AI that writes minutes | **Gemini** via `@google/genai`, **server-side only** (Netlify functions); key in Netlify env vars | PUSH already uses `@google/genai`, and it's a single vendor. The API key never reaches the browser. |
| D5 | Private information | **All four safeguards:** (1) closed-session / do-not-record switch; (2) automatic redaction before **any** AI processing, then the secretary must review and approve the redacted text; (3) raw audio auto-deleted **30 days after the minutes are approved**; (4) hard exclusion of Layer 2 and Layer 3 collections | Board meetings may discuss residents or incidents. Redaction happens **before** Gemini ever sees text. Gemini is never used to do the redacting, because that would send unredacted text to an AI. |
| D6 | Data storage | New Firestore collections `lrs_board_*` in the shared project and named database. Audio goes in **Firebase Storage** under `lrs_board_audio/`, accessed **only through signed URLs** issued by Netlify functions | Real-time reads, security rules, and transactions for the audit hash chain. Signed URLs avoid Storage-rules cross-database limits (see 4.3). |
| D7 | Voting rules | **Every rule is configurable per organization**, with conservative defaults: majority quorum of seated voting directors, motions pass by majority of voting directors present, between-meeting actions require **unanimous written consent**. **All defaults are flagged for legal review** (Section 8.2) | We aren't deciding Ohio law. The software enforces whatever counsel and the bylaws say, and starts strict. |
| D8 | Transparency page | Only items the board **explicitly marks "publish"**: approved minutes (public portion only, never closed session), plain-language summaries, and adopted policies | Nothing leaks by default. |
| D9 | Notifications | In-app notifications **plus email** through **Resend** (transactional email API), key server-side. Emails contain **a link only**, never minutes or transcript text | Members reliably see drafts and vote requests, and email never carries sensitive content. |
| D10 | Write path | **Browsers never write `lrs_board_*` directly** (one tiny exception: marking a notification read). All writes go through Netlify functions using the Firebase Admin SDK | This is what makes quorum math, vote integrity, immutability of approved records, and the audit chain enforceable on the server. Security rules become simple: read-only for members. |

### 1.3 Things found in the code that the builder must handle

1. **`netlify.toml` blocks the microphone.** The global header is `Permissions-Policy = "camera=(), microphone=(), geolocation=(self)"`. Recording can't work until this becomes `microphone=(self)` (Phase 2, task 2.1).
2. **Security hole to close in the canonical rules.** `isSelfNonEscalatingAppRoles()` in `firestore.ecosystem.rules` only checks `progressPath`, `pushForRecovery`, and `hopeDealers`. Any **other** key passes, so today a user could self-write `appRoles.lifeRecoverySociety: 'admin'` onto their own `users/{uid}` doc. The fix is in Section 4.1 and **must ship in Phase 1 before anything reads that key**.
3. **Progress Path's transcription route accepts an API key from the browser** (`formData.get('apiKey')`). **Do not copy that pattern.** Board functions read keys from env vars only.
4. **`impact-sync.mts` sets `process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"`** (healthcheck item `HC-02`). Never copy that line into board functions.
5. **`impact-sync.mts` uses CORS `*`.** Board functions must restrict CORS to `https://liferecoverysociety.org` (plus the local dev origin).
6. **No Firebase SDK is in this repo yet** (`package.json` has no `firebase`), and `liferecoverysociety.org` is **not yet a Firebase Auth authorized domain** (only `hopedealers.net` was added per the ledger). The owner must add it.
7. **The existing redirect `/api/*` → `/.netlify/functions/:splat`** means a function file `netlify/functions/board-session.mts` is reachable at `/api/board-session`. The plan relies on this.
8. **Netlify (AWS Lambda) caps function environment variables at about 4 KB total.** Don't store the whole service-account JSON. Store `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` only, and scope all `VITE_*` vars to **Builds** only, so they don't count against the function limit.

---

## 2. Architecture

### 2.1 Diagram

```mermaid
flowchart TD
  subgraph Browser["Browser (liferecoverysociety.org)"]
    PUB["Public site + /transparency (main bundle, NO Firebase)"]
    BOARD["/board/* lazy chunk (Firebase Auth + Firestore read-only)"]
    REC["MeetingRecorder (MediaRecorder + IndexedDB buffer)"]
  end

  subgraph Netlify["Netlify Functions (server-side keys)"]
    API["board-* functions (verify Firebase ID token + membership role)"]
    BG["board-minutes-draft-background (15 min)"]
    HOOK["board-transcribe-webhook (shared-secret header)"]
    CRON["board-scheduled-maintenance (daily)"]
    PUBAPI["board-public (GET, cached, published items only)"]
  end

  subgraph Google["Google Cloud project gen-lang-client-0262683249"]
    AUTH["Firebase Auth (shared SSO)"]
    FS["Firestore named DB: lrs_board_* collections"]
    GCS["Firebase Storage: lrs_board_audio/{orgId}/{meetingId}/..."]
    GEM["Gemini API (paid tier)"]
  end

  AAI["AssemblyAI (transcription + PII redaction)"]
  RESEND["Resend (email links only)"]

  BOARD -- "ID token" --> API
  BOARD -- "read (rules)" --> FS
  BOARD -- "sign in" --> AUTH
  REC -- "PUT via signed URL" --> GCS
  API -- "Admin SDK writes + audit chain" --> FS
  API -- "signed read URL" --> AAI
  AAI -- "completion webhook" --> HOOK
  HOOK -- "redacted transcript" --> FS
  BG -- "redacted text ONLY after secretary approval" --> GEM
  BG --> FS
  CRON -- "delete audio, reminders, close votes" --> GCS
  CRON --> FS
  API --> RESEND
  PUB --> PUBAPI --> FS
```

### 2.2 End-to-end data flow for one meeting

1. **Before the meeting:** the secretary creates the meeting and agenda (`board-meetings`, `board-agenda`). Notices go out (in-app + email link). If last meeting's minutes are `pending_approval`, an `approval_of_minutes` agenda item is added automatically.
2. **Call to order:** the secretary takes attendance and confirms that everyone was told the meeting is recorded (`recordingConsentConfirmed`). The server computes quorum and stores a `quorumSnapshot`.
3. **Recording:** the browser records with `MediaRecorder` (webm/opus) and saves chunks to IndexedDB every 10 s so a crash loses nothing. Each continuous stretch is one **run**.
   - Flipping the **Closed Session** switch **stops** the current run, uploads it, and logs a `closedSessionGap`. Nothing is recorded until the switch is turned off, which starts a new run.
   - At the end of each run the browser asks `board-recording-upload-url` for a signed PUT URL and uploads one file per run.
4. **Transcription:** the secretary clicks "Transcribe" → `board-transcribe-start` sends each run's signed **read** URL to AssemblyAI with `speaker_labels: true` and **`redact_pii: true`** (policy list in Section 5.3). AssemblyAI calls `board-transcribe-webhook` when done.
5. **Redaction:** the webhook stores the AssemblyAI-redacted text, then applies the org's **sensitive-terms list** (for example resident first names) with deterministic code. Status becomes `redacted_pending_review`. The server then **deletes the transcript at AssemblyAI** (`DELETE /v2/transcript/{id}`).
6. **Secretary review:** the secretary maps `Speaker A/B/C` to board members, adds manual redactions, and clicks **Approve redacted transcript**. Only now is status `redaction_approved`.
7. **AI drafting:** `board-minutes-draft-background` runs 3 Gemini calls on the **redacted** transcript plus in-app records: (a) draft minutes, (b) extract motions/votes as **suggestions**, (c) QA flags. Code-based checks are merged into the flags. The result is saved as `lrs_board_minutes` v1 with status `ai_draft`.
8. **Correction:** the secretary resolves flags and edits. Status goes `in_review` → **Distribute** → all members are notified and can comment for `minutesReviewWindowDays` (default 7).
9. **Approval at the next meeting:** an `approve_minutes` motion passes. The minutes become `approved` (immutable, SHA-256 stored), and `audioDeleteAfter = approvedAt + 30 days` is set.
10. **Publish (optional):** the chair/admin marks it publish → a `lrs_board_public_items` doc is created from the **public portion** (closed session stripped), shown on `/transparency`.
11. **Daily job:** deletes expired audio (unless `legalHold`), sends policy-review and minutes-review reminders, and closes between-meeting votes at their deadline.

### 2.3 Privacy layer boundaries (Layer 4, zero PHI)

| Rule | How it's enforced |
|---|---|
| Board functions **never** read or write Layer 2 (`clients`, `sessions`, `assessments`, `rviSnapshots`, `outcomeEvents`, `drugCourtComplianceSummaries`, `progressPathUsers`, `clinicianProfiles`) or Layer 3 (`user_recovery_data`, `users/{uid}/relapseAnalyses`, `inventories`, `journalEntries`, etc.) | The Admin SDK bypasses rules, so enforce it **in code**: `netlify/lib/board/firebaseAdmin.mts` exports a `boardDb()` wrapper whose `collection(name)` **throws** unless `name` starts with `lrs_board_`. The only exception is `users` (allowed fields: write `appRoles.lifeRecoverySociety`; read `email`, `name`). Add a unit test. |
| No AI sees unredacted text | `board-minutes-draft-background` and every other AI function load the transcript and **refuse** unless `status === 'redaction_approved'`. AI functions read only `lrs_board_transcript_parts` docs with `kind === 'redacted'`. |
| Closed session is never recorded or summarized | The recorder physically stops. The AI prompt receives only gap markers. The QA prompt flags any closed-session content leak. The public portion builder strips `executiveSessions`. |
| Raw audio lifetime is limited | Deleted at `approvedAt + audioRetentionDaysAfterApproval` (default 30) unless `legalHold === true`. |
| Vendors keep nothing | The AssemblyAI transcript is deleted right after it's fetched. Gemini must be a **paid-tier** key (paid-tier prompts aren't used for training). Emails carry links only. |
| Public site has no credentials | `/transparency` calls `/api/board-public`. The Firebase SDK only loads inside the `/board` lazy chunk. |

---

## 3. Data model

All collections live in Firestore project `gen-lang-client-0262683249`, database `ai-studio-pushforrecovery-266b51cc-47ce-45d9-8a5c-8c9f3d08c846`.

**Every document** has these common fields (named `AuditFields` below):

```ts
interface AuditFields {
  organizationId: string;      // e.g. 'lrs' — REQUIRED on every doc
  schemaVersion: 1;
  createdAt: Timestamp;        // server timestamp
  createdBy: string;           // uid, or 'system'
  updatedAt: Timestamp;
  updatedBy: string;
}
```

Put these TypeScript definitions in **`src/shared/board/types.ts`** so both the browser and the Netlify functions import the same types. (Functions may import from `src/`; `impact-sync.mts` already does.) Use `import type { Timestamp } from 'firebase/firestore'` in shared types, and convert to and from the Admin SDK `Timestamp` at the server boundary.

### 3.1 Enums (`src/shared/board/constants.ts`)

```ts
export const BOARD_ROLES = ['admin', 'board_chair', 'secretary', 'board_member'] as const;
export type BoardRole = typeof BOARD_ROLES[number];
export type AppRoleLrs = BoardRole | 'none';
export const OFFICER_ROLES: BoardRole[] = ['admin', 'board_chair', 'secretary'];
export type VoteChoice = 'aye' | 'nay' | 'abstain' | 'recuse';
export type DocType = 'bylaws' | 'policy' | 'procedure' | 'conflict_of_interest' | 'whistleblower' | 'financial_controls' | 'narr_compliance' | 'other';
export type MeetingType = 'regular' | 'special' | 'annual' | 'committee';
export type AgendaItemType = 'call_to_order' | 'approval_of_minutes' | 'report' | 'old_business' | 'new_business' | 'motion' | 'executive_session' | 'adjournment';
export type MotionType = 'main' | 'amendment' | 'approve_minutes' | 'adopt_policy' | 'adopt_bylaw_amendment' | 'unanimous_written_consent' | 'publish_item' | 'other';
export type VoteMethod = 'voice' | 'roll_call' | 'electronic_in_meeting' | 'written_consent';
export const DEFAULT_ORG_ID = 'lrs';
```

**Role permissions matrix** (enforced in `netlify/lib/board/auth.mts`):

| Action | admin | board_chair | secretary | board_member |
|---|:-:|:-:|:-:|:-:|
| Edit org settings, invite/deactivate members, change roles | ✅ | ✅ (not `admin` role) | ❌ | ❌ |
| Create/edit documents & versions, resolve suggestions | ✅ | ✅ | ✅ | ❌ |
| Suggest edits, comment, sign off, vote, disclose conflicts | ✅* | ✅* | ✅* | ✅ |
| Create meetings/agenda, record, transcribe, review transcript, edit minutes, record roll-call votes | ✅ | ✅ | ✅ | ❌ |
| Open/close motions | ✅ | ✅ | ✅ | ❌ |
| Publish / unpublish public items | ✅ | ✅ | ❌ | ❌ |
| View audit log | ✅ | ✅ | ✅ | ❌ |
| Toggle `legalHold` | ✅ | ✅ | ❌ | ❌ |

\* Officers vote only if `isVotingMember === true`. The super admin `rfannin25@gmail.com` (with `email_verified`) is always allowed to bootstrap an org.

### 3.2 Collections

#### `lrs_board_organizations/{organizationId}`
```ts
interface BoardOrganization extends AuditFields {
  name: string;                 // 'Life Recovery Society'
  legalName: string;
  state: 'OH' | string;
  ein?: string;
  tenantType: 'nonprofit';
  timezone: string;             // 'America/New_York'
  governance: {
    quorumRule: { type: 'majority_of_seated' | 'percent_of_seated' | 'fixed_number'; value?: number }; // default majority_of_seated
    motionPassRule: 'majority_of_present_voting' | 'majority_of_votes_cast' | 'two_thirds_of_present_voting'; // default majority_of_present_voting
    recusedCountTowardQuorum: boolean;          // default false (conservative) — LEGAL REVIEW
    abstentionsCountAsPresent: boolean;         // default true
    allowElectronicInMeetingVoting: boolean;    // default true
    allowRemoteAttendance: boolean;             // default true — LEGAL REVIEW
    allowBetweenMeetingVoting: boolean;         // default true
    betweenMeetingRequiresUnanimousWrittenConsent: boolean; // default true — LEGAL REVIEW
    allowProxyVoting: false;                    // fixed false in v1
    showRunningTally: boolean;                  // default false
    secondRequiredByDefault: boolean;           // default true
    minutesReviewWindowDays: number;            // default 7
    policyReviewCadenceMonths: number;          // default 12
    writtenConsentWindowDays: number;           // default 7
    audioRetentionDaysAfterApproval: number;    // default 30
    legalReviewStatus: 'pending' | 'approved';  // default 'pending'; UI banner while pending
    legalReviewNotes?: string;
  };
  ai: { provider: 'gemini'; minutesModel: string; fastModel: string; enabled: boolean };
  transcription: { provider: 'assemblyai'; enabled: boolean };
  sensitiveTermsDocId: string;  // -> lrs_board_sensitive_terms/{organizationId}
  legalHold: boolean;           // org-wide; pauses ALL audio deletion
  publicSlug: string;           // 'life-recovery-society'
}
```

#### `lrs_board_members/{organizationId}_{uid}`
```ts
interface BoardMember extends AuditFields {
  uid: string; email: string; displayName: string;
  role: BoardRole;
  officerTitle?: string;        // 'Treasurer', 'Vice Chair' (display only; no extra permissions in v1)
  isVotingMember: boolean;
  status: 'active' | 'inactive';
  termStart?: string; termEnd?: string;   // 'YYYY-MM-DD'
  activatedAt: Timestamp; deactivatedAt?: Timestamp;
  annualConflictDisclosureYear?: number;
  notificationPrefs: { email: boolean };
}
```

#### `lrs_board_invites/{organizationId}_{emailLowercased}` (server-only)
```ts
interface BoardInvite extends AuditFields {
  email: string; displayName: string; role: BoardRole; isVotingMember: boolean; officerTitle?: string;
  status: 'pending' | 'accepted' | 'revoked'; expiresAt: Timestamp; acceptedUid?: string; acceptedAt?: Timestamp;
}
```

#### `lrs_board_sensitive_terms/{organizationId}` (server-only; never returned to the browser in full)
```ts
interface SensitiveTerms extends AuditFields {
  terms: Array<{ term: string; replacement: string; caseSensitive: boolean }>; // e.g. resident first names -> '[RESIDENT]'
}
```
Only officers can add or remove terms, through `board-org` (`PATCH sensitive-terms`). The UI shows a **count** of terms and lets officers add, remove, or replace them. It never lists them to non-officers.

#### `lrs_board_documents/{documentId}`
```ts
interface BoardDocument extends AuditFields {
  docType: DocType; title: string; policyNumber?: string;
  status: 'draft' | 'in_review' | 'pending_vote' | 'adopted' | 'retired';
  currentVersionId: string | null;      // latest ADOPTED version
  workingVersionId: string | null;      // latest draft/proposed version
  currentVersionNumber: number | null;
  adoptedAt?: Timestamp;
  reviewCadenceMonths: number;          // defaults from org
  nextReviewDue?: string;               // 'YYYY-MM-DD'
  lastReviewReminderAt?: Timestamp;
  isPublic: boolean; publishedItemId?: string;
}
```

#### `lrs_board_document_versions/{versionId}` (immutable once `adopted` or `superseded`)
```ts
interface BoardDocumentVersion extends AuditFields {
  documentId: string; versionNumber: number;
  bodyMarkdown: string; bodySha256: string;     // hex SHA-256 of bodyMarkdown (UTF-8)
  changeSummary: string;
  status: 'draft' | 'proposed' | 'adopted' | 'superseded';
  basedOnVersionId: string | null;
  adoptedByMotionId: string | null;
  importedBaseline: boolean;                    // true for docs imported at launch without a motion
  adoptedAt?: Timestamp; effectiveDate?: string;
}
```

#### `lrs_board_document_suggestions/{suggestionId}`
```ts
interface BoardDocumentSuggestion extends AuditFields {
  documentId: string; versionId: string;
  authorUid: string; authorName: string;
  anchorText: string;           // exact substring of the version body (must occur exactly once)
  startOffset: number; endOffset: number;
  suggestedText: string;        // '' means delete
  rationale: string;
  status: 'open' | 'accepted' | 'rejected' | 'withdrawn';
  aiGenerated: boolean; aiCategory?: string; requiresLegalReview?: boolean;
  resolvedBy?: string; resolvedAt?: Timestamp; resolutionNote?: string;
}
```

#### `lrs_board_signoffs/{versionId}_{uid}` (immutable)
```ts
interface BoardSignoff extends AuditFields {
  documentId: string; versionId: string; versionSha256: string;
  uid: string; memberName: string;
  attestationText: string;      // exact text shown, e.g. 'I have read and agree to comply with ... version 3 (sha256 ab12…)'
  signedAt: Timestamp;          // server time
  userAgent: string; ipHash: string;   // sha256(ip + AUDIT_HASH_SALT)
}
```

#### `lrs_board_conflict_disclosures/{disclosureId}`
```ts
interface ConflictDisclosure extends AuditFields {
  uid: string; memberName: string;
  scope: 'annual' | 'motion';
  year?: number; motionId?: string;
  description: string;          // member's own words; keep it about relationships/finances, not health
  disclosedAt: Timestamp;
}
```

#### `lrs_board_meetings/{meetingId}`
```ts
interface BoardMeeting extends AuditFields {
  title: string; meetingType: MeetingType;
  scheduledStart: Timestamp; scheduledEnd?: Timestamp;
  location?: string; isVirtual: boolean; videoLink?: string;
  status: 'scheduled' | 'in_progress' | 'adjourned' | 'minutes_draft' | 'minutes_in_review' | 'minutes_approved' | 'cancelled';
  noticeSentAt?: Timestamp;
  presidingUid?: string; recordingSecretaryUid?: string;
  calledToOrderAt?: Timestamp; adjournedAt?: Timestamp;
  attendance: Array<{
    uid: string; name: string; isVotingMember: boolean;
    status: 'present' | 'absent' | 'excused';
    attendedVia?: 'in_person' | 'video' | 'phone';
    arrivedAt?: Timestamp; departedAt?: Timestamp;
  }>;
  guests: Array<{ name: string; affiliation?: string }>;
  seatedVotingCount: number;            // snapshot at call to order
  quorumRequired: number;               // computed by quorum.ts at call to order
  quorumSnapshot?: { at: Timestamp; presentVoting: number; required: number; met: boolean };
  recordingEnabled: boolean;
  recordingConsentConfirmed: boolean; recordingConsentConfirmedBy?: string; recordingConsentConfirmedAt?: Timestamp;
  currentMinutesId?: string;
  legalHold: boolean;
}
```

#### `lrs_board_agenda_items/{agendaItemId}`
```ts
interface BoardAgendaItem extends AuditFields {
  meetingId: string; order: number; title: string; description?: string;
  itemType: AgendaItemType; isClosedSession: boolean;
  presenterUid?: string; linkedDocumentId?: string; linkedMinutesId?: string;
  expectedMotionText?: string;
  status: 'pending' | 'in_progress' | 'done' | 'deferred';
}
```

#### `lrs_board_recordings/{recordingId}`
```ts
interface BoardRecording extends AuditFields {
  meetingId: string;
  runs: Array<{
    runIndex: number; startedAt: Timestamp; endedAt?: Timestamp;
    storagePath?: string;        // lrs_board_audio/{orgId}/{meetingId}/run_{runIndex}.webm
    contentType?: string; sizeBytes?: number; durationSec?: number;
    uploadStatus: 'recording' | 'uploading' | 'uploaded' | 'failed';
    assemblyTranscriptId?: string; transcriptStatus?: 'queued' | 'processing' | 'completed' | 'error';
    source: 'live' | 'uploaded_file';
  }>;
  closedSessionGaps: Array<{ agendaItemId?: string; startedAt: Timestamp; endedAt?: Timestamp }>;
  status: 'recording' | 'uploaded' | 'transcribing' | 'transcribed' | 'failed' | 'audio_deleted';
  audioDeleteAfter?: Timestamp; audioDeletedAt?: Timestamp;
}
```

#### `lrs_board_transcripts/{meetingId}` (header doc)
```ts
interface BoardTranscript extends AuditFields {
  meetingId: string; recordingId: string;
  status: 'processing' | 'redacted_pending_review' | 'redaction_approved';
  partCount: number; segmentCount: number;
  speakerMap: Record<string, { uid?: string; name: string }>; // key: `${runIndex}:${speakerLabel}`
  lowConfidenceSegmentCount: number;
  manualRedactionCount: number; autoRedactionCount: number;
  redactionApprovedBy?: string; redactionApprovedAt?: Timestamp;
  provider: 'assemblyai'; speechModelUsed?: string;
}
```

#### `lrs_board_transcript_parts/{meetingId}_redacted_{partIndex}`
To stay under Firestore's 1 MB document limit, split segments into parts of **≤ 400 segments** each.
```ts
interface BoardTranscriptPart extends AuditFields {
  meetingId: string; kind: 'redacted';          // ONLY kind in v1 — unredacted text is never stored
  partIndex: number;
  transcriptStatus: BoardTranscript['status'];  // denormalized for security rules
  segments: Array<{
    id: string;                 // `r{runIndex}-s{n}` stable id used by AI sourceSegmentIds
    runIndex: number; speakerLabel: string; speakerName?: string; speakerUid?: string;
    startMs: number; endMs: number;             // offset from meeting call-to-order
    text: string; confidence: number; lowConfidence: boolean; // lowConfidence = confidence < 0.6
    redactions: Array<{ category: string; method: 'assemblyai' | 'sensitive_term' | 'pattern' | 'manual' }>;
  }>;
}
```

#### `lrs_board_minutes/{minutesId}` (immutable once `approved`)
```ts
interface BoardMinutes extends AuditFields {
  meetingId: string; versionNumber: number; previousVersionId?: string;
  status: 'ai_draft' | 'in_review' | 'distributed' | 'pending_approval' | 'approved' | 'superseded';
  body: MinutesDraft;           // JSON from Section 7.2 schema, edited by secretary
  bodyMarkdown: string;         // rendered from body by src/shared/board/renderMinutes.ts
  publicBodyMarkdown?: string;  // rendered with executiveSessions & non-public sections stripped
  publicSummary?: string;       // Phase 4 AI summary, secretary-edited
  flags: Array<{
    id: string; type: string; severity: 'blocker' | 'warning' | 'info';
    message: string; sourceSegmentIds: string[]; minutesPath?: string; suggestedFix?: string;
    origin: 'ai' | 'code'; resolved: boolean; resolvedBy?: string; resolvedAt?: Timestamp; resolutionNote?: string;
  }>;
  motionSuggestions: MotionExtraction['motions']; // Section 7.3; never auto-become motions
  ai?: { model: string; promptVersion: string; generatedAt: Timestamp; inputTokens?: number; outputTokens?: number };
  distributedAt?: Timestamp; distributedTo: string[]; reviewDeadline?: Timestamp;
  approval?: {
    approvedAt: Timestamp; approvedAtMeetingId: string;
    approvedByMotionId: string | null;    // null only for Phase 2 interim manual entry
    interimManualRecord?: { method: 'voice'; movedByName: string; secondedByName: string; result: 'passed' };
    sha256: string;                       // sha256 of bodyMarkdown at approval
  };
  isPublished: boolean; publishedItemId?: string;
}
```
Distribute is allowed only when **no unresolved `blocker` flags** remain.

#### `lrs_board_minutes_comments/{commentId}`
```ts
interface MinutesComment extends AuditFields {
  minutesId: string; meetingId: string; authorUid: string; authorName: string;
  minutesPath?: string; text: string; status: 'open' | 'resolved';
  resolvedBy?: string; resolvedAt?: Timestamp;
}
```

#### `lrs_board_motions/{motionId}`
```ts
interface BoardMotion extends AuditFields {
  meetingId: string | null;     // null = between-meeting / written consent
  agendaItemId?: string;
  motionNumber: string;         // `${YYYY}-${seq}` per org, assigned in a transaction on lrs_board_counters/{orgId}
  motionType: MotionType; text: string;
  movedByUid?: string; movedByName?: string;
  secondedByUid?: string; secondedByName?: string;
  requiresSecond: boolean;
  voteMethod: VoteMethod;
  status: 'draft' | 'pending_second' | 'open' | 'closed' | 'withdrawn' | 'tabled';
  rulesSnapshot: BoardOrganization['governance'];   // frozen copy at open
  quorumAtOpen?: { presentVoting: number; required: number; met: boolean };
  eligibleVoterUids: string[];  // voting members present (in meeting) or all seated voting members (written consent)
  openedAt?: Timestamp; closesAt?: Timestamp; closedAt?: Timestamp;
  result?: 'passed' | 'failed' | 'no_quorum' | 'invalid';
  tally?: { aye: number; nay: number; abstain: number; recuse: number; notVoted: number };
  resultExplanation?: string;   // human-readable from voteTally.ts, e.g. '4 of 5 present voting directors voted Aye (needed 3).'
  linkedDocumentVersionId?: string; linkedMinutesId?: string; linkedPublicSourceId?: string;
  origin: 'manual' | 'ai_suggestion_confirmed';
  sourceSegmentIds: string[];
  legalBasisNote?: string;
}
```

#### `lrs_board_votes/{motionId}_{uid}`
```ts
interface BoardVote extends AuditFields {
  motionId: string; uid: string; memberName: string;
  vote: VoteChoice;
  recusalReason?: string; conflictDisclosureId?: string;     // required when vote === 'recuse'
  castAt: Timestamp;
  castVia: 'self_electronic' | 'recorded_by_secretary' | 'written_consent';
  recordedByUid?: string;
  writtenConsentAttestation?: string;   // exact text for written consent
  motionClosed: boolean;                // set true on every vote doc when the motion closes (security rules use it)
  changeCount: number;                  // a vote may change only while the motion is open; each change is audited
}
```

#### `lrs_board_notifications/{notificationId}`
```ts
interface BoardNotification extends AuditFields {
  recipientUid: string;
  type: 'meeting_notice' | 'minutes_distributed' | 'minutes_review_reminder' | 'vote_requested' | 'vote_closing_soon' | 'policy_review_due' | 'signoff_requested' | 'suggestion_added' | 'invite';
  title: string; body: string;  // short, NO transcript/minutes content
  link: string;                 // '/board/...'
  readAt: Timestamp | null;
  emailStatus: 'queued' | 'sent' | 'failed' | 'skipped';
}
```

#### `lrs_board_audit_log/{autoId}` (append-only, tamper-evident)
```ts
interface BoardAuditEntry {
  organizationId: string; schemaVersion: 1;
  sequence: number;             // per-org, gapless
  at: Timestamp;
  actorUid: string; actorEmail: string; actorRole: BoardRole | 'super_admin' | 'system';
  action: string;               // e.g. 'member.invite', 'document.version.create', 'signoff.create', 'meeting.call_to_order',
                                // 'recording.run.upload', 'transcript.redaction.approve', 'minutes.ai_draft', 'minutes.distribute',
                                // 'minutes.approve', 'motion.open', 'vote.cast', 'vote.change', 'motion.close', 'public.publish', 'audio.delete'
  targetCollection: string; targetId: string;
  summary: string;              // human-readable, no sensitive text
  beforeSha256: string | null; afterSha256: string | null;   // hash of the target doc JSON before/after
  prevEntryHash: string;        // entryHash of sequence-1 ('GENESIS' for first)
  entryHash: string;            // sha256(prevEntryHash + canonicalJSON(entry without entryHash))
  ipHash?: string; userAgent?: string;
}
```

#### `lrs_board_audit_heads/{organizationId}` (server-only)
`{ organizationId, lastSequence: number, lastEntryHash: string, updatedAt }`. It's updated **in the same Firestore transaction** as each audit entry, which gives gapless sequence numbers and a valid chain.

#### `lrs_board_counters/{organizationId}` (server-only)
`{ organizationId, motionSeqByYear: Record<string, number> }`

#### `lrs_board_public_items/{publicItemId}` (the ONLY publicly readable collection)
```ts
interface BoardPublicItem extends AuditFields {
  itemType: 'minutes' | 'summary' | 'policy' | 'annual_report';
  title: string; meetingDate?: string; docType?: DocType;
  bodyMarkdown: string;         // public portion only
  sourceCollection: 'lrs_board_minutes' | 'lrs_board_document_versions';
  sourceId: string; sourceSha256: string;
  authorizedByMotionId?: string;
  isPublished: boolean; publishedAt: Timestamp; publishedBy: string;
  unpublishedAt?: Timestamp; unpublishedBy?: string;
}
```

### 3.3 Firestore composite indexes needed

Add these to the ecosystem's `firestore.indexes.json` (or create them via the console link that the first failing query prints). All are ascending unless marked:

| Collection | Fields |
|---|---|
| `lrs_board_members` | `organizationId`, `status`, `displayName` |
| `lrs_board_documents` | `organizationId`, `docType`, `title` |
| `lrs_board_documents` | `organizationId`, `nextReviewDue` |
| `lrs_board_document_versions` | `organizationId`, `documentId`, `versionNumber` DESC |
| `lrs_board_document_suggestions` | `organizationId`, `documentId`, `status`, `createdAt` |
| `lrs_board_signoffs` | `organizationId`, `versionId`, `signedAt` |
| `lrs_board_meetings` | `organizationId`, `scheduledStart` DESC |
| `lrs_board_agenda_items` | `organizationId`, `meetingId`, `order` |
| `lrs_board_transcript_parts` | `organizationId`, `meetingId`, `partIndex` |
| `lrs_board_minutes` | `organizationId`, `meetingId`, `versionNumber` DESC |
| `lrs_board_minutes_comments` | `organizationId`, `minutesId`, `createdAt` |
| `lrs_board_motions` | `organizationId`, `meetingId`, `createdAt` |
| `lrs_board_motions` | `organizationId`, `status`, `closesAt` |
| `lrs_board_votes` | `organizationId`, `motionId`, `castAt` |
| `lrs_board_notifications` | `organizationId`, `recipientUid`, `createdAt` DESC |
| `lrs_board_audit_log` | `organizationId`, `sequence` DESC |
| `lrs_board_public_items` | `organizationId`, `isPublished`, `publishedAt` DESC |

Every browser query **must** include `where('organizationId', '==', orgId)`. Otherwise the security rules (which check `resource.data.organizationId`) will reject the query.

---

## 4. Firestore and Storage security rules

### 4.1 Changes to the canonical file `C:\Users\rfann\OneDrive\Progress Path\firestore.ecosystem.rules`

**Change A — close the self-escalation hole (REQUIRED, Phase 1, first task).** Replace the existing `isSelfNonEscalatingAppRoles` function (around line 143) with:

```
    function isSelfNonEscalatingAppRoles(appRoles) {
      return appRoles is map &&
        (!('progressPath' in appRoles) || appRoles.progressPath == 'none') &&
        (!('pushForRecovery' in appRoles) || appRoles.pushForRecovery in ['client', 'recovery_user', 'resident', 'none']) &&
        (!('hopeDealers' in appRoles) || appRoles.hopeDealers in ['member', 'none']) &&
        (!('lifeRecoverySociety' in appRoles) || appRoles.lifeRecoverySociety == 'none');
    }
```

**Change B — update the header comment** (lines 5–14) so it lists `4. Life Recovery Society (Board Governance — Zero PHI)`.

**Change C — add helpers.** Insert directly after the `isHopeDealersStaff()` function (after line ~131):

```
    // --- Layer 4 (Life Recovery Society Board Governance) Helpers ---
    // Authority = org-scoped membership doc lrs_board_members/{orgId}_{uid}.
    function isLrsBoardMember(orgId) {
      return isSignedIn() &&
        orgId is string &&
        exists(/databases/$(database)/documents/lrs_board_members/$(orgId + '_' + request.auth.uid)) &&
        get(/databases/$(database)/documents/lrs_board_members/$(orgId + '_' + request.auth.uid)).data.status == 'active';
    }

    function lrsBoardRoleIn(orgId, roles) {
      return isLrsBoardMember(orgId) &&
        get(/databases/$(database)/documents/lrs_board_members/$(orgId + '_' + request.auth.uid)).data.role in roles;
    }

    function isLrsBoardOfficer(orgId) {
      return isSuperAdmin() || lrsBoardRoleIn(orgId, ['admin', 'board_chair', 'secretary']);
    }

    function isLrsBoardReader(orgId) {
      return isSuperAdmin() || isLrsBoardMember(orgId);
    }
```

**Change D — add match blocks.** Insert after the `hope_dealers_walks` block (after line ~463) and **before** the `ecosystem_manifest` block:

```
    // =========================================================================
    // LAYER 4: LIFE RECOVERY SOCIETY — BOARD GOVERNANCE SUITE (Zero PHI)
    // ALL writes go through Netlify functions (Firebase Admin SDK bypasses rules).
    // Browsers are read-only, except marking their own notifications read.
    // Every client query MUST filter on organizationId.
    // =========================================================================

    match /lrs_board_organizations/{orgId} {
      allow get: if isLrsBoardReader(orgId);
      allow list: if false;
      allow write: if false;
    }

    match /lrs_board_members/{memberId} {
      allow get: if isSignedIn() && resource != null && (
        resource.data.uid == request.auth.uid ||
        isLrsBoardReader(resource.data.organizationId)
      );
      allow list: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }

    // Server-only collections (no client access at all)
    match /lrs_board_invites/{inviteId} { allow read, write: if false; }
    match /lrs_board_sensitive_terms/{orgId} { allow read, write: if false; }
    match /lrs_board_audit_heads/{orgId} { allow read, write: if false; }
    match /lrs_board_counters/{orgId} { allow read, write: if false; }

    // Member-readable governance records
    match /lrs_board_documents/{documentId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_document_versions/{versionId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_document_suggestions/{suggestionId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_signoffs/{signoffId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_conflict_disclosures/{disclosureId} {
      allow read: if isSignedIn() && (
        isLrsBoardOfficer(resource.data.organizationId) ||
        (isLrsBoardMember(resource.data.organizationId) && resource.data.uid == request.auth.uid)
      );
      allow write: if false;
    }
    match /lrs_board_meetings/{meetingId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_agenda_items/{agendaItemId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_recordings/{recordingId} {
      allow read: if isSignedIn() && isLrsBoardOfficer(resource.data.organizationId);
      allow write: if false;
    }
    // Redacted transcript: officers always; members only after redaction approval
    match /lrs_board_transcripts/{meetingId} {
      allow read: if isSignedIn() && (
        isLrsBoardOfficer(resource.data.organizationId) ||
        (isLrsBoardMember(resource.data.organizationId) && resource.data.status == 'redaction_approved')
      );
      allow write: if false;
    }
    match /lrs_board_transcript_parts/{partId} {
      allow read: if isSignedIn() && resource.data.kind == 'redacted' && (
        isLrsBoardOfficer(resource.data.organizationId) ||
        (isLrsBoardMember(resource.data.organizationId) && resource.data.transcriptStatus == 'redaction_approved')
      );
      allow write: if false;
    }
    // Minutes: officers see AI drafts; members see from distribution onward
    match /lrs_board_minutes/{minutesId} {
      allow read: if isSignedIn() && (
        isLrsBoardOfficer(resource.data.organizationId) ||
        (isLrsBoardMember(resource.data.organizationId) &&
          resource.data.status in ['distributed', 'pending_approval', 'approved', 'superseded'])
      );
      allow write: if false;
    }
    match /lrs_board_minutes_comments/{commentId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_motions/{motionId} {
      allow read: if isSignedIn() && isLrsBoardReader(resource.data.organizationId);
      allow write: if false;
    }
    // Votes: own vote always; everyone's after the motion closes; officers always
    match /lrs_board_votes/{voteId} {
      allow read: if isSignedIn() && (
        isLrsBoardOfficer(resource.data.organizationId) ||
        (isLrsBoardMember(resource.data.organizationId) &&
          (resource.data.uid == request.auth.uid || resource.data.motionClosed == true))
      );
      allow write: if false;
    }
    match /lrs_board_audit_log/{entryId} {
      allow read: if isSignedIn() && isLrsBoardOfficer(resource.data.organizationId);
      allow write: if false;
    }
    match /lrs_board_notifications/{notificationId} {
      allow read: if isSignedIn() && resource.data.recipientUid == request.auth.uid;
      allow update: if isSignedIn() &&
        resource.data.recipientUid == request.auth.uid &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(['readAt']) &&
        request.resource.data.readAt == request.time;
      allow create, delete: if false;
    }

    // Public transparency items (only published docs are readable by anyone)
    match /lrs_board_public_items/{publicItemId} {
      allow get, list: if resource.data.isPublished == true;
      allow write: if false;
    }
```

Note on `get()` limits: each of these rules uses at most 2 `exists`/`get` calls on the same membership doc (Firestore caches repeated reads of the same path in one evaluation), which is well under the per-request limit.

### 4.2 Mirror and publish

1. Copy the full updated file over `C:\Users\rfann\antigravity\PUSH-for-Recovery\firestore.rules` (the ledger says it is a mirror).
2. **The owner publishes** the rules in Firebase Console → Firestore → (named database) → Rules. Before publishing, run the **Rules Playground** cases in task 1.7.
3. The builder must **ask the owner before committing or pushing** in the Progress Path or PUSH repos (they are separate git repos).

### 4.3 Firebase Storage rules

Clients never touch Storage directly. Uploads and reads use **V4 signed URLs** from Netlify functions. (Storage rules' `firestore.get()` cross-service checks only reach the `(default)` database, and our board data is in a **named** database, so signed URLs are the reliable option.)

**Merge** this block into the bucket's existing Storage rules. **Do not replace other apps' rules.** If the builder can't find the current Storage rules, **stop and ask the owner.**

```
    match /lrs_board_audio/{allPaths=**} {
      // Board meeting audio: access ONLY via short-lived signed URLs from Netlify functions.
      allow read, write: if false;
    }
```

**Bucket CORS (owner runs once).** Save as `cors.json`, then run `gcloud storage buckets update gs://<BUCKET> --cors-file=cors.json`:
```json
[{ "origin": ["https://liferecoverysociety.org", "http://localhost:8888", "http://localhost:5173"],
   "method": ["PUT", "GET"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600 }]
```

---

## 5. API and Netlify functions

### 5.1 Conventions (all `board-*` functions)

- **Location:** `netlify/functions/board-<name>.mts`, reachable at `/api/board-<name>` through the existing redirect. Use the modern Netlify signature: `export default async (req: Request, context: Context) => Response` plus `export const config: Config = { path?: ... }` only where needed.
- **Shared server code** goes in **`netlify/lib/board/`** (outside the functions directory so Netlify doesn't deploy it as functions). Import it with relative paths.
- **Auth:** the browser sends `Authorization: Bearer <Firebase ID token>`. `requireBoardAuth(req, { orgId, roles?, requireVoting? })` in `netlify/lib/board/auth.mts`:
  1. `admin.auth().verifyIdToken(token, true)` (also checks revocation).
  2. Loads `lrs_board_members/{orgId}_{uid}`. Requires `status === 'active'`, and `role ∈ roles` when `roles` is given.
  3. For role-changing or settings actions, also requires `email_verified === true`.
  4. Super admin (`rfannin25@gmail.com`, verified) passes all checks.
  5. Returns `{ uid, email, member, isSuperAdmin }`, or throws a typed 401/403.
- **Org:** every request body or query includes `organizationId`. Default it to `process.env.BOARD_DEFAULT_ORG_ID` (`lrs`) only on the client, never on the server.
- **Responses:** JSON `{ ok: true, data }` or `{ ok: false, error: { code, message } }`. CORS allowed origins come from `BOARD_ALLOWED_ORIGINS` (comma-separated). **Never `*`.**
- **Methods:** a function handles several actions through `?action=` or the HTTP method, as listed below. Reject unknown actions with 400.
- **Validation:** validate every input with hand-written guards in `src/shared/board/validate.ts`. No new validation library is required; zod is acceptable if preferred. Max string lengths: title 200, text fields 20,000, motion text 4,000.
- **Audit:** every state change calls `writeAudit(tx, {...})` **inside the same Firestore transaction** as the change.
- **Rate limit:** AI and transcription endpoints allow at most 10 calls per org per hour, tracked in `lrs_board_counters/{orgId}.aiCallsByHour`.

### 5.2 Endpoint list

| # | Function file | Method / action | Inputs | Output | Auth |
|---|---|---|---|---|---|
| 1 | `board-session.mts` | `GET` | `organizationId` | `{ member, org (governance, ai, transcription — no sensitive terms), unreadNotifications }` | any active member |
| 2 | `board-org.mts` | `POST ?action=bootstrap` | `{ organizationId:'lrs', name, legalName }` | org doc + caller's admin membership (idempotent) | super admin only |
| | | `PATCH ?action=settings` | partial `governance` / `ai` / `transcription` | updated org | admin, board_chair |
| | | `PATCH ?action=sensitive-terms` | `{ add?: [...], remove?: [term] }` | `{ count }` | officers |
| | | `PATCH ?action=legal-hold` | `{ legalHold: boolean, meetingId? }` | ok | admin, board_chair |
| 3 | `board-members.mts` | `GET` | `organizationId` | members + pending invites | officers |
| | | `POST ?action=invite` | `{ email, displayName, role, isVotingMember, officerTitle? }` | invite (+ email link `/board/accept`) | admin, board_chair (chair cannot grant `admin`) |
| | | `PATCH ?action=update` | `{ uid, role?, isVotingMember?, officerTitle?, termStart?, termEnd? }` | member; also syncs `users/{uid}.appRoles.lifeRecoverySociety` | admin, board_chair |
| | | `POST ?action=deactivate` | `{ uid }` | member (status inactive; sets appRoles key to `none` if no other active org) | admin, board_chair |
| | | `POST ?action=revoke-invite` | `{ email }` | ok | admin, board_chair |
| 4 | `board-accept-invite.mts` | `POST` | `{ organizationId }` (email comes from the verified token) | new membership doc; sets appRoles key | signed-in, `email_verified`, matching pending invite |
| 5 | `board-documents.mts` | `POST ?action=create` | `{ docType, title, policyNumber?, reviewCadenceMonths?, initialBody, importedBaseline?, adoptedAt?, effectiveDate? }` | doc + v1 | officers |
| | | `POST ?action=new-version` | `{ documentId, bodyMarkdown, changeSummary, basedOnVersionId }` | version (draft) | officers |
| | | `POST ?action=apply-suggestions` | `{ documentId, versionId, suggestionIds[] }` | new draft version with accepted suggestions applied | officers |
| | | `POST ?action=propose` | `{ documentId, versionId }` | version → `proposed`, doc → `pending_vote` (Phase 3 creates the `adopt_policy` motion) | officers |
| | | `POST ?action=request-signoff` | `{ documentId, versionId }` | notifications to members missing a sign-off | officers |
| | | `POST ?action=retire` | `{ documentId }` | doc → `retired` | admin, board_chair |
| 6 | `board-suggestions.mts` | `POST ?action=create` | `{ documentId, versionId, anchorText, startOffset, endOffset, suggestedText, rationale }` | suggestion (server checks anchorText matches body at those offsets) | any active member |
| | | `POST ?action=resolve` | `{ suggestionId, status:'accepted'\|'rejected', resolutionNote? }` | suggestion | officers |
| | | `POST ?action=withdraw` | `{ suggestionId }` | suggestion | author only |
| 7 | `board-signoff.mts` | `POST` | `{ documentId, versionId }` | signoff (server builds attestationText, uses version's stored sha256) | any active member; version must be `adopted`; one per member per version (409 if it exists) |
| 8 | `board-policy-suggest.mts` | `POST` | `{ documentId, versionId, focus? }` | AI suggestions saved as `aiGenerated` suggestions (Section 7.5) | officers; Phase 1 ships this disabled behind `org.ai.enabled`; it is turned on in Phase 2 when the Gemini lib exists |
| 9 | `board-conflicts.mts` | `POST` | `{ scope, year?, motionId?, description }` | disclosure | any active member (self only) |
| 10 | `board-meetings.mts` | `POST ?action=create` | `{ title, meetingType, scheduledStart, scheduledEnd?, location?, isVirtual, videoLink?, recordingEnabled }` | meeting (+ auto `approval_of_minutes` item if pending minutes exist) | officers |
| | | `PATCH ?action=update` | partial | meeting | officers |
| | | `POST ?action=send-notice` | `{ meetingId }` | notifications/emails | officers |
| | | `POST ?action=attendance` | `{ meetingId, entries:[{uid,status,attendedVia?,arrivedAt?,departedAt?}], guests? }` | meeting + recomputed quorum | officers |
| | | `POST ?action=call-to-order` | `{ meetingId, presidingUid, recordingConsentConfirmed }` | meeting (status `in_progress`, quorumSnapshot) | officers |
| | | `POST ?action=adjourn` | `{ meetingId }` | meeting (`adjourned`) | officers |
| | | `POST ?action=cancel` | `{ meetingId }` | meeting | officers |
| 11 | `board-agenda.mts` | `POST`/`PATCH`/`DELETE` | agenda item fields; `reorder: [{id, order}]` | items | officers |
| 12 | `board-recording.mts` | `POST ?action=start-run` | `{ meetingId, source:'live'\|'uploaded_file' }` | `{ recordingId, runIndex }` | officers; meeting `in_progress` (live) or any status (upload) |
| | | `POST ?action=upload-url` | `{ recordingId, runIndex, contentType, sizeBytes }` | `{ url, storagePath, expiresAt }` (V4 signed PUT, 30 min, max 500 MB) | officers |
| | | `POST ?action=finish-run` | `{ recordingId, runIndex, durationSec }` | run `uploaded` (server checks the object exists) | officers |
| | | `POST ?action=closed-session` | `{ recordingId, on:boolean, agendaItemId? }` | gap start/end | officers |
| 13 | `board-transcribe-start.mts` | `POST` | `{ meetingId }` | runs queued at AssemblyAI | officers; all runs `uploaded`; `org.transcription.enabled` |
| 14 | `board-transcribe-webhook.mts` | `POST` (from AssemblyAI) | AssemblyAI payload `{ transcript_id, status }` | 200 | header `X-Board-Webhook-Secret` must equal `ASSEMBLYAI_WEBHOOK_SECRET`; looks up the run by `assemblyTranscriptId` |
| 15 | `board-transcript.mts` | `PATCH ?action=speaker-map` | `{ meetingId, map: { 'runIdx:A': { uid?, name } } }` | transcript (names applied to parts) | officers |
| | | `PATCH ?action=redact` | `{ meetingId, segmentId, start, end, category }` | part (text replaced with `[REDACTED-<CATEGORY>]`) | officers |
| | | `PATCH ?action=edit-text` | `{ meetingId, segmentId, text }` | part (for fixing mis-hearings; audited) | officers; status not approved |
| | | `POST ?action=approve-redaction` | `{ meetingId, confirm: true }` | status `redaction_approved` | secretary, board_chair, admin |
| | | `POST ?action=reopen` | `{ meetingId }` | back to `redacted_pending_review` (only if no minutes beyond `ai_draft`) | officers |
| 16 | `board-minutes-draft-background.mts` | `POST` (Netlify **background**, returns 202) | `{ organizationId, meetingId, idToken }` (auth re-verified inside) | writes `lrs_board_minutes` v(n) `ai_draft`, meeting → `minutes_draft` | officers; transcript `redaction_approved` |
| 17 | `board-minutes.mts` | `PATCH ?action=edit` | `{ minutesId, body }` | new version if status ≥ `distributed`, else in-place; re-renders markdown | officers; not `approved` |
| | | `POST ?action=resolve-flag` | `{ minutesId, flagId, resolutionNote }` | minutes | officers |
| | | `POST ?action=distribute` | `{ minutesId }` | status `distributed`, reviewDeadline, notifications | officers; zero open `blocker` flags |
| | | `POST ?action=comment` / `resolve-comment` | `{ minutesId, text, minutesPath? }` / `{ commentId }` | comment | members / officers |
| | | `POST ?action=mark-pending-approval` | `{ minutesId }` | status `pending_approval` | officers |
| | | `POST ?action=record-interim-approval` | `{ minutesId, approvedAtMeetingId, movedByName, secondedByName }` | approved (Phase 2 only; removed once Phase 3 ships) | secretary, board_chair, admin |
| 18 | `board-motions.mts` | `POST ?action=create` | `{ meetingId\|null, agendaItemId?, motionType, text, movedByUid?, requiresSecond?, voteMethod, linkedDocumentVersionId?, linkedMinutesId?, linkedPublicSourceId?, fromSuggestionTempId? }` | motion (`draft` or `pending_second`) | officers create in-meeting motions; any voting member may **propose** a between-meeting written consent (`status:'draft'`) that an officer then opens |
| | | `POST ?action=second` | `{ motionId, secondedByUid }` | motion | officers (in meeting) |
| | | `POST ?action=open` | `{ motionId, closesAt? }` | motion `open`, `rulesSnapshot`, `quorumAtOpen`, `eligibleVoterUids` (rejects if no quorum for in-meeting) | officers |
| | | `POST ?action=close` | `{ motionId }` | tally + result via `voteTally.ts`; sets `motionClosed` on votes; triggers side effects (Section 6, task 3.6) | officers (or the daily job for expired written consents) |
| | | `POST ?action=withdraw` / `table` | `{ motionId }` | motion | officers |
| 19 | `board-vote.mts` | `POST ?action=cast` | `{ motionId, vote, recusalReason?, conflictDescription?, writtenConsentAttestation? }` | vote | caller ∈ `eligibleVoterUids`, motion `open`, `isVotingMember` |
| | | `POST ?action=record` | `{ motionId, entries:[{ uid, vote, recusalReason? }] }` | votes (`recorded_by_secretary`) for voice / roll-call | officers |
| 20 | `board-audit.mts` | `GET` | `organizationId, limit, before?` | entries | officers |
| | | `GET ?action=verify` | `organizationId` | `{ valid, checked, brokenAtSequence? }` (recomputes the hash chain) | officers |
| | | `GET ?action=export` | `organizationId, from, to` | CSV download | officers |
| 21 | `board-publish.mts` | `POST ?action=publish` | `{ sourceCollection, sourceId, title, publicSummary?, authorizedByMotionId? }` | public item | admin, board_chair; source must be `approved` minutes or an `adopted` version |
| | | `POST ?action=unpublish` | `{ publicItemId }` | item `isPublished:false` | admin, board_chair |
| 22 | `board-public.mts` | `GET` | `organizationId=lrs&type?=` | published items (title, date, type, bodyMarkdown) | **public**; `Cache-Control: public, max-age=300` |
| 23 | `board-public-summary.mts` | `POST` | `{ minutesId }` | AI draft `publicSummary` saved to minutes (Section 7.6) | officers; minutes `approved` |
| 24 | `board-scheduled-maintenance.mts` | Scheduled `@daily` (`export const config = { schedule: '@daily' }`) | — | deletes expired audio, sends reminders, closes expired written-consent motions, expires invites | system |

### 5.3 Server libraries (`netlify/lib/board/`)

| File | Purpose |
|---|---|
| `firebaseAdmin.mts` | Initializes `firebase-admin` once from `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (convert `\n` to newlines). `getFirestore(app, process.env.FIRESTORE_DATABASE_ID)` (**named DB**). `getStorage().bucket(process.env.FIREBASE_STORAGE_BUCKET)`. Exports `boardDb()` guard (throws for non-`lrs_board_` collections except an allow-listed `users` field write). |
| `http.mts` | `json()`, `error()`, CORS from `BOARD_ALLOWED_ORIGINS`, `readJson(req, maxBytes)`, `getClientMeta(req)` → `{ ipHash, userAgent }`. |
| `auth.mts` | `requireBoardAuth()` (5.1), `assertRole()`, typed `HttpError`. |
| `audit.mts` | `writeAudit(tx, entry)` using `lrs_board_audit_heads`, plus a canonical-JSON hasher (sorted keys). |
| `notify.mts` | `notifyMembers(orgId, uids, {type,title,body,link})` creates notification docs, then sends email through the Resend REST API (`POST https://api.resend.com/emails`, `Authorization: Bearer RESEND_API_KEY`, from `BOARD_EMAIL_FROM`). Email body = title + "Open the board portal: https://liferecoverysociety.org" + link. **No content.** Failures set `emailStatus:'failed'` and never throw. |
| `gemini.mts` | `generateJson({ model, system, user, schema, temperature: 0.2 })` with `@google/genai`, `responseMimeType: 'application/json'`, `responseSchema`. Validates output with the matching guard; retries once on invalid JSON. Logs token counts. Model names come from env (`GEMINI_MODEL_MINUTES`, `GEMINI_MODEL_FAST`). **No model-list probing.** |
| `assemblyai.mts` | Adapted from `Progress Path/src/app/api/transcribe/assemblyai/route.ts`: `submitTranscript({ audioUrl, webhookUrl })` with `speech_models: ['universal-3-pro']` falling back to `['universal-2']` (same fallback logic), `speaker_labels: true`, `punctuate: true`, `format_text: true`, `word_boost: GOVERNANCE_VOCAB`, `boost_param: 'default'`, `redact_pii: true`, `redact_pii_policies: [...]` (below), `redact_pii_sub: 'entity_name'`, `webhook_url`, `webhook_auth_header_name: 'X-Board-Webhook-Secret'`, `webhook_auth_header_value: ASSEMBLYAI_WEBHOOK_SECRET`. Also `getTranscript(id)` and `deleteTranscript(id)`. **Do not** copy chunk upload to Netlify Blobs (AssemblyAI fetches the signed GCS URL directly), the clinical word boost, or any `apiKey` from request bodies. |
| `speakerMapping.mts` | Adapted from `Progress Path/src/lib/speakerClusterMapper.ts`: converts AssemblyAI `utterances` to segments with stable ids, and **suggests** speaker → member mapping (for example a roll call: "Aye — this is Jane" → Jane). Replace counselor/client roles with board member names from attendance. **Do not** copy `diarizationClassifier.ts` (its localStorage learning is clinical-specific). |
| `redaction.mts` | Deterministic redaction: org sensitive terms (whole-word, case rules), plus regex patterns for phone numbers, emails, street addresses (`\d+\s+\w+\s+(St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Blvd)\b`), dates of birth (`DOB|born on`), SSNs, case/docket numbers. Returns redacted text + redaction records (category + method only — **never the original text**). |
| `quorumServer.mts` | Wraps `src/shared/board/quorum.ts` with Firestore reads. |

**`redact_pii_policies`:** `medical_condition`, `medical_process`, `drug`, `injury`, `blood_type`, `date_of_birth`, `phone_number`, `email_address`, `us_social_security_number`, `banking_information`, `credit_card_number`, `drivers_license`, `location_address`. Leave out `person_name` so board members' names survive. Resident names are handled by the sensitive-terms list and secretary review instead. **Builder:** check these policy names against current AssemblyAI docs. If any name is rejected, stop and ask.

**`GOVERNANCE_VOCAB`:** `motion`, `second`, `seconded`, `quorum`, `aye`, `nay`, `abstain`, `recuse`, `recusal`, `adjourn`, `executive session`, `minutes`, `bylaws`, `treasurer`, `chair`, `secretary`, `consent agenda`, `Life Recovery Society`, `Made for More`, `Hope Dealers`, `Chillicothe`, `Ross County`, `ADAMH`, `NARR`.

### 5.4 Environment variables (Netlify → Site configuration → Environment variables)

| Variable | Scope | Notes |
|---|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_APP_ID`, `VITE_FIRESTORE_DATABASE_ID` | **Builds only** | Public web config (same values as Hope Dealers / PUSH). |
| `VITE_BOARD_DEFAULT_ORG_ID` | Builds | `lrs` |
| `FIREBASE_PROJECT_ID` | Functions | `gen-lang-client-0262683249` |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Functions, **secret** | From a service account with **Cloud Datastore User** + **Storage Object Admin** (on the bucket) + **Firebase Authentication Viewer** + **Service Account Token Creator** (for signed URLs). Create a **dedicated** account named `lrs-board-functions`. |
| `FIRESTORE_DATABASE_ID` | Functions | `ai-studio-pushforrecovery-266b51cc-47ce-45d9-8a5c-8c9f3d08c846` |
| `FIREBASE_STORAGE_BUCKET` | Functions | Owner confirms (open question) |
| `GEMINI_API_KEY` | Functions, secret | **Paid tier.** |
| `GEMINI_MODEL_MINUTES` / `GEMINI_MODEL_FAST` | Functions | e.g. `gemini-2.5-pro` / `gemini-2.5-flash`. Builder confirms current names. |
| `ASSEMBLYAI_API_KEY` | Functions, secret | Separate key/project from Progress Path recommended (open question). |
| `ASSEMBLYAI_WEBHOOK_SECRET` | Functions, secret | Random 32+ chars. |
| `RESEND_API_KEY` | Functions, secret | |
| `BOARD_EMAIL_FROM` | Functions | e.g. `Life Recovery Society Board <board@liferecoverysociety.org>` (domain verified in Resend; DNS records added in Netlify DNS) |
| `BOARD_ALLOWED_ORIGINS` | Functions | `https://liferecoverysociety.org,http://localhost:8888,http://localhost:5173` |
| `BOARD_PUBLIC_BASE_URL` | Functions | `https://liferecoverysociety.org` (used to build the webhook URL and email links) |
| `AUDIT_HASH_SALT` | Functions, secret | Random 32+ chars. |
| `BOARD_DEFAULT_ORG_ID` | Functions | `lrs` (used only by the scheduled job to iterate orgs; other functions require explicit org) |

Keep the total size of **Functions-scoped** variables under about 3.5 KB.

---

## 6. Phased build plan

> Paths are relative to the repo root `c:\Users\rfann\OneDrive\Life Recovery Society\life recovery society website` unless they're absolute.

### Phase 1 — Roster, login and roles, bylaws/policy library, sign-offs (no AI, no recording)

**1.1 Owner prerequisites (builder asks the owner to confirm each; do not proceed without them)**
- [ ] Add `liferecoverysociety.org` to Firebase Console → Authentication → Settings → **Authorized domains**.
- [ ] Create service account `lrs-board-functions` with the roles in 5.4; give the builder the client email and private key **through Netlify env vars only** (never in chat or git).
- [ ] Set the Phase 1 env vars in Netlify: all `VITE_FIREBASE_*`, `VITE_FIRESTORE_DATABASE_ID`, `VITE_BOARD_DEFAULT_ORG_ID`, `FIREBASE_*`, `FIRESTORE_DATABASE_ID`, `BOARD_ALLOWED_ORIGINS`, `BOARD_PUBLIC_BASE_URL`, `AUDIT_HASH_SALT`, `BOARD_DEFAULT_ORG_ID`, `RESEND_API_KEY`, `BOARD_EMAIL_FROM`.
- [ ] Verify the Resend sending domain (DNS records in Netlify DNS).
- [ ] Provide the current bylaws and policy texts plus the current board roster (names, emails, roles, voting status, term dates).

**1.2 Dependencies.** `npm.cmd install firebase firebase-admin diff` and `npm.cmd install -D vitest @types/diff`. Add `"test": "vitest run"` to `package.json` scripts. (`@google/genai` is added in Phase 2.)

**1.3 Shared code (`src/shared/board/`)**
- `types.ts` — all interfaces from Section 3.
- `constants.ts` — Section 3.1.
- `validate.ts` — input guards for every endpoint body.
- `hash.ts` — `sha256Hex(text)` using `globalThis.crypto.subtle` (works in browsers and Node 18+), plus `canonicalJson(obj)`.
- `quorum.ts` — pure functions: `seatedVotingCount(members)`, `quorumRequired(rule, seated)`, `presentVoting(attendance, at?)`, `isQuorumMet(...)`, with recused-member handling per `recusedCountTowardQuorum`.
- `voteTally.ts` — pure `tallyMotion(motion, votes, rules)` → `{ tally, result, explanation }` covering every `motionPassRule` and the unanimous written consent rule (Phase 3 uses it, but write it and test it now).
- `renderMinutes.ts` — `renderMinutesMarkdown(body, { public: boolean })` (needed in Phase 2; stub now).
- `src/shared/board/__tests__/quorum.test.ts`, `voteTally.test.ts`, `hash.test.ts`.

**1.4 Server libraries.** Create `netlify/lib/board/firebaseAdmin.mts`, `http.mts`, `auth.mts`, `audit.mts`, `notify.mts` (Section 5.3), plus `netlify/lib/board/__tests__/boardDbGuard.test.ts` (asserts `boardDb().collection('clients')` throws).

**1.5 Functions (Phase 1 set).** `board-session.mts`, `board-org.mts` (bootstrap, settings, sensitive-terms, legal-hold), `board-members.mts`, `board-accept-invite.mts`, `board-documents.mts` (all actions except `propose` side effects that need motions; `propose` just sets status in Phase 1), `board-suggestions.mts`, `board-signoff.mts`, `board-conflicts.mts`, `board-audit.mts`, `board-scheduled-maintenance.mts` (only the **policy review reminders** and **invite expiry** jobs in Phase 1).

**1.6 Frontend (`src/board/`), loaded lazily**
- `src/App.tsx` — add `const BoardApp = React.lazy(() => import('./board/BoardApp'));` and route `<Route path="/board/*" element={<Suspense fallback={...}><BoardApp /></Suspense>} />`. Hide the public `Navbar`/`Footer` on `/board/*` (the board has its own layout). Do **not** add a navbar link. Add a small "Board Portal" link in `src/components/layout/Footer.tsx`.
- `src/board/firebaseClient.ts` — `initializeApp` from `VITE_FIREBASE_*`; `getAuth`; `getFirestore(app, import.meta.env.VITE_FIRESTORE_DATABASE_ID)`. **This file must only be imported from within `src/board/`.**
- `src/board/api.ts` — `boardFetch(path, { method, body })` that attaches `await auth.currentUser.getIdToken()` and unwraps `{ok,data}`.
- `src/board/hooks/useBoardSession.ts` (calls `board-session`, caches), `useOrgQuery.ts` (Firestore `onSnapshot` helpers that **always** add `where('organizationId','==',orgId)`).
- `src/board/components/BoardLayout.tsx` (side nav: Dashboard, Meetings, Motions & Votes, Documents, Roster, Audit Log, Settings, Notifications; shows a **"Voting rules pending legal review"** banner while `governance.legalReviewStatus === 'pending'`), `RequireBoardRole.tsx`, `BoardLogin.tsx` (Google + email/password, same providers as Hope Dealers), `NotificationBell.tsx`.
- Pages in `src/board/pages/`: `BoardDashboard.tsx` (my open sign-offs, open suggestions, upcoming reviews), `AcceptInvitePage.tsx` (`/board/accept`), `RosterPage.tsx`, `DocumentsLibraryPage.tsx`, `DocumentDetailPage.tsx` (current text, version history list, side-by-side/inline **redline diff** between any two versions using `diff`'s `diffWords`, suggestion sidebar where a member selects text → suggest, officer accept/reject, "Create new version from accepted suggestions", sign-off button with attestation modal, sign-off status table showing who has and hasn't signed), `SettingsPage.tsx` (governance settings form + sensitive-terms manager showing a count), `AuditLogPage.tsx` (table + "Verify chain" + CSV export), `NotificationsPage.tsx`.
- `src/board/components/BoardSEO.tsx` — sets `<meta name="robots" content="noindex,nofollow">` and the title.

**1.7 Security rules.** Apply Section 4.1 changes A–D to the canonical file. Mirror to PUSH. Owner publishes. **Rules Playground cases** (all must behave as stated):
1. A user updating their own `users/{uid}` with `appRoles.lifeRecoverySociety:'admin'` → **DENY**; with `'none'` → ALLOW.
2. A non-member `get lrs_board_documents/X` → DENY. An active member → ALLOW.
3. A member writing any `lrs_board_*` doc → DENY.
4. A member listing `lrs_board_audit_log` → DENY. A secretary → ALLOW.
5. An unauthenticated read of a published `lrs_board_public_items` doc → ALLOW; of an unpublished one → DENY.
6. A recipient updating a notification with only `readAt: request.time` → ALLOW; changing `title` → DENY.
7. An inactive member → DENY on everything.

**1.8 Config.** In `netlify.toml` add:
```toml
[[headers]]
  for = "/board/*"
  [headers.values]
    X-Robots-Tag = "noindex, nofollow"
    Cache-Control = "no-store"
```
Add `Disallow: /board` to `public/robots.txt` (for every user-agent group). Do **not** add `/board` to `public/sitemap.xml`.

**1.9 Bootstrap and import.** After deploy, the owner signs in at `/board` → the builder calls `POST /api/board-org?action=bootstrap` (super admin) → invites the roster → imports each existing bylaw/policy with `importedBaseline:true` and its real adoption date.

**Phase 1 acceptance criteria**
- `npm.cmd run build` and `npm.cmd test` pass.
- Visiting `/` and inspecting the network tab shows **no** Firebase or board chunk loaded. `/board` loads a separate chunk.
- The owner can bootstrap `lrs`, invite a test member, and the test member can accept, sign in, read documents, suggest an edit, and sign off on an adopted version. A second sign-off returns 409.
- Officers can create a new version from accepted suggestions, and the redline view shows the differences.
- Every action above creates an audit entry, and "Verify chain" returns `valid: true`. Manually editing an audit entry in the console makes verify report `brokenAtSequence`.
- A non-member account sees "You are not a member of this board" and cannot read anything (confirmed in the browser console via a direct Firestore query).
- Policy review reminders: setting a doc's `nextReviewDue` to today and invoking the scheduled function locally creates notifications.

**How to test Phase 1:** `npm.cmd test`; `npm.cmd run build`; local functions with `npx.cmd netlify-cli dev` (port 8888) using two browser profiles (owner + test member); Rules Playground cases in 1.7.

---

### Phase 2 — Meetings, agendas, recording, transcription, redaction review, AI minutes, review and correction

**2.1 Config.** In `netlify.toml` change the global `Permissions-Policy` to `"camera=(), microphone=(self), geolocation=(self)"`. Owner adds `GEMINI_API_KEY`, `GEMINI_MODEL_MINUTES`, `GEMINI_MODEL_FAST`, `ASSEMBLYAI_API_KEY`, `ASSEMBLYAI_WEBHOOK_SECRET`, `FIREBASE_STORAGE_BUCKET`. Owner merges the Storage rule (4.3) and sets bucket CORS.

**2.2 Dependencies.** `npm.cmd install @google/genai`.

**2.3 Server libraries.** `netlify/lib/board/gemini.mts`, `assemblyai.mts`, `speakerMapping.mts`, `redaction.mts`, `prompts.mts` (Section 7 text + schemas, exported with `PROMPT_VERSION = 'board-minutes-v1'` etc.), `quorumServer.mts`. Tests: `netlify/lib/board/__tests__/redaction.test.ts` (phone/email/address/DOB/sensitive-term cases; asserts redaction records never contain the original text), `speakerMapping.test.ts`.

**2.4 Functions.** `board-meetings.mts`, `board-agenda.mts`, `board-recording.mts`, `board-transcribe-start.mts`, `board-transcribe-webhook.mts`, `board-transcript.mts`, `board-minutes-draft-background.mts`, `board-minutes.mts` (including `record-interim-approval`), and enable `board-policy-suggest.mts`. Extend `board-scheduled-maintenance.mts` with: **audio deletion** (`audioDeleteAfter <= now && !org.legalHold && !meeting.legalHold` → delete the GCS objects, set `audioDeletedAt`, recording status `audio_deleted`, audit `audio.delete`) and **minutes review reminders** (2 days before `reviewDeadline`).

`board-minutes-draft-background.mts` steps (in this order):
1. Verify the ID token and officer role. Load the meeting, agenda, attendance, quorumSnapshot, closedSessionGaps, any in-app motions/votes for the meeting, and **only** `kind:'redacted'` transcript parts. **Abort** unless `transcript.status === 'redaction_approved'`.
2. Run deterministic redaction **again** (defense in depth).
3. Gemini call A (7.2) → `MinutesDraft`.
4. Gemini call B (7.3) → `MotionExtraction` (saved as `motionSuggestions`).
5. Code checks → flags: quorum not met at call to order; a member departed before a recorded vote; low-confidence segments (`confidence < 0.6`) referenced by the draft; speakers not mapped; in-app motion/vote counts differ from the AI-extracted ones; agenda items with no `sections` entry; action items with no owner.
6. Gemini call C (7.4) with draft + code flags → AI flags. Merge and de-duplicate by `type + sourceSegmentIds`.
7. Render `bodyMarkdown` and `publicBodyMarkdown`; save minutes v(n) `ai_draft` with `ai` metadata; meeting → `minutes_draft`; audit; notify officers.
8. On any failure, write `ai.error` on a minutes stub with status `ai_draft`, and send an officer notification that says "AI draft failed — you can write minutes manually." **Manual minutes must always be possible** (the secretary can create minutes from an empty template if AI is disabled).

**2.5 Recorder (`src/board/recorder/`)**
- `MeetingRecorder.ts` — class wrapping `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })` and `MediaRecorder` (`audio/webm;codecs=opus`; fall back to `audio/mp4` on Safari) with `timeslice = 10000`. Each chunk is saved to IndexedDB (`idb` store `lrs-board-recorder`, key `${meetingId}:${runIndex}:${seq}`). `stopRun()` concatenates the chunks into one Blob, gets the signed URL, PUTs it with progress, calls `finish-run`, then clears IndexedDB **only after** a successful `finish-run`.
- `useRecorder.ts` — React hook exposing state (`idle | recording | closed_session | uploading | error`), elapsed time, input level meter, and `recoverUnsentRuns()` (on page load, finds leftover IndexedDB chunks and offers "Upload recovered recording").
- Wake lock (`navigator.wakeLock.request('screen')`) while recording, and a `beforeunload` warning.

**2.6 Frontend pages**
- `MeetingsListPage.tsx`, `MeetingDetailPage.tsx` (agenda editor with drag order, item types, closed-session flag; send notice).
- `LiveMeetingConsolePage.tsx` (`/board/meetings/:id/live`): attendance check-in grid with arrival/departure buttons, **live quorum badge** (green/red, from `quorum.ts`), recording-consent checkbox required before Start Recording, big **Closed Session** toggle (red; when on, shows "NOT RECORDING — Executive Session"), agenda stepper, and an Adjourn button. In Phase 2 motions are captured as notes only; Phase 3 adds the motion panel.
- `UploadRecordingPage.tsx`: upload an existing file (mp3/m4a/mp4/webm/wav ≤ 500 MB) as a run with `source:'uploaded_file'`, for meetings recorded outside the app (e.g. Zoom).
- `TranscriptReviewPage.tsx`: speaker mapping panel (suggested mappings preselected), transcript with low-confidence highlighting, select text → **Redact** (category picker), inline text correction, redaction counts, and a required checklist before **Approve redacted transcript**: "I reviewed for resident names, health details, incident details, addresses, and phone numbers."
- `MinutesEditorPage.tsx`: structured editor over `MinutesDraft` (attendance, quorum statement, sections, motions, action items, executive session statements, adjournment). Flags panel (blockers first; clicking a flag scrolls to the transcript segment; Resolve requires a note). Motion suggestions panel (Phase 3 adds "Confirm as motion"). Comment threads. Distribute button (disabled while blockers remain). Version history with diff. Print/PDF view (`window.print()` with a print stylesheet).
- Member view: `MinutesReviewPage.tsx` (read + comment).

**2.7 Approval at the next meeting (interim).** When creating a meeting, if minutes are `distributed` or `pending_approval`, auto-add an `approval_of_minutes` agenda item. In the Live Console that item shows a **Record approval** form (`record-interim-approval`), which sets minutes `approved`, stores `sha256`, sets `audioDeleteAfter`, and marks the previous meeting `minutes_approved`. **Phase 3 replaces this with a real `approve_minutes` motion and removes the interim endpoint.**

**Phase 2 acceptance criteria**
- Recording a 3-minute test meeting with a closed-session toggle in the middle produces 2 runs and 1 gap. Neither audio file contains the closed-session period.
- Killing the tab mid-recording and reopening offers recovery, and the recovered upload succeeds.
- Transcription completes through the webhook. The stored parts contain `[REDACTED-...]` where a test phone number and a test sensitive term were spoken. **No unredacted copy exists** in Firestore (search the parts) and the AssemblyAI transcript was deleted (`GET` returns 404).
- `board-minutes-draft-background` refuses (403/409) before redaction approval and succeeds after.
- The AI draft contains attendance, the quorum statement, at least the spoken test motion, and action items. Each section has `sourceSegmentIds`. A deliberately missing second in the test script produces a `missing_second` flag.
- Distribute is blocked while a blocker exists. After resolving it, members get an in-app notification **and** an email containing only a link.
- Interim approval sets the sha256. Editing approved minutes returns 409.
- Setting `audioDeleteAfter` to the past and running the scheduled function deletes the audio. With `legalHold` on, it does not.
- AI disabled (`org.ai.enabled=false`) → the secretary can still write and distribute minutes manually.

**How to test Phase 2:** use a scripted test meeting (two people reading a script that includes: call to order, roll call, a motion with a second, a motion **without** a second, a vote, a closed-session segment, a fake phone number, a fake resident name added to sensitive terms, and adjournment). AssemblyAI webhooks don't reach localhost, so test the webhook on a Netlify **deploy preview** (push a branch), or simulate it locally by POSTing a saved AssemblyAI payload to `/api/board-transcribe-webhook` with the secret header. Run `npm.cmd test` and `npm.cmd run build`.

---

### Phase 3 — Motions, voting, quorum, recusals, audit trail

**3.1 Functions.** `board-motions.mts`, `board-vote.mts`. Extend `board-scheduled-maintenance.mts`: close `open` written-consent motions whose `closesAt <= now`, and send `vote_closing_soon` reminders 24 h before.

**3.2 In-meeting flow (Live Console motion panel)**
- New motion (text, type, mover from the present members list) → `pending_second` (if `requiresSecond`) → pick seconder → **Open vote**.
- The server rejects opening if quorum isn't met **right now** (attendance recomputed with departures) and returns a `no_quorum` explanation.
- Vote method:
  - `voice`: the secretary enters the result as counts. The server still needs per-member entries for named votes; for voice votes with no named roll, the secretary records "unanimous aye" (creates aye votes for all eligible voters except recusals), or switches to roll call if anyone objects.
  - `roll_call`: a grid of present voting members × Aye/Nay/Abstain/Recuse; the secretary records them.
  - `electronic_in_meeting`: members vote on their own devices at `/board/vote/:motionId`. The console shows who has voted, and the tally only if `showRunningTally`.
- **Recuse** requires a reason and creates a `lrs_board_conflict_disclosures` doc (`scope:'motion'`) in the same transaction.
- **Close** → `voteTally.ts` result + explanation stored. All vote docs get `motionClosed:true`. Audited.

**3.3 Between-meeting flow (`/board/motions/new-consent`)**
- If `allowBetweenMeetingVoting` is false → the UI is hidden and the server returns 403.
- If `betweenMeetingRequiresUnanimousWrittenConsent` is true → `motionType:'unanimous_written_consent'`, `voteMethod:'written_consent'`, `eligibleVoterUids` = **all seated voting members**, and `closesAt` = now + `writtenConsentWindowDays`.
- Each member signs with an attestation: "I, {name}, consent in writing to the following action without a meeting: {text}" (stored as `writtenConsentAttestation`).
- **Pass only if every eligible voter casts `aye`.** Any nay, abstain, recuse, or non-response at close means it **fails**, with the explanation "Unanimous written consent not obtained." (Legal review item L3.)
- Result notification goes to all members. The motion and its result are automatically included in the **next meeting's minutes** under "Actions taken by written consent since the last meeting". `renderMinutes.ts` pulls closed written-consent motions between the previous and current meeting dates.

**3.4 AI suggestion → motion.** On `MinutesEditorPage`, each `motionSuggestions[]` item gets a **Confirm as motion record** action that opens a pre-filled motion form (text, mover, seconder, votes). The secretary must review every field. Saving creates a `closed` motion with `origin:'ai_suggestion_confirmed'` and `recorded_by_secretary` votes. **The AI never creates motions or votes on its own.**

**3.5 Replace interim approval.** The `approval_of_minutes` agenda item now creates an `approve_minutes` motion linked via `linkedMinutesId`. Remove the `record-interim-approval` action (keep already-approved interim records as they are).

**3.6 Motion close side effects (inside `close`, same transaction where possible)**
- `approve_minutes` passed → minutes `approved` + sha256 + `approvedByMotionId`; recording `audioDeleteAfter`; previous meeting `minutes_approved`.
- `adopt_policy` / `adopt_bylaw_amendment` passed → version `adopted` (`adoptedByMotionId`, `adoptedAt`); previous adopted version `superseded`; document `currentVersionId` updated, `status:'adopted'`, `nextReviewDue = today + reviewCadenceMonths`; then automatically `request-signoff`.
- `publish_item` passed → enables the Publish button for `linkedPublicSourceId` (Phase 4).
- Failed → linked items return to their prior status (`in_review`).

**3.7 Frontend.** `MotionsPage.tsx` (open/closed lists, filters), `MotionDetailPage.tsx` (text, mover/seconder, rules snapshot, quorum at open, per-member votes after close, result explanation, audit entries for this motion), `VoteBallotPage.tsx` (`/board/vote/:motionId`: big Aye/Nay/Abstain/Recuse buttons, recusal reason field, confirmation step, change vote until close), `WrittenConsentPage.tsx`. Add a **My pending votes** card to `BoardDashboard.tsx`.

**3.8 Audit trail.** `AuditLogPage.tsx` gets filters (action, member, date), per-record history links, chain verification, and CSV export (`board-audit?action=export`).

**Phase 3 acceptance criteria**
- With 5 seated voting members and 2 present, opening a motion is rejected as no quorum. With 3 present it opens.
- A member who departs mid-meeting is removed from eligible voters on motions opened after their `departedAt`.
- Tally tests pass for every `motionPassRule`. For example, under `majority_of_present_voting` with 5 present: 3 aye / 1 nay / 1 abstain → passed; 2 aye / 1 nay / 2 abstain → failed (needed 3).
- A recusal requires a reason and creates a disclosure. Whether a recused member counts toward quorum follows `recusedCountTowardQuorum`.
- A member cannot vote twice. They can change their vote while the motion is open (`changeCount` increments and the change is audited). Votes after close are rejected.
- Before close, a member's browser can read only their own vote doc; after close, all of them (rules test).
- Unanimous written consent with 1 non-response at the deadline → the daily job closes it as **failed**.
- Approving minutes through a motion locks them. Adopting a policy through a motion supersedes the old version and sends sign-off requests.
- The audit chain verifies across hundreds of entries (seed test), and concurrent votes produce no sequence gaps (fire 10 parallel `cast` calls in a test script).

**How to test Phase 3:** `npm.cmd test` (voteTally, quorum); Rules Playground (votes cases); a manual mock meeting with 3 test accounts in separate browser profiles; a scheduled function run with a forced `closesAt` in the past.

---

### Phase 4 — Public transparency page

**4.1 Functions.** `board-publish.mts`, `board-public.mts`, `board-public-summary.mts`.

**4.2 Publish flow (officer UI)**
- On approved minutes: **Generate public summary** (7.6) → the secretary edits `publicSummary` → chair/admin clicks **Publish**. The server builds `bodyMarkdown` from `publicBodyMarkdown` (executive sessions and closed-session agenda items are already stripped by `renderMinutes(..., {public:true})`), runs `redaction.mts` once more, creates `lrs_board_public_items`, and sets `minutes.isPublished`.
- On an adopted policy version: **Publish policy** → public item with `itemType:'policy'`.
- If the org setting (added in Phase 4 as `governance.publishRequiresMotion`, default `false`) is true, publishing requires a passed `publish_item` motion.
- **Unpublish** is always available to chair/admin and is audited.

**4.3 Public page**
- `src/pages/TransparencyPage.tsx` (main bundle, **no Firebase import**) at route `/transparency`. It fetches `/api/board-public?organizationId=lrs` and shows sections: **Board Meeting Summaries & Approved Minutes** (newest first, expandable), **Governing Documents & Policies**, and a short "How we govern" note (501(c)(3) status, NARR Level II, conflict-of-interest policy exists). Include `SEOHead` with title "Transparency & Board Governance | Life Recovery Society".
- Render markdown safely. Use a tiny internal renderer that only supports headings, paragraphs, lists, and bold/italic, **or** add `marked` + `dompurify`. Never inject raw HTML from the API without sanitizing.
- Add `/transparency` to `src/App.tsx` routes, `public/sitemap.xml`, the Footer links, and `public/llms.txt` / `public/llms-full.txt` (one line describing it).

**Phase 4 acceptance criteria**
- An unauthenticated visitor sees only published items. An unpublished item disappears within 5 minutes (cache).
- Published minutes never contain executive-session text or `[REDACTED` markers. If any marker would appear, the server rejects the publish and asks the secretary to rewrite that passage.
- The `/` and `/transparency` bundles contain no `firebase` code (check `dist/assets/*.js` for "firebase" strings outside the board chunk).
- The page passes Lighthouse SEO ≥ 90.

**How to test Phase 4:** publish/unpublish with the owner account; incognito check; `npm.cmd run build` and inspect `dist`; Google Rich Results / Lighthouse.

---

## 7. AI prompt specifications

General rules for every Gemini call (in `netlify/lib/board/prompts.mts`):
- `temperature: 0.2`, `responseMimeType: 'application/json'`, and `responseSchema` = the schema below (converted to the Gemini `Type` schema format).
- The system prompt always ends with the **Global guardrails** block:

```
GLOBAL GUARDRAILS
- You are assisting a nonprofit board's recording secretary. A human will review everything you produce. You never finalize records.
- Use ONLY the information provided. Never invent names, numbers, times, motions, votes, or decisions. If something is unknown, use null and add a flag.
- The transcript has already been redacted. Tokens like [REDACTED-MEDICAL_CONDITION] or [RESIDENT] must stay redacted. Never guess what they hide.
- Never include content from executive (closed) sessions. You will only see markers for them.
- Do not include health, treatment, substance use, or incident details about any individual, even if they slipped through redaction. Instead flag them as possible_sensitive_info.
- Write in neutral, formal, third-person, past tense. Minutes record what was DONE (actions, motions, results), not a play-by-play of what was said.
- Cite sourceSegmentIds for every factual statement you extract.
- Output valid JSON matching the schema exactly. No markdown, no commentary.
```

### 7.1 Inputs shared by 7.2–7.4 (built by the background function)

```json
{
  "organization": { "name": "Life Recovery Society", "state": "OH" },
  "meeting": { "id": "...", "title": "...", "meetingType": "regular", "scheduledStart": "ISO", "calledToOrderAt": "ISO", "adjournedAt": "ISO", "location": "...", "isVirtual": false },
  "presiding": { "uid": "...", "name": "..." },
  "attendance": [{ "uid": "...", "name": "...", "isVotingMember": true, "status": "present", "arrivedAt": "ISO", "departedAt": null }],
  "guests": [{ "name": "...", "affiliation": "..." }],
  "quorum": { "seatedVotingCount": 7, "required": 4, "presentVotingAtCallToOrder": 5, "met": true },
  "agenda": [{ "id": "...", "order": 1, "title": "...", "itemType": "new_business", "isClosedSession": false }],
  "closedSessionGaps": [{ "agendaItemId": "...", "startedAt": "ISO", "endedAt": "ISO" }],
  "inAppMotions": [{ "id": "...", "text": "...", "movedByName": "...", "secondedByName": "...", "result": "passed", "tally": { "aye": 4, "nay": 0, "abstain": 1, "recuse": 0 } }],
  "writtenConsentActionsSinceLastMeeting": [{ "motionNumber": "...", "text": "...", "result": "passed", "closedAt": "ISO" }],
  "transcript": [{ "id": "r0-s12", "speakerName": "Jane Doe", "startMs": 61000, "text": "...", "lowConfidence": false }]
}
```

### 7.2 Prompt A — Draft minutes (`PROMPT_VERSION = 'board-minutes-v1'`, model `GEMINI_MODEL_MINUTES`)

**System:**
```
You draft formal minutes of a nonprofit board of directors meeting from a redacted transcript and the meeting's official records (attendance, quorum, agenda, motions recorded in the app).
Rules:
1. The official records (attendance, quorum, inAppMotions) are authoritative. When the transcript conflicts with them, keep the official record and add a flag of type vote_count_mismatch_with_app or attendance_mismatch.
2. Produce one "sections" entry per agenda item, in agenda order. For closed-session items, do NOT summarize; put them in "executiveSessions" with the standard statement: "The Board met in executive session. No minutes of the executive session were recorded."
3. For each motion: exact motion text as stated (clean up filler words only), mover, seconder, vote method, counts or named votes, and result as declared by the chair. If any part is missing or unclear, set it to null and flag it.
4. Action items: concrete tasks someone agreed to do, with an owner and due date if stated.
5. Keep "discussionSummary" to 1–4 sentences per section, focused on key points and reasons for decisions. No quotes except motion text.
6. Include "writtenConsentActions" exactly as provided.
[GLOBAL GUARDRAILS]
```
**User:** `Meeting data (JSON):\n{...7.1 input...}`

**Output schema (`MinutesDraft`):**
```json
{
  "type": "object",
  "required": ["header", "callToOrder", "attendance", "quorum", "sections", "motions", "actionItems", "executiveSessions", "writtenConsentActions", "adjournment", "flags"],
  "properties": {
    "header": { "type": "object", "required": ["organizationName", "meetingTitle", "meetingType", "date", "location"],
      "properties": { "organizationName": {"type":"string"}, "meetingTitle": {"type":"string"}, "meetingType": {"type":"string"}, "date": {"type":"string"}, "location": {"type":"string","nullable":true} } },
    "callToOrder": { "type": "object", "required": ["time", "presidingName"], "properties": { "time": {"type":"string","nullable":true}, "presidingName": {"type":"string","nullable":true}, "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } },
    "attendance": { "type": "object", "required": ["present", "absent", "excused", "guests"],
      "properties": { "present": {"type":"array","items":{"type":"string"}}, "absent": {"type":"array","items":{"type":"string"}}, "excused": {"type":"array","items":{"type":"string"}}, "guests": {"type":"array","items":{"type":"string"}}, "lateArrivalsAndDepartures": {"type":"array","items":{"type":"string"}} } },
    "quorum": { "type": "object", "required": ["required", "present", "met", "statement"],
      "properties": { "required": {"type":"integer"}, "present": {"type":"integer"}, "met": {"type":"boolean"}, "statement": {"type":"string"} } },
    "approvalOfPriorMinutes": { "type": "object", "nullable": true, "properties": { "priorMeetingDate": {"type":"string","nullable":true}, "result": {"type":"string","nullable":true}, "corrections": {"type":"string","nullable":true}, "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } },
    "sections": { "type": "array", "items": { "type": "object", "required": ["agendaItemId", "heading", "discussionSummary", "sourceSegmentIds"],
      "properties": { "agendaItemId": {"type":"string"}, "heading": {"type":"string"}, "discussionSummary": {"type":"string"}, "reports": {"type":"array","items":{"type":"string"}}, "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } } },
    "motions": { "type": "array", "items": { "type": "object", "required": ["text", "movedBy", "secondedBy", "voteMethod", "result", "sourceSegmentIds"],
      "properties": { "agendaItemId": {"type":"string","nullable":true}, "inAppMotionId": {"type":"string","nullable":true}, "text": {"type":"string"}, "movedBy": {"type":"string","nullable":true}, "secondedBy": {"type":"string","nullable":true},
        "voteMethod": {"type":"string","enum":["voice","roll_call","electronic_in_meeting","unknown"]},
        "votes": { "type":"object", "properties": { "aye": {"type":"array","items":{"type":"string"}}, "nay": {"type":"array","items":{"type":"string"}}, "abstain": {"type":"array","items":{"type":"string"}}, "recused": {"type":"array","items":{"type":"string"}} } },
        "counts": { "type":"object", "nullable": true, "properties": { "aye": {"type":"integer"}, "nay": {"type":"integer"}, "abstain": {"type":"integer"}, "recused": {"type":"integer"} } },
        "result": {"type":"string","enum":["passed","failed","withdrawn","tabled","unclear"]},
        "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } } },
    "actionItems": { "type": "array", "items": { "type": "object", "required": ["description", "ownerName", "dueDate", "sourceSegmentIds"],
      "properties": { "description": {"type":"string"}, "ownerName": {"type":"string","nullable":true}, "dueDate": {"type":"string","nullable":true}, "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } } },
    "executiveSessions": { "type": "array", "items": { "type": "object", "required": ["agendaItemId", "statement"],
      "properties": { "agendaItemId": {"type":"string","nullable":true}, "enteredAt": {"type":"string","nullable":true}, "exitedAt": {"type":"string","nullable":true}, "statement": {"type":"string"} } } },
    "writtenConsentActions": { "type": "array", "items": { "type": "object", "properties": { "motionNumber": {"type":"string"}, "text": {"type":"string"}, "result": {"type":"string"}, "closedAt": {"type":"string"} } } },
    "nextMeeting": { "type": "string", "nullable": true },
    "adjournment": { "type": "object", "required": ["time"], "properties": { "time": {"type":"string","nullable":true}, "movedBy": {"type":"string","nullable":true}, "secondedBy": {"type":"string","nullable":true}, "sourceSegmentIds": {"type":"array","items":{"type":"string"}} } },
    "flags": { "$ref": "#/definitions/flags" }
  }
}
```
`flags` uses the same item shape as 7.4. When converting to Gemini's schema format, inline it instead of using `$ref`.

### 7.3 Prompt B — Extract motions and votes (`'board-motions-v1'`, `GEMINI_MODEL_FAST`)

**System:**
```
You extract every motion made in a nonprofit board meeting transcript, so a secretary can confirm each one into the official voting record.
For each motion capture: the motion text, who moved it, who seconded it (or null if no second was heard), how the vote was taken, who voted which way if named, any recusals and the stated reason, the result the chair declared, your confidence (0–1), and any ambiguities in plain language.
Include motions that died for lack of a second, were withdrawn, or were tabled.
Do not merge separate motions. Amendments are separate entries with "amendsTempId".
[GLOBAL GUARDRAILS]
```
**Output schema (`MotionExtraction`):**
```json
{
  "type": "object", "required": ["motions"],
  "properties": { "motions": { "type": "array", "items": { "type": "object",
    "required": ["tempId", "text", "movedBy", "secondedBy", "voteMethod", "declaredResult", "confidence", "sourceSegmentIds", "ambiguities"],
    "properties": {
      "tempId": {"type":"string"}, "amendsTempId": {"type":"string","nullable":true},
      "agendaItemId": {"type":"string","nullable":true},
      "text": {"type":"string"}, "movedBy": {"type":"string","nullable":true}, "secondedBy": {"type":"string","nullable":true},
      "voteMethod": {"type":"string","enum":["voice","roll_call","electronic_in_meeting","unknown"]},
      "votes": { "type":"object", "properties": { "aye": {"type":"array","items":{"type":"string"}}, "nay": {"type":"array","items":{"type":"string"}}, "abstain": {"type":"array","items":{"type":"string"}},
        "recused": {"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"reason":{"type":"string","nullable":true}}}} } },
      "declaredResult": {"type":"string","enum":["passed","failed","died_no_second","withdrawn","tabled","unclear"]},
      "confidence": {"type":"number"},
      "sourceSegmentIds": {"type":"array","items":{"type":"string"}},
      "ambiguities": {"type":"array","items":{"type":"string"}}
    } } } }
}
```

### 7.4 Prompt C — Flag problems for manual correction (`'board-qa-v1'`, `GEMINI_MODEL_FAST`)

**System:**
```
You are a meticulous parliamentary and compliance reviewer. You receive draft board minutes, the redacted transcript, official meeting records, and flags already found by automated checks.
Find anything a recording secretary must fix before distributing minutes. Do not repeat flags already listed in "existingFlags".
Flag types (use exactly): missing_mover, missing_second, unclear_vote_count, vote_count_mismatch_with_app, attendance_mismatch, quorum_not_confirmed, quorum_lost, member_departed_before_vote, low_confidence_segment, unidentified_speaker, possible_sensitive_info, closed_session_content_leak, action_item_missing_owner, motion_text_unclear, agenda_item_not_addressed, procedural_irregularity, conflict_not_recused.
Severity: "blocker" = minutes would be inaccurate or expose private information (always blocker for possible_sensitive_info, closed_session_content_leak, vote_count_mismatch_with_app, quorum_lost); "warning" = should be checked; "info" = optional improvement.
For each flag give a specific, plain-language message and a suggestedFix. Reference the minutes path (e.g. "motions[2].secondedBy") and sourceSegmentIds.
[GLOBAL GUARDRAILS]
```
**User:** `{ "draft": MinutesDraft, "existingFlags": [...], ...7.1 input }`

**Output schema:**
```json
{
  "type": "object", "required": ["flags"],
  "properties": { "flags": { "type": "array", "items": { "type": "object",
    "required": ["type", "severity", "message", "sourceSegmentIds", "minutesPath", "suggestedFix"],
    "properties": {
      "type": {"type":"string","enum":["missing_mover","missing_second","unclear_vote_count","vote_count_mismatch_with_app","attendance_mismatch","quorum_not_confirmed","quorum_lost","member_departed_before_vote","low_confidence_segment","unidentified_speaker","possible_sensitive_info","closed_session_content_leak","action_item_missing_owner","motion_text_unclear","agenda_item_not_addressed","procedural_irregularity","conflict_not_recused"]},
      "severity": {"type":"string","enum":["blocker","warning","info"]},
      "message": {"type":"string"},
      "sourceSegmentIds": {"type":"array","items":{"type":"string"}},
      "minutesPath": {"type":"string","nullable":true},
      "suggestedFix": {"type":"string","nullable":true}
    } } } }
}
```
The server **forces** severity to `blocker` for the four types named above, whatever the model returns.

### 7.5 Prompt D — Suggest policy edits (`'board-policy-suggest-v1'`, `GEMINI_MODEL_MINUTES`)

**System:**
```
You help a small Ohio 501(c)(3) nonprofit that operates NARR Level II / Ohio Recovery Housing certified recovery residences keep its bylaws and policies clear, consistent, and current.
Suggest specific edits to the document provided. Each suggestion must quote "anchorText" EXACTLY as it appears in the document (copy it character for character; keep it short — one sentence or phrase — and unique in the document) and give the replacement "suggestedText" ("" to delete).
Categories: legal_compliance, clarity, consistency, outdated_reference, narr_standard, best_practice.
Set requiresLegalReview = true for anything touching voting, quorum, director duties, indemnification, conflicts of interest, dissolution, tax-exempt status, employment, or resident rights.
You are not a lawyer. Do not state legal conclusions as fact; phrase legal points as "consider confirming with counsel that…".
Return at most 15 suggestions, most important first.
[GLOBAL GUARDRAILS]
```
**User:** `{ "docType": "...", "title": "...", "versionNumber": 3, "focus": "optional user focus", "body": "...markdown..." }`

**Output schema:**
```json
{
  "type": "object", "required": ["suggestions", "overallNotes"],
  "properties": {
    "suggestions": { "type": "array", "items": { "type": "object",
      "required": ["anchorText", "suggestedText", "rationale", "category", "confidence", "requiresLegalReview"],
      "properties": { "anchorText": {"type":"string"}, "suggestedText": {"type":"string"}, "rationale": {"type":"string"},
        "category": {"type":"string","enum":["legal_compliance","clarity","consistency","outdated_reference","narr_standard","best_practice"]},
        "confidence": {"type":"number"}, "requiresLegalReview": {"type":"boolean"} } } },
    "overallNotes": { "type": "string" }
  }
}
```
**Server validation:** drop any suggestion whose `anchorText` doesn't occur **exactly once** in `body`. Compute `startOffset`/`endOffset` with `indexOf`. Save the rest as `lrs_board_document_suggestions` with `aiGenerated:true`, `authorName:'AI assistant'`, and `authorUid:'system:ai'`. Show the banner "AI suggestions are not legal advice."

### 7.6 Prompt E — Public summary (`'board-public-summary-v1'`, `GEMINI_MODEL_FAST`)

**System:**
```
Write a short, plain-language public summary (120–250 words) of APPROVED board minutes for donors and grant reviewers of a faith-based recovery nonprofit.
Include: date, that a quorum was present, key decisions (motions passed), and major updates. Exclude: names of anyone other than board officers acting in their official role, any individual's personal, health, or legal matters, executive sessions, internal disagreements, and redacted content.
Warm, factual, no hype.
[GLOBAL GUARDRAILS]
```
**Input:** `{ "publicMinutesMarkdown": "...", "meetingDate": "..." }` — **only** the public-rendered minutes.
**Output schema:** `{ "type":"object", "required":["summary"], "properties": { "summary": {"type":"string"}, "flags": {"type":"array","items":{"type":"string"}} } }`

---

## 8. Risks, open legal questions, and costs

### 8.1 Risks and mitigations

| Risk | Mitigation |
|---|---|
| AI writes something wrong into official minutes | AI output is always a draft. Every statement cites segments, blockers stop distribution, the board approves by vote, and approved minutes are immutable. |
| Private resident or incident details leak into AI, minutes, or the public page | Closed-session switch, AssemblyAI PII redaction, the sensitive-terms list, mandatory secretary redaction approval, redaction re-run before AI and before publish, the QA flag `possible_sensitive_info` (blocker), and a public renderer that strips executive sessions and rejects `[REDACTED` markers. |
| Someone escalates their own role | Rules fix (4.1 A). Roles live in server-written membership docs. All writes go through the server. |
| Audit trail tampering | Admin-only writes, a hash chain with gapless sequence in transactions, a verify endpoint, and CSV export for offline copies. (Firestore admins could still rewrite the whole chain. For stronger proof, a later step could email the monthly `lastEntryHash` to the board or store it in a separate system.) |
| Recording lost (crash, bad Wi-Fi) | IndexedDB chunk buffering, recovery on reload, upload of existing files, and wake lock. |
| Netlify function time limits | Long AI work runs in a **background function** (15 min). Transcription is asynchronous through the AssemblyAI webhook. Uploads go directly from the browser to GCS. |
| Function env var 4 KB limit | Split service-account vars and scope `VITE_*` to builds (1.3 #8). |
| Firestore 1 MB doc limit for long transcripts | Transcript parts of ≤ 400 segments. |
| Multi-tenant data bleed (future licensing) | `organizationId` on every doc, rules check membership per org, the server always derives org from the request and checks membership, and the `boardDb()` guard. Add a test with two orgs before licensing. |
| Vendor data retention | AssemblyAI transcript deleted after fetch, paid-tier Gemini, no content in emails. Review each vendor's DPA before licensing to others. |
| Legal hold vs auto-deletion | `legalHold` flags (org + meeting) pause audio deletion. |
| Speaker misidentification | Secretary speaker-map step. The `unidentified_speaker` flag. Roll-call votes recorded in-app (authoritative) instead of inferred. |

### 8.2 Open legal questions — FOR COUNSEL (do not decide in code; defaults are configurable)

Have Ohio nonprofit counsel confirm each item against the Ohio Revised Code (Chapter **1702**, Nonprofit Corporation Law; and Chapter **1306**, Uniform Electronic Transactions Act) **and** Life Recovery Society's articles, code of regulations, and bylaws. Section numbers below are pointers for counsel to verify, not conclusions.

| # | Question | Software default until answered |
|---|---|---|
| L1 | Quorum: what do our bylaws/regulations require (majority of directors in office? fixed number)? | `majority_of_seated` |
| L2 | Vote needed to pass: majority of directors **present** at a meeting with quorum, or majority of votes cast? Any supermajority items (bylaw amendments, asset sales, dissolution)? | `majority_of_present_voting` |
| L3 | Action without a meeting: does Ohio law and our regulations require **unanimous** written consent by all directors? Is a click-to-sign electronic consent in this app a valid "writing"/"signature" under ORC 1306 and our bylaws? Must consents be filed with the minutes? | Unanimous written consent required; attestations stored and listed in the next minutes |
| L4 | Remote attendance and electronic voting during meetings: do our bylaws allow directors to attend and vote by video/phone, and under what conditions (everyone can hear each other at the same time)? | Allowed (configurable) |
| L5 | Do recused (conflicted) directors count toward quorum? Must conflicts be recorded in the minutes in a specific way (IRS Form 990 conflict-of-interest policy expectations)? | Recused do **not** count; disclosure stored and shown in minutes |
| L6 | Recording consent: Ohio is generally a one-party-consent state, but do we need any notice or consent policy for directors, staff, and guests? Should recordings be considered corporate records subject to director inspection or subpoena? | Consent confirmation required before recording; 30-day retention after approval; legal hold option |
| L7 | Records retention: how long must approved minutes, written consents, and sign-offs be kept? (Software keeps them permanently.) | Permanent |
| L8 | Does the Ohio Open Meetings Act (ORC 121.22) or any grant/contract (e.g. ADAMH Board funding) impose public-meeting or minutes-publication duties on Life Recovery Society? | Not assumed; publish only what the board chooses |
| L9 | Privacy: when the board discusses residents, are any rules triggered (resident agreements, NARR/ORH confidentiality standards, 42 CFR Part 2 if any service is a federally assisted SUD program)? | Zero-PHI design, redaction, closed session |
| L10 | Licensing the suite to other nonprofits later: terms of service, data processing agreement, and vendor DPAs (Google, AssemblyAI, Resend). | Out of scope for v1 |

### 8.3 Cost estimate (verify current vendor pricing before launch)

Assumptions: 1 regular meeting per month, about 2 hours, 7 members, plus a few between-meeting votes and policy reviews.

| Item | Estimate |
|---|---|
| AssemblyAI transcription (Universal async + speaker labels + PII redaction add-on) | roughly **\$0.30–\$0.80 per audio hour** → about **\$1–\$2 per meeting** |
| Gemini (minutes draft on a Pro-class model, about 30k input / 5k output tokens; motions + QA on a Flash-class model; occasional policy suggestions and public summaries) | roughly **\$0.10–\$0.50 per meeting**; policy suggestion runs about \$0.05 each |
| Firebase Storage (≈ 60 MB/meeting, deleted after ~30–40 days) | pennies per month |
| Firestore reads/writes | well within free/low tiers at this scale |
| Resend email | free tier (3,000 emails/month) is enough |
| Netlify functions (incl. background and scheduled) | within the current Pro plan for this volume |
| **Total** | about **\$2–\$5 per month** at current usage |

---

## 9. Required ecosystem ledger updates (apply AFTER each phase ships)

Edit `C:\Users\rfann\OneDrive\Ecosystem-Shared\ECOSYSTEM_SYNC_LEDGER.md` and keep every other project's content as it is.

> **Heads-up:** the ledger currently has **two headings numbered "## 4."** ("Cross-Project Handoff Queue" and "Chronological Cross-Project Changelog"). When applying these updates, renumber the changelog heading to **"## 5. Chronological Cross-Project Changelog"** and refer to sections by title.

**Section 1 (Registry) — Phase 1:** in Project 4's row, change the Data Layer cell to: `**Layer 4 (Public / Nonprofit — ZERO PHI)** — Production: https://liferecoverysociety.org; Board Governance Suite uses Firestore lrs_board_* (shared project) + Firebase Storage lrs_board_audio/ (signed URLs only)`. Also update the canonical rules bullet to mention that the rules now cover Life Recovery Society board collections.

**Section 2 (Shared Data Contracts) — Phase 1:**
- Under item 1 `users/{uid}`: change `appRoles` to `{ progressPath, pushForRecovery, hopeDealers, lifeRecoverySociety }`, with `lifeRecoverySociety ∈ admin | board_chair | secretary | board_member | none`. **Coarse gate only; authority is `lrs_board_members/{orgId}_{uid}`.** Users may self-set only `none` (rule `isSelfNonEscalatingAppRoles`).
- Add item **5. Life Recovery Society Board Governance (Layer 4, Zero PHI):** list all `lrs_board_*` collections from Section 3.2, the note "all writes via Netlify functions (Admin SDK); clients read-only; every doc has `organizationId`", and the public collection `lrs_board_public_items`.

**Section 3 (Project 4 snapshot) — after each phase:**
- *Core Features:* add a "Board Governance Suite (/board)" bullet listing what that phase shipped (roster/roles, policy library, sign-offs → meetings/recording/AI minutes → motions/voting/audit → /transparency).
- *Data Layer:* add the collections, the Firebase Storage path, functions `board-*` (Section 5.2), env var names (**names only, never values**), and vendors (Gemini paid tier, AssemblyAI, Resend).
- *Pending Integrations:* add any remaining legal review items (8.2) and future licensing work.
- *Alignment:* "Reuses Progress Path's AssemblyAI scribe approach (copied and adapted; no shared storage or clinical vocabulary)."

**Section 4 (Handoff Queue):**
- **[For Progress Path Team] (Phase 1):** "Canonical `firestore.ecosystem.rules` now includes `lifeRecoverySociety` in `isSelfNonEscalatingAppRoles` and the `lrs_board_*` match blocks. Keep them when editing rules. The Progress Path scribe's `transcribe/route.ts` accepts browser-supplied API keys. Consider removing that, as the board suite did not copy it."
- **[For PUSH for Recovery Team] (Phase 1):** "Mirror the updated rules file to `PUSH-for-Recovery/firestore.rules`. If PUSH ever edits `users/{uid}.appRoles`, preserve the `lifeRecoverySociety` key."
- **[For Hope Dealers Team]:** "No action. Hope Dealers' `appRoles` initializer must not set `lifeRecoverySociety` to anything except `'none'`."
- Remove `lrs-nonprofit-board-ai-governance` from the queued lists once Phase 4 ships.

**Section 5 (Changelog) — one dated entry per phase**, for example:
`### YYYY-MM-DD — Life Recovery Society (<commit>) Board Governance Suite Phase N` followed by 3–6 bullets of what shipped, rules changes, and new env var names.

Also update `C:\Users\rfann\OneDrive\Ecosystem-Shared\ecosystem-punchlist.json` item `lrs-nonprofit-board-ai-governance` status (`in_progress` → `done` after Phase 4), **only if the owner asks** (it isn't in this plan's required scope).

---

## 10. BUILDER HANDOFF (for Gemini)

**Read this whole section before writing any code.**

### 10.1 Ground rules
1. **Follow this plan exactly.** Use the names, paths, fields, and enums as written. If the plan is **ambiguous, contradictory, or seems wrong**, or a vendor API differs from what is described (AssemblyAI policy names, Gemini model names, Netlify function features), **STOP and ask the owner (Rick Fannin)** before improvising.
2. **Work one phase at a time**, in order (1 → 2 → 3 → 4). Finish each phase's acceptance criteria, then commit, push, and verify the deploy before starting the next.
3. **Before any shared-contract change** (rules, `appRoles`, collections), re-read `C:\Users\rfann\OneDrive\Ecosystem-Shared\ECOSYSTEM_SYNC_LEDGER.md` and `.gemini/rules/ecosystem-sync.md`. **After each phase ships**, apply Section 9's ledger updates.
4. **Zero PHI:** never read or write Layer 2 or Layer 3 collections. Never send unredacted transcript text to Gemini. Never put minutes or transcript content in emails or logs.
5. **Secrets:** never commit `.env`, keys, or service-account files. Never log tokens or keys. Never accept API keys from the browser. API keys live only in Netlify env vars (Functions scope).
6. **Don't copy** these existing patterns: `NODE_TLS_REJECT_UNAUTHORIZED = "0"` and CORS `*` (from `impact-sync.mts`), browser-supplied API keys and model-list probing (from Progress Path `transcribe/route.ts`), and `diarizationClassifier.ts` localStorage learning.
7. **Don't touch** unrelated features (community impact, SEO, analytics, the public pages) except for the specific edits listed (App routes, Footer link, robots, sitemap, llms files, netlify.toml headers).
8. **Other repos** (Progress Path canonical rules, PUSH mirror): make the edits, show the diff to the owner, and **ask before committing or pushing** in those repos. The owner publishes rules in the Firebase Console.
9. **Data safety:** never delete or overwrite existing Firestore data outside `lrs_board_*`. Get the owner's explicit OK before any destructive command. Audio deletion happens only through the scheduled job's retention logic.

### 10.2 Commands (Windows PowerShell)

PowerShell here does **not** support `&&`. Chain commands with `;` and check each result yourself. Run commands from the repo root:

```powershell
cd "c:\Users\rfann\OneDrive\Life Recovery Society\life recovery society website"

# install (phase-specific packages listed in each phase)
npm.cmd install

# verify (must pass before every commit)
npm.cmd test; npm.cmd run build

# local full-stack dev with functions (http://localhost:8888)
npx.cmd netlify-cli dev
```

Notes:
- The OneDrive folder is reached through a junction (`...\Life Recovery Society\...` → `...\#Life Recovery Society\...`). `vite.config.ts` already sets `resolve.preserveSymlinks: true` because of the `#` character. **Keep it.** If Rollup reports "Could not resolve ... #Life Recovery Society", that setting was lost.
- `npm.cmd run build` runs `tsc && vite build` inside npm itself; that's fine. Only your PowerShell command lines must avoid `&&`.

### 10.3 Git push flow (per phase, after verification passes)

```powershell
git status
git add <only the files you changed for this phase>
git commit -m "feat(board): Phase N — <short summary>"
git push origin main
```
- Pushing `main` triggers the Netlify production deploy automatically. After pushing, confirm the deploy succeeded (Netlify dashboard or MCP), then smoke-test `https://liferecoverysociety.org/board` and the phase's acceptance checks on production.
- For webhook testing (Phase 2) push a feature branch first (`git push origin board-phase-2`) and use its **deploy preview** URL. Merge to `main` only after it passes.
- Don't force-push. Don't rewrite history. Don't commit `dist/`, `.env`, or `node_modules/`.

### 10.4 Definition of done (whole suite)
- All four phases pass their acceptance criteria on production.
- The rules are published and the Rules Playground cases pass.
- Ledger Sections 1–5 are updated per Section 9.
- The owner has a short `docs/BOARD_GOVERNANCE_RUNBOOK.md` (written by the builder at the end): how to invite members, run a meeting, review a transcript, approve minutes, run written consent, publish, and turn on legal hold.

### 10.5 When to stop and ask (non-exhaustive)
- Any env var, bucket name, or service-account permission is missing.
- Storage rules for the bucket can't be found or would conflict.
- A vendor API rejects a parameter named in this plan.
- A test reveals that a rule or flow in this plan would allow PHI exposure, role escalation, or cross-org access.
- Counsel's answers to Section 8.2 arrive and conflict with the defaults. Update `governance` settings, not code, unless the owner says otherwise.
