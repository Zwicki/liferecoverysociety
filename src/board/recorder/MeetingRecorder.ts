/**
 * Crash-safe meeting recorder.
 * - MediaRecorder (webm/opus; mp4 fallback for Safari) with 10s timeslices
 * - Every chunk is persisted to IndexedDB immediately so a crash / closed tab loses nothing
 * - On stop, chunks are assembled into one file per "run" and uploaded directly to Firebase Storage
 *   via a short-lived signed URL; IndexedDB is cleared ONLY after the server confirms the upload.
 */
import { boardFetch } from '../api';

const DB_NAME = 'lrs-board-recorder';
const STORE = 'chunks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: Blob | { contentType: string; startedAt: number }): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbEntries(prefix: string): Promise<Array<[string, unknown]>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out: Array<[string, unknown]> = [];
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(out);
      if (String(c.key).startsWith(prefix)) out.push([String(c.key), c.value]);
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbDeletePrefix(prefix: string): Promise<void> {
  const entries = await idbEntries(prefix);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    for (const [k] of entries) tx.objectStore(STORE).delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function pickMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const c of candidates) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c;
  return '';
}

function putWithProgress(url: string, blob: Blob, contentType: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}). Check your connection and retry.`)));
    xhr.onerror = () => reject(new Error('Upload failed (network error). Your recording is saved on this device; retry when online.'));
    xhr.send(blob);
  });
}

/** Upload a finished run (from IndexedDB) and confirm it with the server. */
export async function uploadRun(meetingId: string, runIndex: number, onProgress?: (pct: number) => void): Promise<void> {
  const prefix = `${meetingId}:${runIndex}:`;
  const entries = await idbEntries(prefix);
  const metaEntry = entries.find(([k]) => k.endsWith(':meta'));
  const meta = (metaEntry?.[1] as { contentType: string; startedAt: number }) || { contentType: 'audio/webm', startedAt: Date.now() };
  const chunks = entries
    .filter(([k]) => !k.endsWith(':meta'))
    .sort((a, b) => Number(a[0].split(':')[2]) - Number(b[0].split(':')[2]))
    .map(([, v]) => v as Blob);
  if (!chunks.length) throw new Error('No audio found for this recording segment.');
  const baseType = meta.contentType.split(';')[0] || 'audio/webm';
  const blob = new Blob(chunks, { type: baseType });
  const { url } = await boardFetch<{ url: string }>('board-recording?action=upload-url', {
    body: { meetingId, runIndex, contentType: baseType, sizeBytes: blob.size },
  });
  await putWithProgress(url, blob, baseType, onProgress);
  await boardFetch('board-recording?action=finish-run', {
    body: { meetingId, runIndex, durationSec: Math.max(1, Math.round((Date.now() - meta.startedAt) / 1000)) },
  });
  await idbDeletePrefix(prefix);
}

/** Find runs for a meeting that were recorded on this device but never uploaded. */
export async function findUnsentRuns(meetingId: string): Promise<number[]> {
  const entries = await idbEntries(`${meetingId}:`);
  return [...new Set(entries.map(([k]) => Number(k.split(':')[1])))].sort((a, b) => a - b);
}

export class MeetingRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private seq = 0;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  meetingId = '';
  runIndex = -1;
  startedAt = 0;

  async start(meetingId: string, runIndex: number): Promise<void> {
    const mimeType = pickMimeType();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
    this.meetingId = meetingId;
    this.runIndex = runIndex;
    this.seq = 0;
    this.startedAt = Date.now();
    await idbPut(`${meetingId}:${runIndex}:meta`, { contentType: this.recorder.mimeType || mimeType || 'audio/webm', startedAt: this.startedAt });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) void idbPut(`${meetingId}:${runIndex}:${String(this.seq++).padStart(6, '0')}`, e.data);
    };
    this.recorder.start(10000);
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      this.wakeLock = (await nav.wakeLock?.request('screen')) || null;
    } catch {
      this.wakeLock = null;
    }
    try {
      this.audioCtx = new AudioContext();
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);
    } catch {
      this.analyser = null;
    }
  }

  /** 0–100 input level for a VU meter. */
  level(): number {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
    return Math.min(100, Math.round((peak / 128) * 140));
  }

  get isRecording(): boolean {
    return this.recorder?.state === 'recording';
  }

  /** Stop and flush the final chunk to IndexedDB. */
  async stop(): Promise<void> {
    const rec = this.recorder;
    if (!rec) return;
    await new Promise<void>((resolve) => {
      rec.onstop = () => setTimeout(resolve, 300); // allow final ondataavailable write
      if (rec.state !== 'inactive') rec.stop();
      else resolve();
    });
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.wakeLock?.release().catch(() => undefined);
    await this.audioCtx?.close().catch(() => undefined);
    this.recorder = null;
    this.stream = null;
    this.analyser = null;
  }
}
