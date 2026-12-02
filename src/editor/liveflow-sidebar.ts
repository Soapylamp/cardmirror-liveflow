import { getSpeechDocResolver } from './speech-doc-registry.js';
import { readFlow, type FlowSheet as Sheet } from './liveflow-data.js';
import { applyEdits, clone, diff, type Request, type Reply, type Snapshot } from './liveflow-sync.js';
const bridge = (window as unknown as { liveflowBridge: { request(request: Request): Promise<Reply>; listen(handler: (message: {request: Request; epoch: number}) => Reply): void; lock(): Promise<boolean>; unlock(): Promise<void>; onFlush(handler: (locked: boolean) => Promise<boolean>): void } }).liveflowBridge;
import { openDocMenu, closeDocMenu } from './doc-menu-ui.js';
/** Window-local debate sheets; no document transactions or file IO. */
const speeches = ['1AC', '1NC', '2AC', 'Block', '1AR', '2NR', '2AR'] as const;
const aff = new Set(['1AC', '2AC', '1AR', '2AR']);
const emptyRow = () => speeches.map(() => '');

/** Freeze flow input in all participating windows and drain acknowledged edits
 * before a manual save or close. Nested save/close calls are reference counted
 * by the main process. Browser callers remain unaffected. */
export async function withLiveFlowBarrier<T>(work: () => Promise<T>): Promise<T> {
  if (!bridge) return work();
  if (!(await bridge.lock())) throw new Error('Flow edits could not be synchronized. Resolve any flow conflict and retry.');
  try { return await work(); } finally { await bridge.unlock(); }
}

export function installLiveFlowSidebar(): void {
  const status = document.getElementById('status-bar');
  if (!status || document.getElementById('liveflow-toggle')) return;
  const button = (label: string, action: () => void) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', action); return b;
  };
  const toggle = button('▥ Flow', () => setOpen(panel.hidden));
  toggle.id = 'liveflow-toggle'; toggle.className = 'status-bar-btn';
  toggle.setAttribute('aria-controls', 'liveflow-sidebar');
  toggle.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('aside'); panel.id = 'liveflow-sidebar';
  panel.setAttribute('aria-label', 'Debate flow'); panel.hidden = true;
  let sheets: Sheet[] = [];
  let ownerUid: string | null = null;
  let epoch: number | undefined;
  let baseline: Sheet[] = [];
  let revision = 0;
  let busy = false;
  let queued = false;
  let available = false;
  let recoveryCount = 0;
  let locked = false;
  toggle.disabled = true;
  toggle.title = 'Open and designate a native LiveFlow Speech Document';
  bridge.listen(({request, epoch: requestEpoch}) => {
    const resolver = getSpeechDocResolver();
    const owner = resolver.getSpeechView();
    if (!owner || resolver.getSpeechUid() !== request.uid) return {data:null,error:'Speech Document changed'};
    const data = readFlow(owner.state.doc.attrs.liveflow);
    if (!data) return {data:null};
    let changed = false;
    for (const sheet of data.sheets) if (!sheet.id) { sheet.id = crypto.randomUUID(); changed = true; }
    let next: Snapshot = data;
    if (request.edits?.length) {
      const applied = (request.revision ?? 0) > (data.revision ?? 0) ? null : applyEdits(data, request.edits);
      if (!applied) return {data,epoch:requestEpoch,error:'Concurrent flow edit conflict'};
      next = applied; changed = true;
    }
    if (changed) owner.dispatch(owner.state.tr.setDocAttribute('liveflow', JSON.stringify(next)).setMeta('addToHistory', false));
    return {data:next,epoch:requestEpoch};
  });
  function persist() {
    queued = true;
    void syncOwner();
  }
  let active = 0, zoom = 100, selectedCol = 0;
  type Cell = { r: number; c: number };
  let anchor: Cell | null = null;
  let rangeEnd: Cell | null = null;
  let selected = new Set<string>();
  let drag: { start: Cell; x: number; y: number; moved: boolean } | null = null;
  const key = (r: number, c: number) => `${r}:${c}`;
  function paintSelection() {
    for (const row of rows.rows) for (const cell of row.cells)
      cell.classList.toggle('lf-selected', selected.has(key(row.sectionRowIndex, cell.cellIndex)));
  }
  function selectRange(start: Cell, end: Cell) {
    rangeEnd = end; selected = new Set();
    for (let r = Math.min(start.r, end.r); r <= Math.max(start.r, end.r); r++)
      for (let c = Math.min(start.c, end.c); c <= Math.max(start.c, end.c); c++) selected.add(key(r, c));
    paintSelection();
  }
  const toolbar = document.createElement('div'); toolbar.className = 'liveflow-toolbar';
  const tabs = document.createElement('div'); tabs.className = 'liveflow-tabs';
  function group(label: string, ...controls: HTMLElement[]) {
    const g = document.createElement('div'); g.className = 'lf-ribbon-group ribbon-section';
    g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    for (const control of controls) if (control instanceof HTMLButtonElement) control.classList.add('ribbon-doc-menu-btn');
    g.append(...controls); toolbar.append(g);
  }
  const zoomLabel = document.createElement('span'); zoomLabel.textContent = '100%';
  function changeZoom(delta: number) {
    zoom = Math.max(60, Math.min(150, zoom + delta));
    zoomLabel.textContent = `${zoom}%`;
    panel.style.setProperty('--lf-scale', String(zoom / 100)); resizeFields();
  }
  const quantity = document.createElement('input'); quantity.type = 'text'; quantity.inputMode = 'numeric'; quantity.autocomplete = 'off'; quantity.spellcheck = false; quantity.className = 'ribbon-font-size-input'; quantity.value = '1'; quantity.setAttribute('aria-label', 'Number of sheets to add');
  const quantityControl = document.createElement('div'); quantityControl.className = 'ribbon-color-control ribbon-font-size-control';
  function icon(name: string) { const span = document.createElement('span'); span.className = `pmd-icon pmd-icon-${name}`; span.setAttribute('aria-hidden', 'true'); return span; }
  const quantityPicker = button('', () => {
    openDocMenu(quantityPicker, null, [{title: '', items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => ({label: String(n), run: () => {}}))}], {
      runWithoutView: true, restoreFocus: true, onSelect: item => { quantity.value = item.label; quantity.setCustomValidity(''); },
    });
  });
  quantityPicker.className = 'ribbon-color-arrow'; quantityPicker.title = 'Number of sheets'; quantityPicker.setAttribute('aria-label', 'Number of sheets'); quantityPicker.setAttribute('aria-haspopup', 'true'); quantityPicker.setAttribute('aria-expanded', 'false'); quantityPicker.append(icon('chevron-down'));
  quantityControl.append(quantity, quantityPicker);
  quantity.addEventListener('input', () => quantity.setCustomValidity(''));
  function validateQuantity() { const n = Number(quantity.value); const valid = /^\d+$/.test(quantity.value.trim()) && Number.isInteger(n) && n >= 1 && n <= 10; quantity.setCustomValidity(valid ? '' : 'Enter a whole number from 1 to 10.'); return valid; }
  quantity.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); if (validateQuantity()) quantity.blur(); else quantity.reportValidity(); } });
  function newSheet(side: Sheet['side']) {
    const count = Number(quantity.value);
    if (!validateQuantity()) { quantity.reportValidity(); quantity.focus(); return; }
    const first = sheets.length;
    for (let i = 0; i < count; i++) {
      let n = 1; while (sheets.some(s => s.name === `${side} ${n}`)) n++;
      sheets.push({id: crypto.randomUUID(), name: `${side} ${n}`, side, rows: Array.from({length: 30}, emptyRow)});
    }
    switchSheet(first); persist();
  }
  const addAff = button('+ Aff', () => newSheet('Aff')); addAff.classList.add('lf-aff');
  const addNeg = button('+ Neg', () => newSheet('Neg')); addNeg.classList.add('lf-neg');
  group('Add flows', addAff, addNeg, quantityControl);
  let condensed = false;
  const jumpLabel = document.createElement('span');
  const arrow = document.createElement('span'); arrow.className = 'ribbon-doc-menu-arrow pmd-icon pmd-icon-chevron-down'; arrow.setAttribute('aria-hidden', 'true');
  function updateSpeech() { jumpLabel.textContent = speeches[selectedCol] ?? speeches[0]; if (condensed) applyCondensed(); }
  const jump = button('', () => {
    openDocMenu(jump, null, [{title: '', items: speeches.map(speech => ({label: speech, run: () => {}}))}], {
      runWithoutView: true, restoreFocus: true, onSelect: item => {
        const c = speeches.findIndex(speech => speech === item.label); if (c < 0) return;
        selectedCol = c; updateSpeech();
        const heading = headings.cells[c]; if (heading) scroll.scrollLeft += heading.getBoundingClientRect().left - scroll.getBoundingClientRect().left;
      },
    });
  });
  jump.append(jumpLabel, arrow); jump.title = 'Jump to speech'; jump.setAttribute('aria-label', 'Jump to speech'); jump.setAttribute('aria-haspopup', 'true'); jump.setAttribute('aria-expanded', 'false'); updateSpeech();
  group('Jump to speech', jump);
  group('Zoom', button('−', () => changeZoom(-10)), zoomLabel, button('+', () => changeZoom(10)));
  const collapse = button('', () => setCollapsed(true)); collapse.title = 'Collapse flow'; collapse.setAttribute('aria-label', 'Collapse flow'); collapse.append(icon('chevron-right'));
  const close = button('', () => { setOpen(false); toggle.focus(); }); close.title = 'Close flow'; close.setAttribute('aria-label', 'Close flow'); close.append(icon('close')); const condense = button('▥', () => { condensed = !condensed; applyCondensed(); }); condense.title = 'Condense to two speeches'; condense.setAttribute('aria-label', condense.title); group('Panel', condense, collapse, close);
  const collapsedBar = document.createElement('div'); collapsedBar.className = 'liveflow-toolbar lf-collapsed-bar'; collapsedBar.hidden = true;
  const expand = button('', () => setCollapsed(false)); expand.className = 'ribbon-doc-menu-btn'; expand.title = 'Expand flow'; expand.setAttribute('aria-label', 'Expand flow'); expand.append(icon('chevron-left'));
  const collapsedClose = button('', () => { setOpen(false); toggle.focus(); }); collapsedClose.className = 'ribbon-doc-menu-btn'; collapsedClose.title = 'Close flow'; collapsedClose.setAttribute('aria-label', 'Close flow'); collapsedClose.append(icon('close')); collapsedBar.append(expand, collapsedClose);
  const scroll = document.createElement('div'); scroll.className = 'liveflow-scroll';
  const table = document.createElement('table');
  const headings = table.createTHead().insertRow();
  for (const speech of speeches) {
    const th = document.createElement('th'); th.scope = 'col'; th.textContent = speech;
    th.className = aff.has(speech) ? 'lf-aff' : 'lf-neg'; headings.append(th);
  }
  const rows = table.createTBody();
  const footer = document.createElement('div'); footer.className = 'liveflow-footer';
  const note = document.createElement('span'); note.textContent = 'Saved with Speech Document';
  footer.append(button('+ Row', () => { appendRow(); focusCell(rows.rows.length - 1, selectedCol); }), note);
  function applyCondensed() {
    const start = Math.min(selectedCol, speeches.length - 2);
    panel.classList.toggle('lf-condensed', condensed);
    document.body.classList.toggle('liveflow-condensed', condensed);
    condense.setAttribute('aria-pressed', String(condensed));
    for (const row of table.rows) for (const cell of row.cells) cell.hidden = condensed && (cell.cellIndex < start || cell.cellIndex > start + 1);
    resizeFields();
  }
  function resizeFields() { rows.querySelectorAll('textarea').forEach(resizeField); }
  function resizeField(field: HTMLTextAreaElement) {
    field.style.height = '0px'; field.style.height = `${field.scrollHeight}px`;
  }
  function focusCell(r: number, c: number) {
    if (r >= rows.rows.length) appendRow();
    if (condensed && (c < Math.min(selectedCol, speeches.length - 2) || c > Math.min(selectedCol, speeches.length - 2) + 1)) { selectedCol = Math.max(0, Math.min(speeches.length - 1, c)); updateSpeech(); }
    const field = rows.rows[Math.max(0, r)]?.cells[Math.max(0, Math.min(speeches.length - 1, c))]?.querySelector('textarea');
    field?.focus(); field?.setSelectionRange(0, 0); if (field) { anchor = {r: Math.max(0, r), c: Math.max(0, Math.min(speeches.length - 1, c))}; selectRange(anchor, anchor); }
  }
  function renderRow(values: string[], r: number) {
    const row = rows.insertRow();
    speeches.forEach((speech, c) => {
      const field = document.createElement('textarea'); field.rows = 1; field.value = values[c] ?? '';
      field.setAttribute('aria-label', `${speech}, argument ${r + 1}`);
      field.addEventListener('input', () => { values[c] = field.value; resizeField(field); persist(); });
      field.addEventListener('focus', () => { selectedCol = c; updateSpeech(); if (!drag) { anchor = {r,c}; selectRange(anchor, anchor); } });
      field.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const cell = {r,c};
        if (event.shiftKey && anchor) { event.preventDefault(); selectRange(anchor, cell); return; }
        if (event.ctrlKey || event.metaKey) { event.preventDefault(); if (selected.has(key(r,c))) selected.delete(key(r,c)); else selected.add(key(r,c)); paintSelection(); return; }
        anchor = cell; selectRange(cell, cell); drag = {start: cell, x: event.clientX, y: event.clientY, moved: false};
      });
      field.addEventListener('keydown', event => {
        if (event.isComposing || event.altKey) return;
        if (selected.size > 1 && (event.key === 'Delete' || event.key === 'Backspace')) {
          event.preventDefault(); const sheet = sheets[active]; if (!sheet) return;
          for (const k of selected) { const [rr, cc] = k.split(':').map(Number); if (rr === undefined || cc === undefined) continue; const v = sheet.rows[rr]; const f = rows.rows[rr]?.cells[cc]?.querySelector('textarea'); if (v && f) { v[cc] = ''; f.value = ''; resizeField(f); } } persist(); return;
        }
        if (event.ctrlKey || event.metaKey) return;
        if (event.shiftKey && event.key.startsWith('Arrow')) {
          event.preventDefault(); const end = rangeEnd ?? {r,c};
          const next = {r: Math.max(0, Math.min(rows.rows.length - 1, end.r + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0))), c: Math.max(0, Math.min(speeches.length - 1, end.c + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0)))};
          selectRange(anchor ?? {r,c}, next); return;
        }
        let nr = r, nc = c;
        if (event.key === 'Enter' && !event.shiftKey) nr++;
        else if (event.key === 'Tab') { nc += event.shiftKey ? -1 : 1; if (nc >= speeches.length) { nc = 0; nr++; } else if (nc < 0) { nc = speeches.length - 1; nr--; } if (nr < 0) return; }
        else if (!field.value && event.key === 'ArrowDown') nr++;
        else if (!field.value && event.key === 'ArrowUp') nr--;
        else if (!field.value && event.key === 'ArrowLeft') nc--;
        else if (!field.value && event.key === 'ArrowRight') nc++;
        else return;
        event.preventDefault(); focusCell(nr, nc);
      });
      row.insertCell().append(field);
    });
  }
  function appendRow() { const sheet = sheets[active]; if (!sheet) return; const values = emptyRow(); sheet.rows.push(values); renderRow(values, rows.rows.length); applyCondensed(); persist(); }
  function renderTabs() {
    tabs.replaceChildren();
    sheets.forEach((sheet, i) => {
      const tab = button(sheet.name, () => {
        if (active !== i) switchSheet(i);
        else tab.focus();
      });
      tab.className = sheet.side === 'Aff' ? 'lf-aff' : 'lf-neg';
      tab.setAttribute('aria-pressed', String(i === active));
      tab.title = 'Double-click to rename; Delete to remove';
      function renameTab() {
        const edit = document.createElement('input'); edit.value = sheet.name; edit.setAttribute('aria-label', 'Rename flow');
        edit.className = 'lf-tab-edit'; tab.replaceWith(edit); edit.focus(); edit.select();
        let finished = false;
        function finish(save: boolean) {
          if (finished) return; finished = true;
          if (save && edit.value.trim()) sheet.name = edit.value.trim();
          tab.textContent = sheet.name; edit.replaceWith(tab); tab.focus(); persist();
        }
        edit.addEventListener('blur', () => finish(true));
        edit.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(e.key === 'Enter'); }
        });
      }
      tab.addEventListener('dblclick', renameTab);
      tab.addEventListener('keydown', e => {
        if (e.key === 'F2') { e.preventDefault(); renameTab(); }
        if (e.key !== 'Delete') return;
        e.preventDefault(); e.stopPropagation();
        sheets.splice(i, 1); renderTabs(); switchSheet(Math.min(i, sheets.length - 1)); persist();
      });
      tabs.append(tab);
    });
  }
  function switchSheet(index: number) {
    active = index; selectedCol = 0; updateSpeech(); anchor = rangeEnd = null; selected.clear(); rows.replaceChildren();
    for (const [i, tab] of Array.from(tabs.querySelectorAll('button')).entries()) tab.setAttribute('aria-pressed', String(i === active));
    if (tabs.children.length !== sheets.length) renderTabs();
    sheets[index]?.rows.forEach(renderRow); applyCondensed(); scroll.scrollTop = 0; scroll.scrollLeft = 0; resizeFields();
  }
  panel.addEventListener('pointermove', event => {
    if (!drag || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5 && !drag.moved) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('td');
    if (!(target instanceof HTMLTableCellElement) || !rows.contains(target)) return;
    const row = target.parentElement; if (!(row instanceof HTMLTableRowElement)) return;
    if (!drag.moved && row.sectionRowIndex === drag.start.r && target.cellIndex === drag.start.c) return;
    drag.moved = true; selectRange(drag.start, {r: row.sectionRowIndex, c: target.cellIndex});
    const field = rows.rows[drag.start.r]?.cells[drag.start.c]?.querySelector('textarea');
    field?.setSelectionRange(0, 0);
  });
  window.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('pointercancel', () => { drag = null; });
  panel.addEventListener('copy', event => {
    if (selected.size < 2 || !rows.contains(document.activeElement)) return;
    const sheet = sheets[active]; if (!sheet || !event.clipboardData) return;
    const cells = [...selected].map(k => k.split(':').map(Number));
    const rs = cells.map(c => c[0] ?? 0), cs = cells.map(c => c[1] ?? 0);
    const lines: string[] = [];
    for (let r = Math.min(...rs); r <= Math.max(...rs); r++) {
      const line: string[] = []; for (let c = Math.min(...cs); c <= Math.max(...cs); c++) line.push(selected.has(key(r,c)) ? (sheet.rows[r]?.[c] ?? '').replace(/\t|\r?\n/g, ' ') : ''); lines.push(line.join('\t'));
    }
    event.clipboardData.setData('text/plain', lines.join('\n')); event.preventDefault();
  });
  scroll.append(table);
  const grip = document.createElement('div'); grip.className = 'liveflow-grip pmd-comments-resize-handle'; grip.title = 'Drag to resize flow';
  grip.addEventListener('pointerdown', event => { if (event.button !== 0) return; grip.setPointerCapture(event.pointerId); panel.classList.add('pmd-comments-resizing'); document.body.classList.add('pmd-comments-resize-active'); event.preventDefault(); });
  grip.addEventListener('pointermove', event => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    const width = Math.min(window.innerWidth * .75, Math.max(240, window.innerWidth - event.clientX));
    document.body.style.setProperty('--liveflow-width', `${width}px`);
  });
  grip.addEventListener('lostpointercapture', () => { panel.classList.remove('pmd-comments-resizing'); document.body.classList.remove('pmd-comments-resize-active'); });
  panel.append(grip, toolbar, tabs, scroll, footer, collapsedBar);
  function setCollapsed(value: boolean, focus = true) {
    if (jump.getAttribute('aria-expanded') === 'true' || quantityPicker.getAttribute('aria-expanded') === 'true') closeDocMenu();
    panel.classList.toggle('lf-collapsed', value); document.body.classList.toggle('liveflow-collapsed', value);
    collapsedBar.hidden = !value;
    if (!value && !panel.hidden) resizeFields();
    if (focus) (value ? expand : collapse).focus();
  }
  panel.addEventListener('keydown', event => event.stopPropagation());
  function setOpen(open: boolean) {
    if (open && !available) return;
    if (!open) setCollapsed(false, false);
    panel.hidden = !open; document.body.classList.toggle('liveflow-open', open);
    toggle.setAttribute('aria-expanded', String(open)); if (open) resizeFields();
  }
  status.insertBefore(toggle, status.querySelector('.status-spacer')); document.body.append(panel);
  function showSnapshot(data: Snapshot | null) {
    const incoming = data?.sheets ?? [];
    const sameStructure = sheets.length === incoming.length && sheets.every((s,i) => s.id === incoming[i]?.id && s.name === incoming[i]?.name && s.rows.length === incoming[i]?.rows.length);
    if (sameStructure) {
      // Preserve textarea identity, selection and caret during ordinary edits.
      sheets.forEach((sheet,i) => sheet.rows.forEach((row,r) => row.forEach((value,c) => {
        const next = incoming[i]?.rows[r]?.[c] ?? '';
        if (value === next) return;
        row[c] = next;
        if (i === active) { const field = rows.rows[r]?.cells[c]?.querySelector('textarea'); if (field) { field.value = next; resizeField(field); } }
      })));
    } else {
      const selectedId = sheets[active]?.id;
      sheets = clone(incoming);
      const index = sheets.findIndex(s => s.id === selectedId);
      renderTabs(); switchSheet(index >= 0 ? index : sheets.length ? 0 : -1);
    }
    available = !!data;
    toggle.disabled = !available;
    toggle.title = available ? 'Toggle flow' : 'Open and designate a native LiveFlow Speech Document';
    if (!available) setOpen(false);
  }
  function recoverDraft(message: string, draft: string) {
    recoveryCount++;
    const dialog = document.createElement('dialog');
    dialog.addEventListener('cancel', event => event.preventDefault());
    const label = document.createElement('p'); label.textContent = message;
    const field = document.createElement('textarea'); field.value = draft; field.rows = 12; field.cols = 60;
    const done = button('Close after copying draft', () => { dialog.close(); dialog.remove(); recoveryCount--; });
    dialog.append(label, field, done); document.body.append(dialog); dialog.showModal(); field.select();
  }
  async function syncOwner() {
    if (busy) return;
    const uid = getSpeechDocResolver().getSpeechUid();
    if (uid !== ownerUid) {
      if (queued) recoverDraft('Speech Document changed before flow edits were acknowledged. Copy your draft.', JSON.stringify(sheets));
      ownerUid = uid; epoch = undefined; revision = 0; baseline = []; queued = false; showSnapshot(null);
    }
    if (!uid) { queued = false; return; }
    busy = true;
    const sent = clone(sheets);
    const edits = queued ? diff(baseline, sent) : [];
    queued = false;
    try {
      const reply = await bridge.request({uid, epoch, revision, ...(edits.length ? {edits} : {})});
      if (getSpeechDocResolver().getSpeechUid() !== uid) { if (edits.length || queued) recoverDraft('Speech Document changed during a flow edit. Copy your draft and check the original document.', JSON.stringify(sheets)); queued = false; ownerUid = null; baseline = []; showSnapshot(null); return; }
      if (reply.error) {
        if (edits.length || queued) {
          // Do not silently discard the user's draft on a conflict or timeout.
          const draft = JSON.stringify(sheets, null, 2);
          recoverDraft(`Flow edit not confirmed: ${reply.error}. Copy your draft before continuing.`, draft);
        }
        queued = false;
      }
      const later = queued ? diff(sent, sheets) : [];
      epoch = reply.epoch; revision = reply.data?.revision ?? 0;
      baseline = clone(reply.data?.sheets ?? []);
      const merged = reply.data && later.length ? applyEdits(reply.data, later) : reply.data;
      if (later.length && !merged) { recoverDraft('Concurrent flow edit conflict. Copy your draft before continuing.', JSON.stringify(sheets)); queued = false; }
      showSnapshot(merged ?? reply.data);
    } catch (error) {
      if (edits.length || queued) recoverDraft(`Flow connection failed: ${String(error)}. Copy your draft.`, JSON.stringify(sheets));
      queued = false; showSnapshot(null); baseline = [];
    } finally { busy = false; if (queued) void syncOwner(); }
  }
  bridge.onFlush(async freeze => {
    locked = freeze;
    if (freeze && panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    panel.inert = freeze;
    toggle.inert = freeze;
    if (!freeze) return true;
    const deadline = Date.now() + 8000;
    while (busy || queued) {
      if (!busy) void syncOwner();
      if (Date.now() >= deadline) return false;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    return recoveryCount === 0;
  });
  getSpeechDocResolver().subscribe(() => { void syncOwner(); });
  window.setInterval(() => { if (!locked) void syncOwner(); }, 150);
  void syncOwner();
}
