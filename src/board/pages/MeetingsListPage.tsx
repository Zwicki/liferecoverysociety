import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import { MEETING_TYPES, type MeetingType } from '../../shared/board/constants';
import type { BoardMeeting } from '../../shared/board/types';
import { Alert, Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader, Spinner, useAction } from '../components/ui';

export const MEETING_STATUS: Record<BoardMeeting['status'], { label: string; color: 'green' | 'amber' | 'blue' | 'slate' | 'red' | 'purple' }> = {
  scheduled: { label: 'Scheduled', color: 'blue' },
  in_progress: { label: 'In progress', color: 'red' },
  adjourned: { label: 'Adjourned', color: 'slate' },
  minutes_draft: { label: 'Minutes drafting', color: 'amber' },
  minutes_in_review: { label: 'Minutes in review', color: 'purple' },
  minutes_approved: { label: 'Minutes approved', color: 'green' },
  cancelled: { label: 'Cancelled', color: 'slate' },
};

export const MeetingsListPage: React.FC = () => {
  const { isOfficer } = useBoardSession();
  const meetings = useOrgCollection<BoardMeeting>('lrs_board_meetings', { order: ['scheduledStart', 'desc'], limit: 100 });
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const act = useAction();
  const [form, setForm] = useState({ title: 'Regular Board Meeting', meetingType: 'regular' as MeetingType, scheduledStart: '', location: '', isVirtual: false, videoLink: '', recordingEnabled: true });

  return (
    <div>
      <PageHeader title="Meetings" subtitle="Agendas, attendance, recording, minutes, and approvals." actions={isOfficer && <Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" /> Schedule meeting</Button>} />
      <Card>
        {meetings.loading ? <Spinner /> : meetings.error ? <Alert kind="error">{meetings.error}</Alert> : meetings.data.length === 0 ? <EmptyState title="No meetings yet." /> : (
          <ul className="divide-y divide-slate-800">
            {meetings.data.map((m) => (
              <li key={m.id}>
                <Link to={`/board/meetings/${m.id}`} className="flex items-center justify-between gap-3 py-3 px-2 rounded-lg hover:bg-slate-800/40">
                  <div>
                    <div className="text-white font-medium">{m.title}</div>
                    <div className="text-xs text-slate-500">{fmtDate(m.scheduledStart as string, true)} · {m.meetingType}{m.isVirtual ? ' · virtual' : ''}</div>
                  </div>
                  <Badge color={MEETING_STATUS[m.status].color}>{MEETING_STATUS[m.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Modal open={open} title="Schedule a meeting" onClose={() => setOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            const r = await boardFetch<{ meetingId: string }>('board-meetings?action=create', { body: { ...form, scheduledStart: new Date(form.scheduledStart).toISOString() } });
            setOpen(false);
            nav(`/board/meetings/${r.meetingId}`);
          });
        }}>
          {act.error && <Alert kind="error">{act.error}</Alert>}
          <Field label="Title"><input className={inputCls} required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select className={inputCls} value={form.meetingType} onChange={(e) => setForm({ ...form, meetingType: e.target.value as MeetingType })}>
                {MEETING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Date & time"><input type="datetime-local" required className={inputCls} value={form.scheduledStart} onChange={(e) => setForm({ ...form, scheduledStart: e.target.value })} /></Field>
          </div>
          <Field label="Location"><input className={inputCls} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.isVirtual} onChange={(e) => setForm({ ...form, isVirtual: e.target.checked })} /> Virtual / hybrid attendance</label>
          {form.isVirtual && <Field label="Video link"><input className={inputCls} value={form.videoLink} onChange={(e) => setForm({ ...form, videoLink: e.target.value })} /></Field>}
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.recordingEnabled} onChange={(e) => setForm({ ...form, recordingEnabled: e.target.checked })} /> Record this meeting for AI-assisted minutes</label>
          <Button type="submit" loading={act.busy}>Create meeting</Button>
        </form>
      </Modal>
    </div>
  );
};
