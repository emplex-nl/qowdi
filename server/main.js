// Starts everything and stops it cleanly.
import { startClock, stopAllTurns, stopClock } from './agent.js';
import { startMail, stopMail } from './mailboxes.js';
import { startPost, stopPost } from './post.js';
import { startAutomations, stopAutomations } from './automations.js';
import { cleanApps, stopApps } from './apps.js';
import { closeTerminals } from './terminal.js';
import { closeAll } from './tabs.js';
import { CLOUDS } from './services.js';
import { config } from './config.js';
import { closeCoders } from './coders.js';
import { closeDevices } from './devices.js';
import { stopPartners } from './partner.js';
import { cleanOrphans, stopAll, warm } from './engine.js';
import { serve, serveLan } from './http.js';
import { closeDoor, door, openDoor, provide } from './lan.js';
import { learnVoices } from './choose.js';
import { resumeDownloads } from './library.js';
import { goOn } from './setup.js';
import { startStudio, stopStudio } from './studio.js';
import { emitAll } from './bus.js';
import { follow } from './release.js';
import { onRestart, take } from './updates.js';
import { spawn } from 'node:child_process';

export async function up() {
  // The log says when something went wrong.
  const error = console.error; console.error = (...a) => error(new Date().toLocaleString('sv'), ...a);
  take(); cleanOrphans(); cleanApps();
  const server = await serve(); provide(serveLan);
  if (config.lan) await openDoor();
  startClock(); startAutomations(); startMail(); startPost(); follow(); warm(); goOn(() => { emitAll('changed', { what: 'status' }); resumeDownloads(); }); resumeDownloads(); learnVoices(); startStudio();
  console.log(`Qowdi is running with ${CLOUDS[config.engine]?.name || 'local models'}.\n\n  On this computer   http://localhost:${config.port}`);
  const { on, links, fingerprint } = door();
  if (on) console.log(`${links.map((l) => `  On your phone      ${l.url}\n`).join('')}\n  Certificate fingerprint, to compare on your phone:\n  ${fingerprint}`);
  let ending = false;
  const end = async (again) => { if (ending) process.exit(1); ending = true; stopClock(); stopAutomations(); stopMail(); stopPost(); stopStudio(); stopAllTurns('ending'); closeTerminals(); const lastApps = stopApps(); closeCoders(); stopPartners(); closeDevices(); server.close(); server.closeAllConnections(); closeDoor(); await Promise.race([Promise.allSettled([stopAll(), closeAll()]), new Promise((r) => setTimeout(r, 9000))]); if (lastApps) await new Promise((r) => setTimeout(r, 1700));
    if (again !== true) process.exit(0);
    // The Mac or Linux itself starts us again when it looks after us. In a terminal this process makes room for a new one.
    if (process.env.XPC_SERVICE_NAME === 'nl.emplex.qowdi' || process.env.INVOCATION_ID) process.exit(75);
    const next = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: 'inherit' }); for (const s of ['SIGINT', 'SIGTERM']) { process.removeAllListeners(s); process.on(s, () => next.kill(s)); } next.on('exit', (code) => process.exit(code ?? 1)); };
  onRestart(() => end(true));
  process.on('SIGINT', () => end()); process.on('SIGTERM', () => end());
}
