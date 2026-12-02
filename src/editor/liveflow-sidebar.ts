/** First-stage, window-local flow scratchpad. No editor transactions or file IO. */
const speeches = ['1AC', '1NC', '2AC', '2NC', '1NR', '1AR', '2NR', '2AR'] as const;

export function installLiveFlowSidebar(): void {
  const status = document.getElementById('status-bar');
  if (!status || document.getElementById('liveflow-toggle')) return;
  const toggle = document.createElement('button');
  toggle.id = 'liveflow-toggle';
  toggle.className = 'status-bar-btn';
  toggle.type = 'button';
  toggle.textContent = 'Flow';
  toggle.setAttribute('aria-controls', 'liveflow-sidebar');
  toggle.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('aside');
  panel.id = 'liveflow-sidebar';
  panel.setAttribute('aria-label', 'Debate flow');
  panel.hidden = true;
  const header = document.createElement('div');
  header.className = 'liveflow-header';
  const title = document.createElement('strong');
  title.textContent = 'LiveFlow';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  header.append(title, close);
  const note = document.createElement('p');
  note.className = 'liveflow-note';
  note.textContent = 'Scratch flow — not saved when this window closes.';
  const scroll = document.createElement('div');
  scroll.className = 'liveflow-scroll';
  const table = document.createElement('table');
  const headings = table.createTHead().insertRow();
  for (const speech of speeches) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = speech;
    headings.append(th);
  }
  const rows = table.createTBody();
  function addRow(): void {
    const row = rows.insertRow();
    for (const speech of speeches) {
      const field = document.createElement('textarea');
      field.rows = 3;
      field.setAttribute('aria-label', `${speech}, argument ${rows.rows.length}`);
      field.placeholder = 'Argument';
      row.insertCell().append(field);
    }
  }
  for (let i = 0; i < 6; i++) addRow();
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '+ Argument row';
  add.addEventListener('click', addRow);
  scroll.append(table, add);
  panel.append(header, note, scroll);
  // Keep flow keystrokes out of the global editor/ribbon shortcut handler.
  panel.addEventListener('keydown', (event) => event.stopPropagation());
  function setOpen(open: boolean): void {
    panel.hidden = !open;
    document.body.classList.toggle('liveflow-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => { setOpen(false); toggle.focus(); });
  status.insertBefore(toggle, status.querySelector('.status-spacer'));
  document.body.append(panel);
}
