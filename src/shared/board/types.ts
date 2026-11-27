import type {
  AgendaItemType,
  BoardRole,
  DocType,
  MeetingType,
  MotionType,
  VoteChoice,
  VoteMethod,
} from './constants';

/**
 * Accepts Firestore Timestamps (client or Admin SDK), their JSON-serialized forms,
 * ISO strings, or Dates. Shared code never imports a Firebase SDK.
 */
export type TimestampLike =
  | { seconds: number; nanoseconds: number }
  | { _seconds: number; _nanoseconds: number }
  | { toMillis: () => number }
  | string
  | Date;

export interface AuditFields {
  organizationId: string;
  schemaVersion: 1;
  createdAt: TimestampLike;
  createdBy: string;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export interface QuorumRule {
  type: 'majority_of_seated' | 'percent_of_seated' | 'fixed_number';
  value?: number;
}

export type MotionPassRule = 'majority_of_present_voting' | 'majority_of_votes_cast' | 'two_thirds_of_present_voting';

export interface GovernanceSettings {
  quorumRule: QuorumRule;
  motionPassRule: MotionPassRule;
  recusedCountTowardQuorum: boolean;
  abstentionsCountAsPresent: boolean;
  allowElectronicInMeetingVoting: boolean;
  allowRemoteAttendance: boolean;
  allowBetweenMeetingVoting: boolean;
  betweenMeetingRequiresUnanimousWrittenConsent: boolean;
  allowProxyVoting: false;
  showRunningTally: boolean;
  secondRequiredByDefault: boolean;
  minutesReviewWindowDays: number;
  policyReviewCadenceMonths: number;
  writtenConsentWindowDays: number;
  audioRetentionDaysAfterApproval: number;
  legalReviewStatus: 'pending' | 'approved';
  legalReviewNotes?: string;
  publishRequiresMotion?: boolean;
}

export interface BoardOrganization extends AuditFields {
  name: string;
  legalName: string;
  state: string;
  ein?: string;
  tenantType: 'nonprofit';
  timezone: string;
  governance: GovernanceSettings;
  ai: { provider: 'gemini'; minutesModel: string; fastModel: string; enabled: boolean };
  transcription: { provider: 'assemblyai'; enabled: boolean };
  sensitiveTermsDocId: string;
  legalHold: boolean;
  publicSlug: string;
}

export interface BoardMember extends AuditFields {
  uid: string;
  email: string;
  displayName: string;
  role: BoardRole;
  officerTitle?: string;
  isVotingMember: boolean;
  status: 'active' | 'inactive';
  termStart?: string;
  termEnd?: string;
  activatedAt: TimestampLike;
  deactivatedAt?: TimestampLike;
  annualConflictDisclosureYear?: number;
  notificationPrefs: { email: boolean };
}

export interface BoardInvite extends AuditFields {
  email: string;
  displayName: string;
  role: BoardRole;
  isVotingMember: boolean;
  officerTitle?: string;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: TimestampLike;
  acceptedUid?: string;
  acceptedAt?: TimestampLike;
}

export interface SensitiveTermEntry {
  term: string;
  replacement: string;
  caseSensitive: boolean;
}

export interface SensitiveTerms extends AuditFields {
  terms: SensitiveTermEntry[];
}

export interface BoardDocument extends AuditFields {
  id?: string;
  docType: DocType;
  title: string;
  policyNumber?: string;
  status: 'draft' | 'in_review' | 'pending_vote' | 'adopted' | 'retired';
  currentVersionId: string | null;
  workingVersionId: string | null;
  currentVersionNumber: number | null;
  latestVersionNumber: number;
  adoptedAt?: TimestampLike;
  reviewCadenceMonths: number;
  nextReviewDue?: string;
  lastReviewReminderAt?: TimestampLike;
  isPublic: boolean;
  publishedItemId?: string;
}

export interface DocumentAttachment {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storagePath: string;
  uploadedAt: TimestampLike;
  uploadedBy: string;
}

export interface BoardDocumentVersion extends AuditFields {
  id?: string;
  documentId: string;
  versionNumber: number;
  bodyMarkdown: string;
  bodySha256: string;
  changeSummary: string;
  status: 'draft' | 'proposed' | 'adopted' | 'superseded';
  basedOnVersionId: string | null;
  adoptedByMotionId: string | null;
  importedBaseline: boolean;
  adoptedAt?: TimestampLike;
  effectiveDate?: string;
  attachment?: DocumentAttachment;
}

export interface BoardDocumentSuggestion extends AuditFields {
  id?: string;
  documentId: string;
  versionId: string;
  authorUid: string;
  authorName: string;
  anchorText: string;
  startOffset: number;
  endOffset: number;
  suggestedText: string;
  rationale: string;
  status: 'open' | 'accepted' | 'rejected' | 'withdrawn';
  aiGenerated: boolean;
  aiCategory?: string;
  requiresLegalReview?: boolean;
  resolvedBy?: string;
  resolvedAt?: TimestampLike;
  resolutionNote?: string;
}

export interface BoardSignoff extends AuditFields {
  id?: string;
  documentId: string;
  versionId: string;
  versionSha256: string;
  uid: string;
  memberName: string;
  attestationText: string;
  signedAt: TimestampLike;
  userAgent: string;
  ipHash: string;
}

export interface ConflictDisclosure extends AuditFields {
  id?: string;
  uid: string;
  memberName: string;
  scope: 'annual' | 'motion';
  year?: number;
  motionId?: string;
  description: string;
  disclosedAt: TimestampLike;
}

export interface AttendanceEntry {
  uid: string;
  name: string;
  isVotingMember: boolean;
  status: 'present' | 'absent' | 'excused';
  attendedVia?: 'in_person' | 'video' | 'phone';
  arrivedAt?: TimestampLike;
  departedAt?: TimestampLike;
}

export interface BoardMeeting extends AuditFields {
  id?: string;
  title: string;
  meetingType: MeetingType;
  scheduledStart: TimestampLike;
  scheduledEnd?: TimestampLike;
  location?: string;
  isVirtual: boolean;
  videoLink?: string;
  status: 'scheduled' | 'in_progress' | 'adjourned' | 'minutes_draft' | 'minutes_in_review' | 'minutes_approved' | 'cancelled';
  noticeSentAt?: TimestampLike;
  presidingUid?: string;
  recordingSecretaryUid?: string;
  calledToOrderAt?: TimestampLike;
  adjournedAt?: TimestampLike;
  attendance: AttendanceEntry[];
  guests: Array<{ name: string; affiliation?: string }>;
  seatedVotingCount: number;
  quorumRequired: number;
  quorumSnapshot?: { at: TimestampLike; presentVoting: number; required: number; met: boolean };
  recordingEnabled: boolean;
  recordingConsentConfirmed: boolean;
  recordingConsentConfirmedBy?: string;
  recordingConsentConfirmedAt?: TimestampLike;
  currentMinutesId?: string;
  legalHold: boolean;
}

export interface BoardAgendaItem extends AuditFields {
  id?: string;
  meetingId: string;
  order: number;
  title: string;
  description?: string;
  itemType: AgendaItemType;
  isClosedSession: boolean;
  presenterUid?: string;
  linkedDocumentId?: string;
  linkedMinutesId?: string;
  expectedMotionText?: string;
  status: 'pending' | 'in_progress' | 'done' | 'deferred';
}

export interface RecordingRun {
  runIndex: number;
  startedAt: TimestampLike;
  endedAt?: TimestampLike;
  storagePath?: string;
  contentType?: string;
  sizeBytes?: number;
  durationSec?: number;
  uploadStatus: 'recording' | 'uploading' | 'uploaded' | 'failed';
  assemblyTranscriptId?: string;
  transcriptStatus?: 'queued' | 'processing' | 'completed' | 'error';
  transcriptError?: string;
  source: 'live' | 'uploaded_file';
}

export interface BoardRecording extends AuditFields {
  id?: string;
  meetingId: string;
  runs: RecordingRun[];
  closedSessionGaps: Array<{ agendaItemId?: string; startedAt: TimestampLike; endedAt?: TimestampLike }>;
  status: 'recording' | 'uploaded' | 'transcribing' | 'transcribed' | 'failed' | 'audio_deleted';
  audioDeleteAfter?: TimestampLike;
  audioDeletedAt?: TimestampLike;
}

export interface BoardTranscript extends AuditFields {
  meetingId: string;
  recordingId: string;
  status: 'processing' | 'redacted_pending_review' | 'redaction_approved';
  partCount: number;
  segmentCount: number;
  speakerMap: Record<string, { uid?: string; name: string }>;
  speakerSuggestions?: Record<string, { uid?: string; name: string }>;
  lowConfidenceSegmentCount: number;
  manualRedactionCount: number;
  autoRedactionCount: number;
  redactionApprovedBy?: string;
  redactionApprovedAt?: TimestampLike;
  provider: 'assemblyai';
  speechModelUsed?: string;
}

export interface SegmentRedaction {
  category: string;
  method: 'assemblyai' | 'sensitive_term' | 'pattern' | 'manual';
}

export interface TranscriptSegment {
  id: string;
  runIndex: number;
  speakerLabel: string;
  speakerName?: string;
  speakerUid?: string;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number;
  lowConfidence: boolean;
  redactions: SegmentRedaction[];
}

export interface BoardTranscriptPart extends AuditFields {
  meetingId: string;
  kind: 'redacted';
  partIndex: number;
  transcriptStatus: BoardTranscript['status'];
  segments: TranscriptSegment[];
}

export type FlagSeverity = 'blocker' | 'warning' | 'info';

export interface MinutesFlag {
  id: string;
  type: string;
  severity: FlagSeverity;
  message: string;
  sourceSegmentIds: string[];
  minutesPath?: string | null;
  suggestedFix?: string | null;
  origin: 'ai' | 'code';
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: TimestampLike;
  resolutionNote?: string;
}

export interface MinutesMotionEntry {
  agendaItemId?: string | null;
  inAppMotionId?: string | null;
  text: string;
  movedBy: string | null;
  secondedBy: string | null;
  voteMethod: 'voice' | 'roll_call' | 'electronic_in_meeting' | 'unknown';
  votes?: { aye?: string[]; nay?: string[]; abstain?: string[]; recused?: string[] };
  counts?: { aye: number; nay: number; abstain: number; recused: number } | null;
  result: 'passed' | 'failed' | 'withdrawn' | 'tabled' | 'unclear';
  sourceSegmentIds: string[];
}

export interface MinutesDraft {
  header: { organizationName: string; meetingTitle: string; meetingType: string; date: string; location: string | null };
  callToOrder: { time: string | null; presidingName: string | null; sourceSegmentIds?: string[] };
  attendance: { present: string[]; absent: string[]; excused: string[]; guests: string[]; lateArrivalsAndDepartures?: string[] };
  quorum: { required: number; present: number; met: boolean; statement: string };
  approvalOfPriorMinutes?: {
    priorMeetingDate: string | null;
    result: string | null;
    corrections: string | null;
    sourceSegmentIds?: string[];
  } | null;
  sections: Array<{ agendaItemId: string; heading: string; discussionSummary: string; reports?: string[]; sourceSegmentIds: string[] }>;
  motions: MinutesMotionEntry[];
  actionItems: Array<{ description: string; ownerName: string | null; dueDate: string | null; sourceSegmentIds: string[] }>;
  executiveSessions: Array<{ agendaItemId?: string | null; enteredAt?: string | null; exitedAt?: string | null; statement: string }>;
  writtenConsentActions: Array<{ motionNumber: string; text: string; result: string; closedAt: string }>;
  nextMeeting?: string | null;
  adjournment: { time: string | null; movedBy?: string | null; secondedBy?: string | null; sourceSegmentIds?: string[] };
  flags?: Array<{
    type: string;
    severity: FlagSeverity;
    message: string;
    sourceSegmentIds: string[];
    minutesPath?: string | null;
    suggestedFix?: string | null;
  }>;
}

export interface MotionSuggestion {
  tempId: string;
  amendsTempId?: string | null;
  agendaItemId?: string | null;
  text: string;
  movedBy: string | null;
  secondedBy: string | null;
  voteMethod: 'voice' | 'roll_call' | 'electronic_in_meeting' | 'unknown';
  votes?: { aye?: string[]; nay?: string[]; abstain?: string[]; recused?: Array<{ name: string; reason: string | null }> };
  declaredResult: 'passed' | 'failed' | 'died_no_second' | 'withdrawn' | 'tabled' | 'unclear';
  confidence: number;
  sourceSegmentIds: string[];
  ambiguities: string[];
  confirmedMotionId?: string;
}

export interface BoardMinutes extends AuditFields {
  id?: string;
  meetingId: string;
  versionNumber: number;
  previousVersionId?: string;
  status: 'ai_draft' | 'in_review' | 'distributed' | 'pending_approval' | 'approved' | 'superseded';
  body: MinutesDraft;
  bodyMarkdown: string;
  publicBodyMarkdown?: string;
  publicSummary?: string;
  flags: MinutesFlag[];
  motionSuggestions: MotionSuggestion[];
  ai?: {
    model: string;
    promptVersion: string;
    generatedAt: TimestampLike;
    inputTokens?: number;
    outputTokens?: number;
    error?: string;
  };
  distributedAt?: TimestampLike;
  distributedTo: string[];
  reviewDeadline?: TimestampLike;
  approval?: {
    approvedAt: TimestampLike;
    approvedAtMeetingId: string;
    approvedByMotionId: string | null;
    interimManualRecord?: { method: 'voice'; movedByName: string; secondedByName: string; result: 'passed' };
    sha256: string;
  };
  isPublished: boolean;
  publishedItemId?: string;
}

export interface MinutesComment extends AuditFields {
  id?: string;
  minutesId: string;
  meetingId: string;
  authorUid: string;
  authorName: string;
  minutesPath?: string;
  text: string;
  status: 'open' | 'resolved';
  resolvedBy?: string;
  resolvedAt?: TimestampLike;
}

export interface BoardMotion extends AuditFields {
  id?: string;
  meetingId: string | null;
  agendaItemId?: string;
  motionNumber: string;
  motionType: MotionType;
  text: string;
  movedByUid?: string;
  movedByName?: string;
  secondedByUid?: string;
  secondedByName?: string;
  requiresSecond: boolean;
  voteMethod: VoteMethod;
  status: 'draft' | 'pending_second' | 'open' | 'closed' | 'withdrawn' | 'tabled';
  rulesSnapshot: GovernanceSettings;
  quorumAtOpen?: { presentVoting: number; required: number; met: boolean };
  eligibleVoterUids: string[];
  openedAt?: TimestampLike;
  closesAt?: TimestampLike;
  closedAt?: TimestampLike;
  result?: 'passed' | 'failed' | 'no_quorum' | 'invalid';
  tally?: { aye: number; nay: number; abstain: number; recuse: number; notVoted: number };
  resultExplanation?: string;
  linkedDocumentVersionId?: string;
  linkedMinutesId?: string;
  linkedPublicSourceId?: string;
  origin: 'manual' | 'ai_suggestion_confirmed';
  sourceSegmentIds: string[];
  legalBasisNote?: string;
  closingReminderSentAt?: TimestampLike;
}

export interface BoardVote extends AuditFields {
  id?: string;
  motionId: string;
  uid: string;
  memberName: string;
  vote: VoteChoice;
  recusalReason?: string;
  conflictDisclosureId?: string;
  castAt: TimestampLike;
  castVia: 'self_electronic' | 'recorded_by_secretary' | 'written_consent';
  recordedByUid?: string;
  writtenConsentAttestation?: string;
  motionClosed: boolean;
  changeCount: number;
}

export type NotificationType =
  | 'meeting_notice'
  | 'minutes_distributed'
  | 'minutes_review_reminder'
  | 'vote_requested'
  | 'vote_closing_soon'
  | 'policy_review_due'
  | 'signoff_requested'
  | 'suggestion_added'
  | 'invite'
  | 'ai_draft_ready'
  | 'motion_result';

export interface BoardNotification extends AuditFields {
  id?: string;
  recipientUid: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  readAt: TimestampLike | null;
  emailStatus: 'queued' | 'sent' | 'failed' | 'skipped';
}

export interface BoardAuditEntry {
  id?: string;
  organizationId: string;
  schemaVersion: 1;
  sequence: number;
  at: TimestampLike;
  atIso: string;
  actorUid: string;
  actorEmail: string;
  actorRole: BoardRole | 'super_admin' | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  beforeSha256: string | null;
  afterSha256: string | null;
  prevEntryHash: string;
  entryHash: string;
  ipHash?: string;
  userAgent?: string;
}

export interface BoardPublicItem extends AuditFields {
  id?: string;
  itemType: 'minutes' | 'summary' | 'policy' | 'annual_report';
  title: string;
  meetingDate?: string;
  docType?: DocType;
  summary?: string;
  bodyMarkdown: string;
  sourceCollection: 'lrs_board_minutes' | 'lrs_board_document_versions';
  sourceId: string;
  sourceSha256: string;
  authorizedByMotionId?: string;
  isPublished: boolean;
  publishedAt: TimestampLike;
  publishedBy: string;
  unpublishedAt?: TimestampLike;
  unpublishedBy?: string;
}

/** Standard API envelope used by every board-* function. */
export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
