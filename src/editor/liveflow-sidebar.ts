/** Window-local debate sheets; no document transactions or file IO. */
const speeches = ['1AC', '1NC', '2AC', 'Block', '1AR', '2NR', '2AR'] as const;
const aff = new Set(['1AC', '2AC', '1AR', '2AR']);
type Sheet = { name: string; side: 'Aff' | 'Neg'; rows: string[][] };
const emptyRow = () => speeches.map(() => '');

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
  const sheets: Sheet[] = [{ name: 'Case', side: 'Aff', rows: Array.from({length: 30}, emptyRow) }];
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
    const g = document.createElement('div'); g.className = 'lf-ribbon-group';
    const line = document.createElement('div'); line.className = 'lf-ribbon-controls'; line.append(...controls);
    const caption = document.createElement('span'); caption.textContent = label;
    g.append(line, caption); toolbar.append(g);
  }
  const zoomLabel = document.createElement('span'); zoomLabel.textContent = '100%';
  function changeZoom(delta: number) {
    zoom = Math.max(60, Math.min(150, zoom + delta));
    zoomLabel.textContent = `${zoom}%`;
    panel.style.setProperty('--lf-scale', String(zoom / 100)); resizeFields();
  }
  const quantity = document.createElement('input'); quantity.type = 'number'; quantity.min = '1'; quantity.max = '100'; quantity.value = '1'; quantity.setAttribute('aria-label', 'Number of sheets to add');
  function newSheet(side: Sheet['side']) {
    const count = Number(quantity.value);
    if (!Number.isInteger(count) || count < 1 || count > 100) { quantity.reportValidity(); quantity.focus(); return; }
    const first = sheets.length;
    for (let i = 0; i < count; i++) {
      let n = 1; while (sheets.some(s => s.name === `${side} ${n}`)) n++;
      sheets.push({name: `${side} ${n}`, side, rows: Array.from({length: 30}, emptyRow)});
    }
    switchSheet(first);
  }
  const addAff = button('+ Aff', () => newSheet('Aff')); addAff.classList.add('lf-aff');
  const addNeg = button('+ Neg', () => newSheet('Neg')); addNeg.classList.add('lf-neg');
  group('Add flows', addAff, addNeg, quantity);
  const sheetPicker = document.createElement('select'); sheetPicker.setAttribute('aria-label', 'Existing flows');
  sheetPicker.addEventListener('change', () => switchSheet(Number(sheetPicker.value)));
  const rename = button('Rename', () => {
    const sheet = sheets[active]; if (!sheet) return;
    nameEdit.value = sheet.name; nameEdit.hidden = false; nameEdit.focus(); nameEdit.select();
  });
  const nameEdit = document.createElement('input'); nameEdit.hidden = true; nameEdit.setAttribute('aria-label', 'Rename current flow');
  function finishRename(save: boolean) {
    if (nameEdit.hidden) return;
    const sheet = sheets[active]; const name = nameEdit.value.trim(); nameEdit.hidden = true;
    if (save && sheet && name) { sheet.name = name; renderTabs(); }
  }
  nameEdit.addEventListener('blur', () => finishRename(true));
  nameEdit.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); finishRename(e.key === 'Enter'); rename.focus(); } });
  const remove = button('Delete', () => {
    const sheet = sheets[active]; if (!sheet) return;
    if (sheet.rows.some(row => row.some(v => v.trim())) && !window.confirm(`Delete “${sheet.name}” and its arguments?`)) return;
    sheets.splice(active, 1); switchSheet(Math.min(active, sheets.length - 1));
  });
  group('Manage flows', sheetPicker, rename, remove, nameEdit);
  const jump = document.createElement('select'); jump.setAttribute('aria-label', 'Jump to speech');
  jump.append(new Option('Choose speech', ''));
  speeches.forEach((speech, i) => jump.append(new Option(speech, String(i))));
  jump.addEventListener('change', () => {
    if (jump.value === '') return;
    const c = Number(jump.value); selectedCol = c;
    const heading = headings.cells[c]; if (heading) scroll.scrollLeft = scroll.scrollLeft + heading.getBoundingClientRect().left - scroll.getBoundingClientRect().left;
    jump.value = '';
  });
  group('Jump to speech', jump);
  group('Zoom', button('−', () => changeZoom(-10)), zoomLabel, button('+', () => changeZoom(10)));
  group('Panel', button('Close', () => { setOpen(false); toggle.focus(); }));
  const scroll = document.createElement('div'); scroll.className = 'liveflow-scroll';
  const table = document.createElement('table');
  const headings = table.createTHead().insertRow();
  for (const speech of speeches) {
    const th = document.createElement('th'); th.scope = 'col'; th.textContent = speech;
    th.className = aff.has(speech) ? 'lf-aff' : 'lf-neg'; headings.append(th);
  }
  const rows = table.createTBody();
  const footer = document.createElement('div'); footer.className = 'liveflow-footer';
  const note = document.createElement('span'); note.textContent = 'Scratch sheets · not saved on close';
  footer.append(button('+ Row', () => { appendRow(); focusCell(rows.rows.length - 1, selectedCol); }), note);
  function resizeFields() { rows.querySelectorAll('textarea').forEach(resizeField); }
  function resizeField(field: HTMLTextAreaElement) {
    field.style.height = '0px'; field.style.height = `${field.scrollHeight}px`;
  }
  function focusCell(r: number, c: number) {
    if (r >= rows.rows.length) appendRow();
    const field = rows.rows[Math.max(0, r)]?.cells[Math.max(0, Math.min(speeches.length - 1, c))]?.querySelector('textarea');
    field?.focus(); field?.setSelectionRange(0, 0); if (field) { anchor = {r: Math.max(0, r), c: Math.max(0, Math.min(speeches.length - 1, c))}; selectRange(anchor, anchor); }
  }
  function renderRow(values: string[], r: number) {
    const row = rows.insertRow();
    speeches.forEach((speech, c) => {
      const field = document.createElement('textarea'); field.rows = 1; field.value = values[c] ?? '';
      field.setAttribute('aria-label', `${speech}, argument ${r + 1}`);
      field.addEventListener('input', () => { values[c] = field.value; resizeField(field); });
      field.addEventListener('focus', () => { selectedCol = c; if (!drag) { anchor = {r,c}; selectRange(anchor, anchor); } });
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
          for (const k of selected) { const [rr, cc] = k.split(':').map(Number); if (rr === undefined || cc === undefined) continue; const v = sheet.rows[rr]; const f = rows.rows[rr]?.cells[cc]?.querySelector('textarea'); if (v && f) { v[cc] = ''; f.value = ''; resizeField(f); } } return;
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
  function appendRow() { const sheet = sheets[active]; if (!sheet) return; const values = emptyRow(); sheet.rows.push(values); renderRow(values, rows.rows.length); }
  function renderTabs() {
    tabs.replaceChildren(); sheetPicker.replaceChildren();
    sheets.forEach((sheet, i) => {
      const tab = button(sheet.name, () => switchSheet(i)); tab.className = sheet.side === 'Aff' ? 'lf-aff' : 'lf-neg';
      tab.setAttribute('aria-pressed', String(i === active)); tabs.append(tab);
      sheetPicker.append(new Option(sheet.name, String(i)));
    });
    sheetPicker.value = String(active); sheetPicker.disabled = rename.disabled = remove.disabled = !sheets.length;
  }
  function switchSheet(index: number) {
    active = index; selectedCol = 0; anchor = rangeEnd = null; selected.clear(); rows.replaceChildren(); renderTabs();
    sheets[index]?.rows.forEach(renderRow); scroll.scrollTop = 0; scroll.scrollLeft = 0; resizeFields();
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
  const grip = document.createElement('div'); grip.className = 'liveflow-grip'; grip.title = 'Drag to resize flow';
  grip.addEventListener('pointerdown', event => { grip.setPointerCapture(event.pointerId); event.preventDefault(); });
  grip.addEventListener('pointermove', event => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    const width = Math.min(window.innerWidth * .75, Math.max(240, window.innerWidth - event.clientX));
    document.body.style.setProperty('--liveflow-width', `${width}px`);
  });
  panel.append(grip, toolbar, tabs, scroll, footer);
  panel.addEventListener('keydown', event => event.stopPropagation());
  function setOpen(open: boolean) {
    panel.hidden = !open; document.body.classList.toggle('liveflow-open', open);
    toggle.setAttribute('aria-expanded', String(open)); if (open) resizeFields();
  }
  status.insertBefore(toggle, status.querySelector('.status-spacer')); document.body.append(panel);
  switchSheet(0);
}
