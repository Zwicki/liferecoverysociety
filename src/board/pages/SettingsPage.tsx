import React, { useEffect, useState } from 'react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import type { GovernanceSettings, SensitiveTermEntry } from '../../shared/board/types';
import { Alert, Button, Card, Field, inputCls, PageHeader, useAction } from '../components/ui';

export const SettingsPage: React.FC = () => {
  const { session, isChairOrAdmin, isOfficer, refresh } = useBoardSession();
  const [gov, setGov] = useState<GovernanceSettings | null>(session?.org?.governance || null);
  const [aiEnabled, setAiEnabled] = useState(session?.org?.ai.enabled ?? true);
  const [txEnabled, setTxEnabled] = useState(session?.org?.transcription.enabled ?? true);
  const [terms, setTerms] = useState<SensitiveTermEntry[]>([]);
  const [newTerm, setNewTerm] = useState({ term: '', replacement: '[RESIDENT]' });
  const [emailPref, setEmailPref] = useState(session?.member?.notificationPrefs?.email !== false);
  const act = useAction();

  useEffect(() => setGov(session?.org?.governance || null), [session?.org?.governance]);
  useEffect(() => {
    if (!isOfficer) return;
    boardFetch<{ terms: SensitiveTermEntry[] }>('board-org?action=sensitive-terms').then((r) => setTerms(r.terms)).catch(() => undefined);
  }, [isOfficer]);

  if (!gov) return <Alert kind="info">The board organization is not set up yet.</Alert>;
  const set = <K extends keyof GovernanceSettings>(k: K, v: GovernanceSettings[K]) => setGov({ ...gov, [k]: v });
  const disabled = !isChairOrAdmin;
  const Toggle = ({ k, label, hint }: { k: keyof GovernanceSettings; label: string; hint?: string }) => (
    <label className="flex items-start gap-2 text-sm text-slate-300">
      <input type="checkbox" disabled={disabled} className="mt-1" checked={Boolean(gov[k])} onChange={(e) => set(k, e.target.checked as never)} />
      <span>{label}{hint && <span className="block text-[11px] text-slate-500">{hint}</span>}</span>
    </label>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" subtitle="Governance rules, AI features, privacy safeguards, and your notification preferences." />
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}

      {session?.member && (
        <Card title="My notifications">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={emailPref} onChange={(e) => setEmailPref(e.target.checked)} /> Email me a link when something needs my attention (emails never contain document or minutes content)
          </label>
          <Button size="sm" className="mt-3" loading={act.busy} onClick={() => act.run(() => boardFetch('board-members?action=self-prefs', { method: 'PATCH', body: { emailNotifications: emailPref } }), 'Preference saved.')}>Save</Button>
        </Card>
      )}

      <Card title="Voting & quorum rules">
        <Alert kind="warning">These defaults are flagged for legal review (ORC Chapter 1702, ORC 1306 electronic signatures, and your bylaws). Change them only to match counsel's advice.</Alert>
        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          <Field label="Quorum rule">
            <select disabled={disabled} className={inputCls} value={gov.quorumRule.type} onChange={(e) => set('quorumRule', { type: e.target.value as GovernanceSettings['quorumRule']['type'], value: gov.quorumRule.value ?? (e.target.value === 'percent_of_seated' ? 51 : 3) })}>
              <option value="majority_of_seated">Majority of seated voting directors</option>
              <option value="percent_of_seated">Percent of seated voting directors</option>
              <option value="fixed_number">Fixed number of directors</option>
            </select>
          </Field>
          {gov.quorumRule.type !== 'majority_of_seated' && (
            <Field label={gov.quorumRule.type === 'percent_of_seated' ? 'Percent' : 'Number of directors'}>
              <input type="number" disabled={disabled} className={inputCls} value={gov.quorumRule.value ?? 1} onChange={(e) => set('quorumRule', { ...gov.quorumRule, value: Number(e.target.value) })} />
            </Field>
          )}
          <Field label="Vote needed to pass a motion">
            <select disabled={disabled} className={inputCls} value={gov.motionPassRule} onChange={(e) => set('motionPassRule', e.target.value as GovernanceSettings['motionPassRule'])}>
              <option value="majority_of_present_voting">Majority of voting directors present</option>
              <option value="majority_of_votes_cast">Majority of votes cast (abstentions ignored)</option>
              <option value="two_thirds_of_present_voting">Two-thirds of voting directors present</option>
            </select>
          </Field>
          <Field label="Minutes review window (days)"><input type="number" min={1} disabled={disabled} className={inputCls} value={gov.minutesReviewWindowDays} onChange={(e) => set('minutesReviewWindowDays', Number(e.target.value))} /></Field>
          <Field label="Written consent window (days)"><input type="number" min={1} disabled={disabled} className={inputCls} value={gov.writtenConsentWindowDays} onChange={(e) => set('writtenConsentWindowDays', Number(e.target.value))} /></Field>
          <Field label="Default policy review cadence (months)"><input type="number" min={1} disabled={disabled} className={inputCls} value={gov.policyReviewCadenceMonths} onChange={(e) => set('policyReviewCadenceMonths', Number(e.target.value))} /></Field>
          <Field label="Delete raw audio this many days after minutes are approved"><input type="number" min={0} disabled={disabled} className={inputCls} value={gov.audioRetentionDaysAfterApproval} onChange={(e) => set('audioRetentionDaysAfterApproval', Number(e.target.value))} /></Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <Toggle k="recusedCountTowardQuorum" label="Recused directors count toward quorum" />
          <Toggle k="abstentionsCountAsPresent" label="Abstentions count as present (in the vote denominator)" />
          <Toggle k="allowRemoteAttendance" label="Allow remote attendance (video/phone)" />
          <Toggle k="allowElectronicInMeetingVoting" label="Allow electronic ballots during meetings" />
          <Toggle k="allowBetweenMeetingVoting" label="Allow between-meeting actions" />
          <Toggle k="betweenMeetingRequiresUnanimousWrittenConsent" label="Between-meeting actions require UNANIMOUS written consent" />
          <Toggle k="showRunningTally" label="Show running vote tally before a vote closes" />
          <Toggle k="secondRequiredByDefault" label="Motions require a second by default" />
          <Toggle k="publishRequiresMotion" label="Publishing to the transparency page requires a passed motion" />
        </div>
        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          <Field label="Legal review status">
            <select disabled={disabled} className={inputCls} value={gov.legalReviewStatus} onChange={(e) => set('legalReviewStatus', e.target.value as 'pending' | 'approved')}>
              <option value="pending">Pending counsel review</option>
              <option value="approved">Approved by counsel</option>
            </select>
          </Field>
          <Field label="Legal review notes"><input disabled={disabled} className={inputCls} value={gov.legalReviewNotes || ''} onChange={(e) => set('legalReviewNotes', e.target.value)} /></Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" disabled={disabled} checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} /> Enable AI drafting (minutes, policy suggestions)</label>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" disabled={disabled} checked={txEnabled} onChange={(e) => setTxEnabled(e.target.checked)} /> Enable meeting transcription</label>
        </div>
        {isChairOrAdmin && (
          <Button className="mt-4" loading={act.busy} onClick={() => act.run(async () => {
            await boardFetch('board-org?action=settings', { method: 'PATCH', body: { governance: gov, aiEnabled, transcriptionEnabled: txEnabled } });
            await refresh();
          }, 'Settings saved.')}>Save rules</Button>
        )}
      </Card>

      {isOfficer && (
        <Card title={`Sensitive terms for automatic redaction (${terms.length})`}>
          <p className="text-xs text-slate-400 mb-3">Names of residents or other private terms. They are replaced in transcripts before any AI processing. Only officers can see this list; it is never logged.</p>
          <div className="flex flex-wrap gap-2 mb-3">
            <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Term (e.g. a resident's first name)" value={newTerm.term} onChange={(e) => setNewTerm({ ...newTerm, term: e.target.value })} />
            <input className={`${inputCls} w-40`} placeholder="Replacement" value={newTerm.replacement} onChange={(e) => setNewTerm({ ...newTerm, replacement: e.target.value })} />
            <Button loading={act.busy} disabled={!newTerm.term.trim()} onClick={() => act.run(async () => {
              await boardFetch('board-org?action=sensitive-terms', { method: 'PATCH', body: { add: [newTerm] } });
              setTerms([...terms, { ...newTerm, caseSensitive: false }]);
              setNewTerm({ term: '', replacement: '[RESIDENT]' });
            })}>Add</Button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {terms.map((t) => (
              <li key={t.term} className="flex items-center gap-1 text-xs bg-slate-950 border border-slate-800 rounded px-2 py-1">
                <span className="text-slate-300">{t.term}</span><span className="text-slate-600">→ {t.replacement}</span>
                <button className="text-red-400 ml-1" onClick={() => act.run(async () => {
                  await boardFetch('board-org?action=sensitive-terms', { method: 'PATCH', body: { remove: [t.term] } });
                  setTerms(terms.filter((x) => x.term !== t.term));
                })} aria-label={`Remove ${t.term}`}>×</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {isChairOrAdmin && (
        <Card title="Legal hold">
          <p className="text-xs text-slate-400 mb-3">While on, NO meeting audio will be automatically deleted (use if there is litigation, an investigation, or a records request).</p>
          <Button variant={session?.org?.legalHold ? 'danger' : 'secondary'} loading={act.busy} onClick={() => act.run(async () => {
            await boardFetch('board-org?action=legal-hold', { method: 'PATCH', body: { legalHold: !session?.org?.legalHold } });
            await refresh();
          }, 'Legal hold updated.')}>{session?.org?.legalHold ? 'Release organization-wide legal hold' : 'Place organization-wide legal hold'}</Button>
        </Card>
      )}
    </div>
  );
};
