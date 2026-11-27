import type { FlagSeverity, MinutesDraft, MotionSuggestion } from '../../../src/shared/board/types';

/**
 * AI prompt specifications for the Board Governance Suite (plan Section 7).
 * All prompts operate ONLY on redacted transcripts and official in-app records.
 */

export const PROMPT_VERSIONS = {
  minutes: 'board-minutes-v1',
  motions: 'board-motions-v1',
  qa: 'board-qa-v1',
  policy: 'board-policy-suggest-v1',
  publicSummary: 'board-public-summary-v1',
} as const;

export const GLOBAL_GUARDRAILS = `GLOBAL GUARDRAILS
- You are assisting a nonprofit board's recording secretary. A human will review everything you produce. You never finalize records.
- Use ONLY the information provided. Never invent names, numbers, times, motions, votes, or decisions. If something is unknown, use null and add a flag.
- The transcript has already been redacted. Tokens like [REDACTED-MEDICAL_CONDITION], [MEDICAL_CONDITION] or [RESIDENT] must stay redacted. Never guess what they hide.
- Never include content from executive (closed) sessions. You will only see markers for them.
- Do not include health, treatment, substance use, or incident details about any individual, even if they slipped through redaction. Instead flag them as possible_sensitive_info.
- Write in neutral, formal, third-person, past tense. Minutes record what was DONE (actions, motions, results), not a play-by-play of what was said.
- Cite sourceSegmentIds for every factual statement you extract.
- Output valid JSON matching the schema exactly. No markdown, no commentary.`;

export const FLAG_TYPES = [
  'missing_mover',
  'missing_second',
  'unclear_vote_count',
  'vote_count_mismatch_with_app',
  'attendance_mismatch',
  'quorum_not_confirmed',
  'quorum_lost',
  'member_departed_before_vote',
  'low_confidence_segment',
  'unidentified_speaker',
  'possible_sensitive_info',
  'closed_session_content_leak',
  'action_item_missing_owner',
  'motion_text_unclear',
  'agenda_item_not_addressed',
  'procedural_irregularity',
  'conflict_not_recused',
] as const;

export const FORCED_BLOCKERS = new Set([
  'possible_sensitive_info',
  'closed_session_content_leak',
  'vote_count_mismatch_with_app',
  'quorum_lost',
]);

const S = { type: 'string' };
const NS = { type: ['string', 'null'] };
const SA = { type: 'array', items: { type: 'string' } };

const FLAG_ITEM_SCHEMA = {
  type: 'object',
  required: ['type', 'severity', 'message', 'sourceSegmentIds', 'minutesPath', 'suggestedFix'],
  properties: {
    type: { type: 'string', enum: [...FLAG_TYPES] },
    severity: { type: 'string', enum: ['blocker', 'warning', 'info'] },
    message: S,
    sourceSegmentIds: SA,
    minutesPath: NS,
    suggestedFix: NS,
  },
};

const VOTE_METHOD_SCHEMA = { type: 'string', enum: ['voice', 'roll_call', 'electronic_in_meeting', 'unknown'] };

// ---------------- 7.2 Draft minutes ----------------
export const MINUTES_SYSTEM = `You draft formal minutes of a nonprofit board of directors meeting from a redacted transcript and the meeting's official records (attendance, quorum, agenda, motions recorded in the app).
Rules:
1. The official records (attendance, quorum, inAppMotions) are authoritative. When the transcript conflicts with them, keep the official record and add a flag of type vote_count_mismatch_with_app or attendance_mismatch.
2. Produce one "sections" entry per agenda item, in agenda order. For closed-session items, do NOT summarize; put them in "executiveSessions" with the standard statement: "The Board met in executive session. No minutes of the executive session were recorded."
3. For each motion: exact motion text as stated (clean up filler words only), mover, seconder, vote method, counts or named votes, and result as declared by the chair. If any part is missing or unclear, set it to null and flag it.
4. Action items: concrete tasks someone agreed to do, with an owner and due date if stated.
5. Keep "discussionSummary" to 1–4 sentences per section, focused on key points and reasons for decisions. No quotes except motion text.
6. Include "writtenConsentActions" exactly as provided.
${GLOBAL_GUARDRAILS}`;

export const MINUTES_SCHEMA = {
  type: 'object',
  required: ['header', 'callToOrder', 'attendance', 'quorum', 'sections', 'motions', 'actionItems', 'executiveSessions', 'writtenConsentActions', 'adjournment', 'flags'],
  properties: {
    header: {
      type: 'object',
      required: ['organizationName', 'meetingTitle', 'meetingType', 'date', 'location'],
      properties: { organizationName: S, meetingTitle: S, meetingType: S, date: S, location: NS },
    },
    callToOrder: { type: 'object', required: ['time', 'presidingName'], properties: { time: NS, presidingName: NS, sourceSegmentIds: SA } },
    attendance: {
      type: 'object',
      required: ['present', 'absent', 'excused', 'guests'],
      properties: { present: SA, absent: SA, excused: SA, guests: SA, lateArrivalsAndDepartures: SA },
    },
    quorum: { type: 'object', required: ['required', 'present', 'met', 'statement'], properties: { required: { type: 'integer' }, present: { type: 'integer' }, met: { type: 'boolean' }, statement: S } },
    approvalOfPriorMinutes: {
      type: ['object', 'null'],
      properties: { priorMeetingDate: NS, result: NS, corrections: NS, sourceSegmentIds: SA },
    },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        required: ['agendaItemId', 'heading', 'discussionSummary', 'sourceSegmentIds'],
        properties: { agendaItemId: S, heading: S, discussionSummary: S, reports: SA, sourceSegmentIds: SA },
      },
    },
    motions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['text', 'movedBy', 'secondedBy', 'voteMethod', 'result', 'sourceSegmentIds'],
        properties: {
          agendaItemId: NS,
          inAppMotionId: NS,
          text: S,
          movedBy: NS,
          secondedBy: NS,
          voteMethod: VOTE_METHOD_SCHEMA,
          votes: { type: 'object', properties: { aye: SA, nay: SA, abstain: SA, recused: SA } },
          counts: {
            type: ['object', 'null'],
            properties: { aye: { type: 'integer' }, nay: { type: 'integer' }, abstain: { type: 'integer' }, recused: { type: 'integer' } },
          },
          result: { type: 'string', enum: ['passed', 'failed', 'withdrawn', 'tabled', 'unclear'] },
          sourceSegmentIds: SA,
        },
      },
    },
    actionItems: {
      type: 'array',
      items: { type: 'object', required: ['description', 'ownerName', 'dueDate', 'sourceSegmentIds'], properties: { description: S, ownerName: NS, dueDate: NS, sourceSegmentIds: SA } },
    },
    executiveSessions: {
      type: 'array',
      items: { type: 'object', required: ['agendaItemId', 'statement'], properties: { agendaItemId: NS, enteredAt: NS, exitedAt: NS, statement: S } },
    },
    writtenConsentActions: {
      type: 'array',
      items: { type: 'object', properties: { motionNumber: S, text: S, result: S, closedAt: S } },
    },
    nextMeeting: NS,
    adjournment: { type: 'object', required: ['time'], properties: { time: NS, movedBy: NS, secondedBy: NS, sourceSegmentIds: SA } },
    flags: { type: 'array', items: FLAG_ITEM_SCHEMA },
  },
};

// ---------------- 7.3 Extract motions ----------------
export const MOTIONS_SYSTEM = `You extract every motion made in a nonprofit board meeting transcript, so a secretary can confirm each one into the official voting record.
For each motion capture: the motion text, who moved it, who seconded it (or null if no second was heard), how the vote was taken, who voted which way if named, any recusals and the stated reason, the result the chair declared, your confidence (0–1), and any ambiguities in plain language.
Include motions that died for lack of a second, were withdrawn, or were tabled.
Do not merge separate motions. Amendments are separate entries with "amendsTempId".
${GLOBAL_GUARDRAILS}`;

export const MOTIONS_SCHEMA = {
  type: 'object',
  required: ['motions'],
  properties: {
    motions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['tempId', 'text', 'movedBy', 'secondedBy', 'voteMethod', 'declaredResult', 'confidence', 'sourceSegmentIds', 'ambiguities'],
        properties: {
          tempId: S,
          amendsTempId: NS,
          agendaItemId: NS,
          text: S,
          movedBy: NS,
          secondedBy: NS,
          voteMethod: VOTE_METHOD_SCHEMA,
          votes: {
            type: 'object',
            properties: {
              aye: SA,
              nay: SA,
              abstain: SA,
              recused: { type: 'array', items: { type: 'object', properties: { name: S, reason: NS } } },
            },
          },
          declaredResult: { type: 'string', enum: ['passed', 'failed', 'died_no_second', 'withdrawn', 'tabled', 'unclear'] },
          confidence: { type: 'number' },
          sourceSegmentIds: SA,
          ambiguities: SA,
        },
      },
    },
  },
};

// ---------------- 7.4 QA flags ----------------
export const QA_SYSTEM = `You are a meticulous parliamentary and compliance reviewer. You receive draft board minutes, the redacted transcript, official meeting records, and flags already found by automated checks.
Find anything a recording secretary must fix before distributing minutes. Do not repeat flags already listed in "existingFlags".
Flag types (use exactly): ${FLAG_TYPES.join(', ')}.
Severity: "blocker" = minutes would be inaccurate or expose private information (always blocker for possible_sensitive_info, closed_session_content_leak, vote_count_mismatch_with_app, quorum_lost); "warning" = should be checked; "info" = optional improvement.
For each flag give a specific, plain-language message and a suggestedFix. Reference the minutes path (e.g. "motions[2].secondedBy") and sourceSegmentIds.
${GLOBAL_GUARDRAILS}`;

export const QA_SCHEMA = { type: 'object', required: ['flags'], properties: { flags: { type: 'array', items: FLAG_ITEM_SCHEMA } } };

// ---------------- 7.5 Policy suggestions ----------------
export const POLICY_SYSTEM = `You help a small Ohio 501(c)(3) nonprofit that operates NARR Level II / Ohio Recovery Housing certified recovery residences keep its bylaws and policies clear, consistent, and current.
Suggest specific edits to the document provided. Each suggestion must quote "anchorText" EXACTLY as it appears in the document (copy it character for character; keep it short — one sentence or phrase — and unique in the document) and give the replacement "suggestedText" ("" to delete).
Categories: legal_compliance, clarity, consistency, outdated_reference, narr_standard, best_practice.
Set requiresLegalReview = true for anything touching voting, quorum, director duties, indemnification, conflicts of interest, dissolution, tax-exempt status, employment, or resident rights.
You are not a lawyer. Do not state legal conclusions as fact; phrase legal points as "consider confirming with counsel that…".
Return at most 15 suggestions, most important first.
${GLOBAL_GUARDRAILS}`;

export const POLICY_SCHEMA = {
  type: 'object',
  required: ['suggestions', 'overallNotes'],
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['anchorText', 'suggestedText', 'rationale', 'category', 'confidence', 'requiresLegalReview'],
        properties: {
          anchorText: S,
          suggestedText: S,
          rationale: S,
          category: { type: 'string', enum: ['legal_compliance', 'clarity', 'consistency', 'outdated_reference', 'narr_standard', 'best_practice'] },
          confidence: { type: 'number' },
          requiresLegalReview: { type: 'boolean' },
        },
      },
    },
    overallNotes: S,
  },
};

// ---------------- 7.6 Public summary ----------------
export const PUBLIC_SUMMARY_SYSTEM = `Write a short, plain-language public summary (120–250 words) of APPROVED board minutes for donors and grant reviewers of a faith-based recovery nonprofit.
Include: date, that a quorum was present, key decisions (motions passed), and major updates. Exclude: names of anyone other than board officers acting in their official role, any individual's personal, health, or legal matters, executive sessions, internal disagreements, and redacted content.
Warm, factual, no hype.
${GLOBAL_GUARDRAILS}`;

export const PUBLIC_SUMMARY_SCHEMA = { type: 'object', required: ['summary'], properties: { summary: S, flags: SA } };

// ---------------- Output normalizers (defensive: AI output is never trusted blindly) ----------------
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const nstr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const int = (v: unknown, f = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : f);

export interface RawFlag {
  type: string;
  severity: FlagSeverity;
  message: string;
  sourceSegmentIds: string[];
  minutesPath: string | null;
  suggestedFix: string | null;
}

export function normalizeFlags(raw: unknown): RawFlag[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((f) => {
      const r = (f || {}) as Record<string, unknown>;
      const type = (FLAG_TYPES as readonly string[]).includes(str(r.type)) ? str(r.type) : 'procedural_irregularity';
      let severity = (['blocker', 'warning', 'info'].includes(str(r.severity)) ? str(r.severity) : 'warning') as FlagSeverity;
      if (FORCED_BLOCKERS.has(type)) severity = 'blocker';
      return { type, severity, message: str(r.message, 'Please review.'), sourceSegmentIds: arr(r.sourceSegmentIds), minutesPath: nstr(r.minutesPath), suggestedFix: nstr(r.suggestedFix) };
    })
    .filter((f) => f.message);
}

export function normalizeMinutesDraft(raw: unknown, fallbackHeader: MinutesDraft['header']): MinutesDraft {
  const r = (raw || {}) as Record<string, any>;
  const h = r.header || {};
  const vm = (v: unknown) => (['voice', 'roll_call', 'electronic_in_meeting', 'unknown'].includes(str(v)) ? str(v) : 'unknown') as MinutesDraft['motions'][number]['voteMethod'];
  return {
    header: {
      organizationName: str(h.organizationName, fallbackHeader.organizationName),
      meetingTitle: str(h.meetingTitle, fallbackHeader.meetingTitle),
      meetingType: str(h.meetingType, fallbackHeader.meetingType),
      date: str(h.date, fallbackHeader.date),
      location: nstr(h.location) ?? fallbackHeader.location,
    },
    callToOrder: { time: nstr(r.callToOrder?.time), presidingName: nstr(r.callToOrder?.presidingName), sourceSegmentIds: arr(r.callToOrder?.sourceSegmentIds) },
    attendance: {
      present: arr(r.attendance?.present),
      absent: arr(r.attendance?.absent),
      excused: arr(r.attendance?.excused),
      guests: arr(r.attendance?.guests),
      lateArrivalsAndDepartures: arr(r.attendance?.lateArrivalsAndDepartures),
    },
    quorum: {
      required: int(r.quorum?.required),
      present: int(r.quorum?.present),
      met: r.quorum?.met === true,
      statement: str(r.quorum?.statement, 'Quorum status not recorded.'),
    },
    approvalOfPriorMinutes: r.approvalOfPriorMinutes
      ? {
          priorMeetingDate: nstr(r.approvalOfPriorMinutes.priorMeetingDate),
          result: nstr(r.approvalOfPriorMinutes.result),
          corrections: nstr(r.approvalOfPriorMinutes.corrections),
          sourceSegmentIds: arr(r.approvalOfPriorMinutes.sourceSegmentIds),
        }
      : null,
    sections: (Array.isArray(r.sections) ? r.sections : []).map((s: any) => ({
      agendaItemId: str(s?.agendaItemId),
      heading: str(s?.heading, 'Agenda item'),
      discussionSummary: str(s?.discussionSummary),
      reports: arr(s?.reports),
      sourceSegmentIds: arr(s?.sourceSegmentIds),
    })),
    motions: (Array.isArray(r.motions) ? r.motions : []).map((m: any) => ({
      agendaItemId: nstr(m?.agendaItemId),
      inAppMotionId: nstr(m?.inAppMotionId),
      text: str(m?.text, '[motion text unclear]'),
      movedBy: nstr(m?.movedBy),
      secondedBy: nstr(m?.secondedBy),
      voteMethod: vm(m?.voteMethod),
      votes: { aye: arr(m?.votes?.aye), nay: arr(m?.votes?.nay), abstain: arr(m?.votes?.abstain), recused: arr(m?.votes?.recused) },
      counts: m?.counts ? { aye: int(m.counts.aye), nay: int(m.counts.nay), abstain: int(m.counts.abstain), recused: int(m.counts.recused) } : null,
      result: (['passed', 'failed', 'withdrawn', 'tabled', 'unclear'].includes(str(m?.result)) ? str(m?.result) : 'unclear') as MinutesDraft['motions'][number]['result'],
      sourceSegmentIds: arr(m?.sourceSegmentIds),
    })),
    actionItems: (Array.isArray(r.actionItems) ? r.actionItems : []).map((a: any) => ({
      description: str(a?.description),
      ownerName: nstr(a?.ownerName),
      dueDate: nstr(a?.dueDate),
      sourceSegmentIds: arr(a?.sourceSegmentIds),
    })).filter((a: { description: string }) => a.description),
    executiveSessions: (Array.isArray(r.executiveSessions) ? r.executiveSessions : []).map((e: any) => ({
      agendaItemId: nstr(e?.agendaItemId),
      enteredAt: nstr(e?.enteredAt),
      exitedAt: nstr(e?.exitedAt),
      statement: 'The Board met in executive session. No minutes of the executive session were recorded.',
    })),
    writtenConsentActions: (Array.isArray(r.writtenConsentActions) ? r.writtenConsentActions : []).map((w: any) => ({
      motionNumber: str(w?.motionNumber),
      text: str(w?.text),
      result: str(w?.result),
      closedAt: str(w?.closedAt),
    })),
    nextMeeting: nstr(r.nextMeeting),
    adjournment: { time: nstr(r.adjournment?.time), movedBy: nstr(r.adjournment?.movedBy), secondedBy: nstr(r.adjournment?.secondedBy), sourceSegmentIds: arr(r.adjournment?.sourceSegmentIds) },
    flags: normalizeFlags(r.flags),
  };
}

export function normalizeMotionSuggestions(raw: unknown): MotionSuggestion[] {
  const list = Array.isArray((raw as any)?.motions) ? (raw as any).motions : [];
  return list.map((m: any, i: number) => ({
    tempId: str(m?.tempId, `m${i + 1}`),
    amendsTempId: nstr(m?.amendsTempId),
    agendaItemId: nstr(m?.agendaItemId),
    text: str(m?.text, '[unclear]'),
    movedBy: nstr(m?.movedBy),
    secondedBy: nstr(m?.secondedBy),
    voteMethod: (['voice', 'roll_call', 'electronic_in_meeting', 'unknown'].includes(str(m?.voteMethod)) ? str(m?.voteMethod) : 'unknown') as MotionSuggestion['voteMethod'],
    votes: {
      aye: arr(m?.votes?.aye),
      nay: arr(m?.votes?.nay),
      abstain: arr(m?.votes?.abstain),
      recused: Array.isArray(m?.votes?.recused) ? m.votes.recused.map((x: any) => ({ name: str(x?.name), reason: nstr(x?.reason) })) : [],
    },
    declaredResult: (['passed', 'failed', 'died_no_second', 'withdrawn', 'tabled', 'unclear'].includes(str(m?.declaredResult)) ? str(m?.declaredResult) : 'unclear') as MotionSuggestion['declaredResult'],
    confidence: typeof m?.confidence === 'number' ? Math.max(0, Math.min(1, m.confidence)) : 0,
    sourceSegmentIds: arr(m?.sourceSegmentIds),
    ambiguities: arr(m?.ambiguities),
  }));
}
