export const BOARD_ROLES = ['admin', 'board_chair', 'secretary', 'board_member'] as const;
export type BoardRole = (typeof BOARD_ROLES)[number];
export type AppRoleLrs = BoardRole | 'none';

export const OFFICER_ROLES: readonly BoardRole[] = ['admin', 'board_chair', 'secretary'] as const;

export const VOTE_CHOICES = ['aye', 'nay', 'abstain', 'recuse'] as const;
export type VoteChoice = (typeof VOTE_CHOICES)[number];

export const DOC_TYPES = [
  'bylaws',
  'policy',
  'procedure',
  'conflict_of_interest',
  'whistleblower',
  'financial_controls',
  'narr_compliance',
  'other',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  bylaws: 'Bylaws',
  policy: 'Policy',
  procedure: 'Procedure',
  conflict_of_interest: 'Conflict of Interest',
  whistleblower: 'Whistleblower Policy',
  financial_controls: 'Financial Controls',
  narr_compliance: 'NARR / ORH Compliance',
  other: 'Other Governance Document',
};

export const MEETING_TYPES = ['regular', 'special', 'annual', 'committee'] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];

export const AGENDA_ITEM_TYPES = [
  'call_to_order',
  'approval_of_minutes',
  'report',
  'old_business',
  'new_business',
  'motion',
  'executive_session',
  'adjournment',
] as const;
export type AgendaItemType = (typeof AGENDA_ITEM_TYPES)[number];

export const MOTION_TYPES = [
  'main',
  'amendment',
  'approve_minutes',
  'adopt_policy',
  'adopt_bylaw_amendment',
  'unanimous_written_consent',
  'publish_item',
  'other',
] as const;
export type MotionType = (typeof MOTION_TYPES)[number];

export const VOTE_METHODS = ['voice', 'roll_call', 'electronic_in_meeting', 'written_consent'] as const;
export type VoteMethod = (typeof VOTE_METHODS)[number];

export const DEFAULT_ORG_ID = 'lrs';
export const SUPER_ADMIN_EMAIL = 'rfannin25@gmail.com';

export const ROLE_LABELS: Record<BoardRole, string> = {
  admin: 'Admin',
  board_chair: 'Board Chair',
  secretary: 'Secretary',
  board_member: 'Board Member',
};

export const DEFAULT_GOVERNANCE_SETTINGS = {
  quorumRule: { type: 'majority_of_seated' as const },
  motionPassRule: 'majority_of_present_voting' as const,
  recusedCountTowardQuorum: false,
  abstentionsCountAsPresent: true,
  allowElectronicInMeetingVoting: true,
  allowRemoteAttendance: true,
  allowBetweenMeetingVoting: true,
  betweenMeetingRequiresUnanimousWrittenConsent: true,
  allowProxyVoting: false as const,
  showRunningTally: false,
  secondRequiredByDefault: true,
  minutesReviewWindowDays: 7,
  policyReviewCadenceMonths: 12,
  writtenConsentWindowDays: 7,
  audioRetentionDaysAfterApproval: 30,
  legalReviewStatus: 'pending' as const,
  publishRequiresMotion: false,
};
