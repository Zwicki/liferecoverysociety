import type { BoardMember, NotificationType } from '../../../src/shared/board/types';
import { boardBatch, boardCollection, newAuditFields } from './firebaseAdmin';
import { publicBaseUrl } from './http';

export interface NotifyRecipient {
  uid: string;
  email?: string;
  wantsEmail?: boolean;
}

export interface NotifyPayload {
  type: NotificationType;
  title: string;
  /** Short, content-free description. NEVER include minutes, transcript, or policy text. */
  body: string;
  /** In-app path beginning with /board */
  link: string;
}

export function recipientsFromMembers(members: Array<Pick<BoardMember, 'uid' | 'email' | 'notificationPrefs'>>): NotifyRecipient[] {
  return members.map((m) => ({ uid: m.uid, email: m.email, wantsEmail: m.notificationPrefs?.email !== false }));
}

/** Load active members of an org (optionally filtered). */
export async function activeMembers(orgId: string): Promise<BoardMember[]> {
  const snap = await boardCollection('lrs_board_members')
    .where('organizationId', '==', orgId)
    .where('status', '==', 'active')
    .get();
  return snap.docs.map((d) => d.data() as BoardMember);
}

async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.BOARD_EMAIL_FROM;
  if (!key || !from) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Send a single link-only email (e.g., invitations to people without an account yet). Never throws. */
export async function sendLinkEmail(to: string, subject: string, text: string): Promise<boolean> {
  return sendEmail(to, subject, `${text}\n\n— Life Recovery Society Board Portal`);
}

/**
 * Create in-app notifications and send link-only emails. Never throws.
 */
export async function notify(orgId: string, recipients: NotifyRecipient[], payload: NotifyPayload, actorUid = 'system'): Promise<void> {
  if (recipients.length === 0) return;
  const unique = new Map(recipients.map((r) => [r.uid, r]));
  const emailConfigured = Boolean(process.env.RESEND_API_KEY && process.env.BOARD_EMAIL_FROM);
  const created: Array<{ ref: FirebaseFirestore.DocumentReference; r: NotifyRecipient }> = [];
  try {
    const batch = boardBatch();
    for (const r of unique.values()) {
      const ref = boardCollection('lrs_board_notifications').doc();
      batch.set(ref, {
        ...newAuditFields(orgId, actorUid),
        recipientUid: r.uid,
        type: payload.type,
        title: payload.title.slice(0, 200),
        body: payload.body.slice(0, 500),
        link: payload.link.startsWith('/board') ? payload.link : '/board',
        readAt: null,
        emailStatus: emailConfigured && r.email && r.wantsEmail !== false ? 'queued' : 'skipped',
      });
      created.push({ ref, r });
    }
    await batch.commit();
  } catch (err) {
    console.error('[board] notification write failed:', err instanceof Error ? err.message : err);
    return;
  }

  if (!emailConfigured) return;
  const base = publicBaseUrl();
  await Promise.all(
    created.map(async ({ ref, r }) => {
      if (!r.email || r.wantsEmail === false) return;
      const ok = await sendEmail(
        r.email,
        `[Board Portal] ${payload.title}`,
        `${payload.title}\n\n${payload.body}\n\nOpen the board portal to view it:\n${base}${payload.link}\n\n— Life Recovery Society Board Portal\n(This email intentionally contains no meeting or document content.)`
      );
      try {
        await ref.update({ emailStatus: ok ? 'sent' : 'failed' });
      } catch {
        /* ignore */
      }
    })
  );
}
