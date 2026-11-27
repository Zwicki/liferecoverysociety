import type { MinutesDraft } from './types';

/**
 * Render structured minutes into formal Markdown.
 * `public: true` strips executive sessions, guests, and flags (for the transparency page).
 */
export function renderMinutesMarkdown(body: MinutesDraft, options: { public: boolean } = { public: false }): string {
  const L: string[] = [];
  const h = body.header;

  L.push(`# ${h.organizationName} — ${h.meetingTitle}`, '');
  L.push(`- **Meeting type:** ${h.meetingType}`);
  L.push(`- **Date:** ${h.date}`);
  if (h.location) L.push(`- **Location:** ${h.location}`);
  L.push('');

  L.push('## Call to Order');
  L.push(
    `The meeting was called to order${body.callToOrder.time ? ` at ${body.callToOrder.time}` : ''}${
      body.callToOrder.presidingName ? ` by ${body.callToOrder.presidingName}` : ''
    }.`,
    ''
  );

  L.push('## Attendance and Quorum');
  L.push(`- **Present:** ${body.attendance.present.join(', ') || 'None recorded'}`);
  if (body.attendance.absent.length) L.push(`- **Absent:** ${body.attendance.absent.join(', ')}`);
  if (body.attendance.excused.length) L.push(`- **Excused:** ${body.attendance.excused.join(', ')}`);
  if (!options.public && body.attendance.guests.length) L.push(`- **Guests:** ${body.attendance.guests.join(', ')}`);
  if (!options.public && body.attendance.lateArrivalsAndDepartures?.length) {
    L.push(`- **Arrivals and departures:** ${body.attendance.lateArrivalsAndDepartures.join('; ')}`);
  }
  L.push(`- **Quorum:** ${body.quorum.statement}`, '');

  if (body.approvalOfPriorMinutes) {
    const a = body.approvalOfPriorMinutes;
    L.push('## Approval of Prior Minutes');
    L.push(
      `Minutes of the prior meeting${a.priorMeetingDate ? ` (${a.priorMeetingDate})` : ''}: ${a.result || 'not recorded'}.${
        a.corrections ? ` Corrections: ${a.corrections}` : ''
      }`,
      ''
    );
  }

  if (body.sections.length) {
    L.push('## Business');
    for (const s of body.sections) {
      L.push(`### ${s.heading}`);
      if (s.discussionSummary) L.push(s.discussionSummary);
      for (const r of s.reports || []) L.push(`- ${r}`);
      L.push('');
    }
  }

  if (body.motions.length) {
    L.push('## Motions and Votes');
    body.motions.forEach((m, i) => {
      L.push(`${i + 1}. **Motion:** ${m.text}`);
      L.push(
        `   - Moved by ${m.movedBy || '[not recorded]'}; seconded by ${m.secondedBy || '[none]'}; vote method: ${m.voteMethod.replace(/_/g, ' ')}. **Result: ${m.result.toUpperCase()}.**`
      );
      if (m.counts) {
        L.push(`   - Aye ${m.counts.aye}, Nay ${m.counts.nay}, Abstain ${m.counts.abstain}, Recused ${m.counts.recused}.`);
      }
      if (!options.public && m.votes?.recused?.length) L.push(`   - Recused: ${m.votes.recused.join(', ')}.`);
    });
    L.push('');
  }

  if (body.writtenConsentActions.length) {
    L.push('## Actions Taken by Written Consent Since the Last Meeting');
    for (const w of body.writtenConsentActions) {
      L.push(`- **${w.motionNumber}** (${w.closedAt}): ${w.text} — ${w.result.toUpperCase()}`);
    }
    L.push('');
  }

  if (body.actionItems.length) {
    L.push('## Action Items');
    for (const a of body.actionItems) {
      L.push(`- ${a.description}${a.ownerName ? ` — Owner: ${a.ownerName}` : ''}${a.dueDate ? ` — Due: ${a.dueDate}` : ''}`);
    }
    L.push('');
  }

  if (!options.public && body.executiveSessions.length) {
    L.push('## Executive Session');
    for (const e of body.executiveSessions) {
      const win = e.enteredAt || e.exitedAt ? ` (${e.enteredAt || '?'}–${e.exitedAt || '?'})` : '';
      L.push(`- ${e.statement}${win}`);
    }
    L.push('');
  }

  if (body.nextMeeting) L.push('## Next Meeting', body.nextMeeting, '');

  L.push('## Adjournment');
  L.push(
    `The meeting was adjourned${body.adjournment.time ? ` at ${body.adjournment.time}` : ''}.${
      body.adjournment.movedBy ? ` Motion to adjourn by ${body.adjournment.movedBy}` : ''
    }${body.adjournment.movedBy && body.adjournment.secondedBy ? `, seconded by ${body.adjournment.secondedBy}.` : body.adjournment.movedBy ? '.' : ''}`
  );

  return L.join('\n').trim() + '\n';
}

/** Empty template for manual minutes (AI disabled or failed). */
export function emptyMinutesDraft(params: {
  organizationName: string;
  meetingTitle: string;
  meetingType: string;
  date: string;
  location: string | null;
}): MinutesDraft {
  return {
    header: { ...params },
    callToOrder: { time: null, presidingName: null },
    attendance: { present: [], absent: [], excused: [], guests: [] },
    quorum: { required: 0, present: 0, met: false, statement: 'Quorum not yet recorded.' },
    approvalOfPriorMinutes: null,
    sections: [],
    motions: [],
    actionItems: [],
    executiveSessions: [],
    writtenConsentActions: [],
    nextMeeting: null,
    adjournment: { time: null },
  };
}
