// The door for other devices at home. Browsers only allow the microphone over https, so this computer makes its own certificate.
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { config, dir, lanAddresses, saveConfig } from './config.js';

// The mail port is open to strangers, so its certificate only carries its own name and nothing of this computer.
export function certificate(file = '', own = '') {
  const d = dir('tls'); const cert = join(d, file ? `${file}-cert.pem` : 'cert.pem'); const key = join(d, file ? `${file}-key.pem` : 'key.pem');
  const now = existsSync(cert) && new X509Certificate(readFileSync(cert));
  // Apple devices refuse a certificate that spells its curve out instead of naming it, which is what the openssl of macOS makes by default.
  const valid = now && new Date(now.validTo) > new Date(Date.now() + 7 * 86400_000) && now.raw.includes(Buffer.from('06082a8648ce3d030107', 'hex')) && (!own || !!now.checkHost(own));
  if (!valid) {
    const name = hostname().replace(/[^\w.-]/g, '');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve', '-nodes', '-days', '800', '-keyout', key, '-out', cert, '-subj', own ? '/CN=mail' : '/CN=Qowdi', '-addext', own ? `subjectAltName=DNS:${own}` : `subjectAltName=DNS:${name},DNS:localhost${lanAddresses().map((i) => `,IP:${i}`).join('')}`, '-addext', 'extendedKeyUsage=serverAuth'], { stdio: 'pipe' });
    chmodSync(key, 0o600);
  }
  return { cert: readFileSync(cert), key: readFileSync(key), fingerprint: new X509Certificate(readFileSync(cert)).fingerprint256 };
}
let make; let server; let fingerprint = '';
export const provide = (listen) => { make = listen; };
export async function openDoor() { if (server) return; const tls = certificate(); server = await make(tls); fingerprint = tls.fingerprint; }
const closing = [];
export const onClose = (f) => closing.push(f);
export function closeDoor() { server?.close(); server?.closeAllConnections(); server = null; for (const f of closing) f(); }
export async function setLan(on) { if (on) await openDoor(); saveConfig({ lan: on }); if (!on) setTimeout(closeDoor, 300); }
export function door() {
  const urls = server ? lanAddresses().filter((a) => !a.startsWith('169.254.')).map((a) => `https://${a}:${config.lanPort}`) : [];
  const pin = fingerprint.replaceAll(':', '');
  return { on: !!server, fingerprint: server ? fingerprint : '', links: urls.map((url) => ({ url, app: `qowdi://connect?url=${encodeURIComponent(url)}&pin=${pin}` })), hosts: config.publicHosts.map((h) => `https://${h}`) };
}
