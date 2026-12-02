/** Wire operations carry expected values, so stale edits cannot overwrite newer ones. */
export type Sheet = { id?: string; name: string; side: 'Aff' | 'Neg'; rows: string[][] };
export type Snapshot = { version: 1; revision?: number; sheets: Sheet[] };
export type Edit =
  | { kind: 'add'; sheet: Sheet }
  | { kind: 'delete'; before: Sheet }
  | { kind: 'rename'; id: string; before: string; after: string }
  | { kind: 'cell'; id: string; row: number; col: number; before: string; after: string }
  | { kind: 'append'; id: string; length: number; rows: string[][] };
export type Request = { uid: string; epoch?: number; revision?: number; edits?: Edit[] };
export type Reply = { epoch?: number; data: Snapshot | null; error?: string };
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function diff(before: Sheet[], after: Sheet[]): Edit[] {
  const edits: Edit[] = [];
  for (const old of before) {
    const next = after.find(s => s.id === old.id);
    if (!next) { edits.push({kind:'delete', before:old}); continue; }
    const id = old.id!;
    if (old.name !== next.name) edits.push({kind:'rename',id,before:old.name,after:next.name});
    old.rows.forEach((row,r) => row.forEach((value,c) => {
      const changed = next.rows[r]?.[c];
      if (changed !== undefined && changed !== value) edits.push({kind:'cell',id,row:r,col:c,before:value,after:changed});
    }));
    if (next.rows.length > old.rows.length) edits.push({kind:'append',id,length:old.rows.length,rows:next.rows.slice(old.rows.length)});
  }
  for (const sheet of after) if (!before.some(s => s.id === sheet.id)) edits.push({kind:'add',sheet});
  return clone(edits);
}
export function applyEdits(data: Snapshot, edits: Edit[]): Snapshot | null {
  const next = clone(data);
  for (const edit of edits) {
    if (edit.kind === 'add') {
      if (!edit.sheet.id || next.sheets.some(s => s.id === edit.sheet.id)) return null;
      next.sheets.push(clone(edit.sheet)); continue;
    }
    const id = edit.kind === 'delete' ? edit.before.id : edit.id;
    const index = next.sheets.findIndex(s => s.id === id);
    const sheet = next.sheets[index]; if (!sheet) return null;
    switch (edit.kind) {
      case 'delete': if (!equal(sheet,edit.before)) return null; next.sheets.splice(index,1); break;
      case 'rename': if (sheet.name !== edit.before) return null; sheet.name = edit.after; break;
      case 'cell': { const row = sheet.rows[edit.row]; if (!row || row[edit.col] !== edit.before) return null; row[edit.col] = edit.after; break; }
      case 'append': if (sheet.rows.length !== edit.length) return null; sheet.rows.push(...clone(edit.rows)); break;
    }
  }
  next.revision = (data.revision ?? 0) + 1;
  return next;
}
