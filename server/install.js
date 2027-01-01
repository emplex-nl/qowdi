// Puts the Mac app or the terminal app on a computer at home with one line in Terminal. It comes straight from this computer, which the line recognises by its
// certificate, so nothing in between can swap it. On your own name on the internet the official certificate does that. What gets installed knows the address it came from.
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, config } from './config.js';
import { fail } from './fail.js';
import { certificate, door } from './lan.js';
import { terminalFor } from './updates.js';

// Makes sure a new terminal finds the program, the way other installers do it.
const PATHS = `  start="Start it with: qowdi"
  case ":$PATH:" in *":$to:"*) ;; *)
    case "\${SHELL:-}" in */zsh) rc="$HOME/.zshrc" ;; */bash) rc="$HOME/.bashrc" ;; *) rc="$HOME/.profile" ;; esac
    grep -qs '.local/bin' "$rc" || printf '\\nexport PATH="$HOME/.local/bin:$PATH"\\n' >> "$rc"
    start="Open a new terminal window and start it with: qowdi" ;;
  esac`;
const APP = join(ROOT, 'apple', 'build', 'Qowdi.zip');
const here = (c) => (c.req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
const same = (host) => /^(localhost|127\.0\.0\.1)$/.test(host);
const key = () => createHash('sha256').update(new X509Certificate(certificate().cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
// How curl reaches this computer, seen from where you are reading this. null when other computers may not come in.
function way(c) {
  if (config.publicHosts.includes(here(c))) return { url: `https://${here(c)}`, curl: 'curl -fsSL' };
  if (same(here(c))) return { url: `http://localhost:${config.port}`, curl: 'curl -fsS' };
  const links = door().links; const link = links.find((l) => new URL(l.url).hostname === here(c)) || links[0];
  return link ? { ...link, curl: `curl -fsSk --pinnedpubkey 'sha256//${key()}'` } : null;
}
export function command(c) { const w = existsSync(APP) && way(c); return w ? `${w.curl} ${w.url}/api/install | sh` : ''; }
// What the Mac app keeps as its address (Address in Server.swift). A laptop leaves the house, so your name on the internet goes before an address at home.
const goal = (w) => w.app && config.publicHosts[0] ? { url: `https://${config.publicHosts[0]}` } : w;
const address = (w) => Buffer.from(JSON.stringify({ url: w.url, pin: w.app ? new URL(w.app).searchParams.get('pin').replace(/[^\da-f]/gi, '').toUpperCase() : '' })).toString('hex');
const built = () => { if (!existsSync(APP)) fail(404, 'The Mac app is not built on this computer yet.'); };

// The iPhone app that apple/phone.sh made. iOS itself fetches it, and only from an address with an official certificate.
const IPA = join(ROOT, 'apple', 'build', 'Qowdi.ipa');
const made = () => { try { return existsSync(IPA) ? JSON.parse(readFileSync(join(ROOT, 'apple', 'build', 'phone.json'), 'utf8')) : null; } catch { return null; } };
const place = (m) => `https://${config.publicHosts[0]}/api/install/phone/${m.key}`;
export function phoneApp() { const m = config.publicHosts[0] && made(); return m ? { build: m.build, url: `itms-services://?action=download-manifest&url=${encodeURIComponent(`${place(m)}/manifest`)}` } : null; }
const phone = (c) => { const m = config.publicHosts[0] && made(); return m && m.key === c.params.key ? m : fail(404, 'There is no such page.'); };

const PLATFORMS = ['darwin-arm64', 'darwin-amd64', 'linux-arm64', 'linux-amd64']; const RELEASE = 'curl -fsSL https://qowdi.emplex.nl/install.sh | sh';
export function terminalCommand(c) { const w = PLATFORMS.some(terminalFor) && way(c); return w ? `${w.curl} ${w.url}/api/install/terminal | sh` : RELEASE; }

export const install = {
  'GET /api/install/terminal'(c) {
    const w = way(c) || fail(404, 'There is no such page.'); const own = PLATFORMS.filter(terminalFor);
    c.bytes(Buffer.from(`#!/bin/sh
# Installs Qowdi for the terminal from your own computer.
main() {
  set -eu
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo "Qowdi for the terminal runs on a Mac and on Linux."; exit 1 ;; esac
  case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=amd64 ;; *) echo "There is no Qowdi for this kind of computer."; exit 1 ;; esac
  case " ${own.join(' ')} " in *" $os-$arch "*) ;; *) echo "There is no Qowdi for this kind of computer here."; exit 1 ;; esac
  to="$HOME/.local/bin"; mkdir -p "$to"; new="$to/.qowdi-$$"; trap 'rm -f "$new"' EXIT
  ${w.curl} -o "$new" "${w.url}/api/install/terminal/app?platform=$os-$arch"
  chmod 755 "$new"; mv "$new" "$to/qowdi"
${w.app ? `  data="\${QOWDI_HOME:-$HOME/.qowdi}"; mkdir -p "$data"; chmod 700 "$data"
  [ -e "$data/server.pem" ] || cat > "$data/server.pem" <<'PEM'
${certificate().cert.trim()}
PEM
` : ''}${PATHS}
  echo "Qowdi is installed."
  if [ -r /dev/tty ] && [ -w /dev/tty ] && ( : < /dev/tty ) 2>/dev/null; then "$to/qowdi" login ${w.url} < /dev/tty; fi
  echo "$start"
}
main
`), 'text/plain; charset=utf-8');
  },
  async 'GET /api/install/terminal/app'(c) { const f = terminalFor(c.query.get('platform') || ''); if (!f) fail(404, 'There is no terminal app for that computer here.'); c.bytes(await readFile(f), 'application/octet-stream'); },
  'GET /api/install'(c) {
    built(); const w = way(c) || fail(404, 'There is no such page.');
    c.bytes(Buffer.from(`#!/bin/sh
# Installs Qowdi for Mac from your own computer.
main() {
  set -eu
  [ "$(uname)" = Darwin ] || { echo "This is the app for Mac."; exit 1; }
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 15 ] || { echo "Qowdi needs macOS 15 or newer."; exit 1; }
  work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
  ${w.curl} -o "$work/app.zip" ${w.url}/api/install/mac
  ditto -xk "$work/app.zip" "$work"
  codesign --verify --deep --strict "$work/Qowdi.app"
  to=/Applications; [ -w "$to" ] || { to="$HOME/Applications"; mkdir -p "$to"; }
  if pkill -x Qowdi; then sleep 1; fi
  rm -rf "$to/Qowdi.app"
  ditto "$work/Qowdi.app" "$to/Qowdi.app"
  [ -n "\${QOWDI_KEEP:-}" ] || defaults write nl.emplex.qowdi.mac address -data ${address(goal(w))}
  open "$to/Qowdi.app"
  echo "Qowdi is installed in $to and connects to ${goal(w).url}"
}
main
`), 'text/plain; charset=utf-8');
  },
  'GET /api/install/phone/:key/manifest'(c) {
    const m = phone(c);
    c.bytes(Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${place(m)}/app</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>nl.emplex.qowdi</string><key>bundle-version</key><string>${m.build}</string><key>kind</key><string>software</string><key>title</key><string>Qowdi</string></dict>
</dict></array></dict></plist>
`), 'text/xml; charset=utf-8');
  },
  async 'GET /api/install/phone/:key/app'(c) { phone(c); c.bytes(await readFile(IPA), 'application/octet-stream'); },
  async 'GET /api/install/mac'(c) { built(); c.bytes(await readFile(APP), 'application/zip'); },
};
