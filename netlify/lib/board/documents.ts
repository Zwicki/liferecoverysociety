import { sha256Hex } from '../../../src/shared/board/hash';
import { addMonthsIso, todayIso } from '../../../src/shared/board/validate';
import type { BoardDocument, BoardDocumentSuggestion } from '../../../src/shared/board/types';
import { boardDoc, Timestamp, touchFields, type Transaction } from './firebaseAdmin';
import { conflict } from './http';

/**
 * Stage writes that adopt a document version (caller must have already READ the doc and version).
 * Supersedes the previously adopted version and schedules the next review.
 */
export function stageAdoptVersion(
  tx: Transaction,
  params: {
    documentId: string;
    doc: BoardDocument;
    versionId: string;
    versionNumber: number;
    adoptedByMotionId: string | null;
    adoptedAtIso?: string;
    effectiveDate?: string;
    actorUid: string;
  }
) {
  const adoptedAt = params.adoptedAtIso ? Timestamp.fromDate(new Date(params.adoptedAtIso)) : Timestamp.now();
  const adoptedDate = (params.adoptedAtIso || new Date().toISOString()).slice(0, 10);
  const cadence = params.doc.reviewCadenceMonths || 12;

  tx.update(boardDoc('lrs_board_document_versions', params.versionId), {
    status: 'adopted',
    adoptedByMotionId: params.adoptedByMotionId,
    adoptedAt,
    ...(params.effectiveDate ? { effectiveDate: params.effectiveDate } : {}),
    ...touchFields(params.actorUid),
  });

  if (params.doc.currentVersionId && params.doc.currentVersionId !== params.versionId) {
    tx.update(boardDoc('lrs_board_document_versions', params.doc.currentVersionId), {
      status: 'superseded',
      ...touchFields(params.actorUid),
    });
  }

  tx.update(boardDoc('lrs_board_documents', params.documentId), {
    status: 'adopted',
    currentVersionId: params.versionId,
    currentVersionNumber: params.versionNumber,
    workingVersionId: params.doc.workingVersionId === params.versionId ? null : params.doc.workingVersionId,
    adoptedAt,
    nextReviewDue: addMonthsIso(adoptedDate > todayIso() ? adoptedDate : todayIso(), cadence),
    ...touchFields(params.actorUid),
  });
}

/**
 * Apply accepted suggestions to a body. Suggestions are applied from the end of the
 * document backwards so offsets stay valid. Overlapping suggestions are rejected.
 */
export function applySuggestionsToBody(body: string, suggestions: BoardDocumentSuggestion[]): string {
  const sorted = [...suggestions].sort((a, b) => b.startOffset - a.startOffset);
  let lastStart = Number.POSITIVE_INFINITY;
  let out = body;
  for (const s of sorted) {
    if (s.endOffset > lastStart) throw conflict('Two of the selected suggestions overlap. Apply them one at a time.');
    if (body.slice(s.startOffset, s.endOffset) !== s.anchorText) {
      throw conflict(`A suggestion no longer matches the document text ("${s.anchorText.slice(0, 40)}…").`);
    }
    out = out.slice(0, s.startOffset) + s.suggestedText + out.slice(s.endOffset);
    lastStart = s.startOffset;
  }
  return out;
}

export async function bodyHash(body: string): Promise<string> {
  return sha256Hex(body);
}

export function attestationText(params: { memberName: string; title: string; versionNumber: number; sha: string }): string {
  return `I, ${params.memberName}, attest that I have read "${params.title}" (version ${params.versionNumber}, fingerprint ${params.sha.slice(0, 12)}) and agree to comply with it.`;
}
