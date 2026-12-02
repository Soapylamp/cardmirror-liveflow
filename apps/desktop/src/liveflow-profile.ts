// Initialize before importing any other main-process modules.
import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import * as path from 'node:path';

export const LIVEFLOW_NAME = 'CardMirror LiveFlow';
export const LIVEFLOW_EXTERNAL_INTEGRATIONS = false;
export const LIVEFLOW_UPDATES = false;
app.setName(LIVEFLOW_NAME);
const profile = path.join(app.getPath('appData'), LIVEFLOW_NAME);
for (const [key, dir] of [
  ['userData', profile],
  ['sessionData', path.join(profile, 'session')],
  ['crashDumps', path.join(profile, 'crashDumps')],
] as const) {
  mkdirSync(dir, { recursive: true });
  app.setPath(key, dir);
}
if (process.platform === 'win32') app.setAppUserModelId('com.cardmirror.liveflow');
// Never inherit paths pointing at another installation.
for (const key of ['CARDMIRROR_BRIDGE_DIR', 'CARDMIRROR_VOICE_DIR',
  'CARDMIRROR_VOICE_ENGINE_DIR', 'CARDMIRROR_NODE', 'CARDCUTTER_ENGINE',
  'CM_FAKE_UPDATE']) delete process.env[key];
