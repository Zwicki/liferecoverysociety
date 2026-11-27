import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Pencil } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import { BOARD_ROLES, ROLE_LABELS, type BoardRole } from '../../shared/board/constants';
import type { BoardInvite, BoardMember } from '../../shared/board/types';
import { Alert, Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader, Spinner, useAction } from '../components/ui';

type Editable = { uid: string; displayName: string; role: BoardRole; isVotingMember: boolean; officerTitle: string; termStart: string; termEnd: string };

export const RosterPage: React.FC = () => {
  const { isChairOrAdmin, isOfficer, role: myRole } = useBoardSession();
  const members = useOrgCollection<BoardMember>('lrs_board_members');
  const [invites, setInvites] = useState<Array<BoardInvite & { id: string }>>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [edit, setEdit] = useState<Editable | null>(null);
  const [form, setForm] = useState({ email: '', displayName: '', role: 'board_member' as BoardRole, isVotingMember: true, officerTitle: '' });
  const act = useAction();

  const loadInvites = useCallback(async () => {
    if (!isOfficer) return;
    try {
      const r = await boardFetch<{ invites: Array<BoardInvite & { id: string }> }>('board-members');
      setInvites(r.invites);
    } catch {
      /* non-fatal */
    }
  }, [isOfficer]);
  useEffect(() => void loadInvites(), [loadInvites]);

  const roleOptions = BOARD_ROLES.filter((r) => r !== 'admin' || myRole === 'admin');
  const sorted = [...members.data].sort((a, b) => (a.status === b.status ? a.displayName.localeCompare(b.displayName) : a.status === 'active' ? -1 : 1));
  const seatedVoting = members.data.filter((m) => m.status === 'active' && m.isVotingMember).length;

  return (
    <div>
      <PageHeader
        title="Board Roster"
        subtitle={`${seatedVoting} seated voting director${seatedVoting === 1 ? '' : 's'}`}
        actions={isChairOrAdmin && <Button onClick={() => setInviteOpen(true)}><UserPlus className="w-4 h-4" /> Invite member</Button>}
      />
      {act.error && <div className="mb-3"><Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert></div>}
      {act.success && <div className="mb-3"><Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert></div>}
      <Card>
        {members.loading ? <Spinner /> : members.error ? <Alert kind="error">{members.error}</Alert> : sorted.length === 0 ? <EmptyState title="No members yet." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-400 text-left">
                <tr><th className="py-2 pr-3">Name</th><th className="pr-3">Role</th><th className="pr-3">Voting</th><th className="pr-3">Term</th><th className="pr-3">Status</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sorted.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3"><div className="text-white font-medium">{m.displayName}</div><div className="text-xs text-slate-500">{m.email}</div></td>
                    <td className="pr-3">{ROLE_LABELS[m.role]}{m.officerTitle ? <div className="text-xs text-slate-500">{m.officerTitle}</div> : null}</td>
                    <td className="pr-3">{m.isVotingMember ? <Badge color="green">Voting</Badge> : <Badge>Non-voting</Badge>}</td>
                    <td className="pr-3 text-xs text-slate-400">{m.termStart || '—'} → {m.termEnd || '—'}</td>
                    <td className="pr-3">{m.status === 'active' ? <Badge color="green">Active</Badge> : <Badge color="slate">Inactive</Badge>}</td>
                    <td className="text-right">
                      {isChairOrAdmin && (m.role !== 'admin' || myRole === 'admin') && (
                        <Button size="sm" variant="ghost" onClick={() => setEdit({ uid: m.uid, displayName: m.displayName, role: m.role, isVotingMember: m.isVotingMember, officerTitle: m.officerTitle || '', termStart: m.termStart || '', termEnd: m.termEnd || '' })}>
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {isOfficer && invites.length > 0 && (
        <Card title="Pending invitations" className="mt-4">
          <ul className="divide-y divide-slate-800">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between py-2 text-sm">
                <div><span className="text-white">{i.displayName}</span> <span className="text-slate-500">{i.email}</span> · {ROLE_LABELS[i.role]} · expires {fmtDate(i.expiresAt as string)}</div>
                {isChairOrAdmin && (
                  <Button size="sm" variant="ghost" onClick={() => act.run(async () => { await boardFetch('board-members?action=revoke-invite', { body: { email: i.email } }); await loadInvites(); }, 'Invitation revoked.')}>Revoke</Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Modal open={inviteOpen} title="Invite a board member" onClose={() => setInviteOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            const r = await boardFetch<{ emailed: boolean }>('board-members?action=invite', { body: { ...form } });
            setInviteOpen(false);
            setForm({ email: '', displayName: '', role: 'board_member', isVotingMember: true, officerTitle: '' });
            await loadInvites();
            if (!r.emailed) act.setSuccess(`Invitation created. Email delivery is not configured yet, so tell ${form.email} to sign in at liferecoverysociety.org/board with that email address.`);
          }, 'Invitation sent.');
        }}>
          <Field label="Full name"><input className={inputCls} required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
          <Field label="Email (they must sign in with this address)"><input className={inputCls} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Role">
            <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as BoardRole })}>
              {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </Field>
          <Field label="Officer title (optional)" hint="e.g. Treasurer, Vice Chair — display only"><input className={inputCls} value={form.officerTitle} onChange={(e) => setForm({ ...form, officerTitle: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.isVotingMember} onChange={(e) => setForm({ ...form, isVotingMember: e.target.checked })} /> Voting director</label>
          <Button type="submit" loading={act.busy}>Send invitation</Button>
        </form>
      </Modal>

      <Modal open={Boolean(edit)} title="Edit member" onClose={() => setEdit(null)}>
        {edit && (
          <div className="space-y-3">
            <Field label="Display name"><input className={inputCls} value={edit.displayName} onChange={(e) => setEdit({ ...edit, displayName: e.target.value })} /></Field>
            <Field label="Role">
              <select className={inputCls} value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as BoardRole })}>
                {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </Field>
            <Field label="Officer title"><input className={inputCls} value={edit.officerTitle} onChange={(e) => setEdit({ ...edit, officerTitle: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Term start"><input type="date" className={inputCls} value={edit.termStart} onChange={(e) => setEdit({ ...edit, termStart: e.target.value })} /></Field>
              <Field label="Term end"><input type="date" className={inputCls} value={edit.termEnd} onChange={(e) => setEdit({ ...edit, termEnd: e.target.value })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={edit.isVotingMember} onChange={(e) => setEdit({ ...edit, isVotingMember: e.target.checked })} /> Voting director</label>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-members?action=update', { method: 'PATCH', body: { ...edit } }); setEdit(null); }, 'Member updated.')}>Save</Button>
              <Button variant="danger" loading={act.busy} onClick={() => { if (confirm('Deactivate this member? They will lose portal access.')) void act.run(async () => { await boardFetch('board-members?action=deactivate', { body: { uid: edit.uid } }); setEdit(null); }, 'Member deactivated.'); }}>Deactivate</Button>
              <Button variant="secondary" loading={act.busy} onClick={() => act.run(async () => { await boardFetch('board-members?action=reactivate', { body: { uid: edit.uid } }); setEdit(null); }, 'Member reactivated.')}>Reactivate</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
