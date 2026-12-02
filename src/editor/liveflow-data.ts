import type { Node as PMNode } from 'prosemirror-model';
import type { Sheet, Snapshot } from './liveflow-sync.js';
export type FlowSheet = Sheet;
export type FlowData = Snapshot;
export function initialFlow(): FlowData {
  return { version: 1, sheets: [{ name: 'Case', side: 'Aff', rows: Array.from({length: 30}, () => Array<string>(7).fill('')) }] };
}
export function readFlow(value: unknown): FlowData | null {
  if (typeof value !== 'string') return null;
  try {
    const data = JSON.parse(value) as FlowData;
    if (data?.version !== 1 || !Array.isArray(data.sheets) || !data.sheets.every(s => s && typeof s.name === 'string' && (s.side === 'Aff' || s.side === 'Neg') && Array.isArray(s.rows) && s.rows.every(r => Array.isArray(r) && r.length === 7 && r.every(v => typeof v === 'string')))) return null;
    return data;
  } catch { return null; }
}
export function markLiveFlowSpeech(doc: PMNode): PMNode {
  return doc.type.create({ ...doc.attrs, liveflow: JSON.stringify(initialFlow()) }, doc.content, doc.marks);
}
