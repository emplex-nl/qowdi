// A pretend mail server: one inbox that can be looked in, and a place that takes mail. Just enough IMAP and SMTP for the tests.
import { createServer } from 'node:net';
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
export async function mailServer(user, password) {
  const box = { mails: [], sent: [], kept: [], commands: [], came: [] }; // `came`: when a mail arrived, for the ones that are older than now
  const push = box.mails.push; box.mails.push = function (...l) { for (const _ of l) box.came.push(new Date()); return push.apply(this, l); }; const stamp = (d) => { const [, day, mon, year, time] = d.toUTCString().split(' '); return `${day}-${mon}-${year} ${time} +0000`; };
  const imap = await listen(createServer((c) => {
    c.on('error', () => {}); c.write('* OK [CAPABILITY IMAP4rev1] ready\r\n'); let buffer = ''; let want = null;
    const answer = (line, literal) => {
      const [tag, ...rest] = line.split(' '); const cmd = rest.join(' '); box.commands.push(cmd.replace(/^LOGIN .*/i, 'LOGIN')); const ok = (...l) => c.write([...l, `${tag} OK done`, ''].join('\r\n'), 'latin1');
      if (/^CAPABILITY/i.test(cmd)) return ok('* CAPABILITY IMAP4rev1'); if (/^LOGOUT/i.test(cmd)) { ok('* BYE'); return c.end(); }
      if (/^LOGIN/i.test(cmd)) return cmd.includes(user) && cmd.includes(password) ? ok() : c.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
      if (/^LIST/i.test(cmd)) return ok('* LIST (\\HasNoChildren) "/" INBOX', '* LIST (\\HasNoChildren \\Sent) "/" Sent');
      if (/^(EXAMINE|SELECT)/i.test(cmd)) return ok(`* ${box.mails.length} EXISTS`, '* 0 RECENT', '* FLAGS (\\Seen)', '* OK [UIDVALIDITY 7] ok', `* OK [UIDNEXT ${box.mails.length + 1}] ok`);
      if (/^UID SEARCH/i.test(cmd)) { const from = /UID (\d+):\*/i.exec(cmd.slice(10)); const word = /TEXT "?([^")]+)"?/i.exec(cmd); const l = box.mails.map((m, i) => [i + 1, m]).filter(([u, m]) => (!from || u >= Number(from[1]) || u === box.mails.length) && (!word || m.includes(word[1]))); return ok(`* SEARCH${l.map(([u]) => ` ${u}`).join('')}`); }
      if (/^UID FETCH/i.test(cmd)) {
        for (const u of /FETCH (\S+)/i.exec(cmd)[1].split(',').map(Number)) { const m = box.mails[u - 1]; if (!m) continue; const b = Buffer.from(m); const h = (k) => new RegExp(`^${k}: (.*)$`, 'mi').exec(m)?.[1].trim(); const a = (v) => { const [name, host] = (/<?([^<>\s]+@[^<>\s]+)>?$/.exec(v)?.[1] || '@').split('@'); return `((NIL NIL "${name}" "${host}"))`; };
          c.write(`* ${u} FETCH (UID ${u} `); if (/INTERNALDATE/i.test(cmd)) c.write(`INTERNALDATE "${stamp(box.came[u - 1] || new Date())}" `); if (/ENVELOPE/i.test(cmd)) c.write(`FLAGS () ENVELOPE ("${h('Date')}" "${h('Subject')}" ${a(h('From'))} NIL NIL ${a(h('To'))} NIL NIL NIL NIL)`); if (/BODY/i.test(cmd)) { c.write(`${/BODY\.PEEK\[\]<0/i.test(cmd) ? 'BODY[]<0>' : 'BODY[]'} {${b.length}}\r\n`); c.write(b); } c.write(')\r\n'); }
        return ok();
      }
      if (/^APPEND/i.test(cmd)) { box.kept.push(literal); return ok(); } return ok();
    };
    c.on('data', (d) => { buffer += d.toString('latin1'); for (;;) { if (want) { if (buffer.length < want.size) return; const lit = buffer.slice(0, want.size); buffer = buffer.slice(want.size).replace(/^\r\n/, ''); const l = want.line; want = null; answer(l, lit); continue; } const at = buffer.indexOf('\r\n'); if (at < 0) return; const line = buffer.slice(0, at); buffer = buffer.slice(at + 2); const lit = /\{(\d+)\+?\}$/.exec(line); if (lit) { want = { size: Number(lit[1]), line }; c.write('+ go\r\n'); } else answer(line); } });
  }));
  const smtp = await listen(createServer((c) => {
    c.on('error', () => {}); c.write('220 ready\r\n'); let buffer = ''; let data = null; let to = [];
    c.on('data', (d) => { buffer += d; for (;;) { if (data !== null) { const end = buffer.indexOf('\r\n.\r\n'); if (end < 0) return; box.sent.push({ to, raw: buffer.slice(0, end) }); buffer = buffer.slice(end + 5); data = null; to = []; c.write('250 taken\r\n'); continue; } const at = buffer.indexOf('\r\n'); if (at < 0) return; const line = buffer.slice(0, at); buffer = buffer.slice(at + 2);
      if (/^EHLO/i.test(line)) c.write('250-hello\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH PLAIN/i.test(line)) c.write(Buffer.from(line.split(' ')[2] || '', 'base64').toString() === `\0${user}\0${password}` ? '235 ok\r\n' : '535 no\r\n'); else if (/^RCPT TO:<(.*?)>/i.test(line)) { to.push(/<(.*?)>/.exec(line)[1]); c.write('250 ok\r\n'); } else if (/^DATA/i.test(line)) { data = ''; c.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) { c.write('221 bye\r\n'); c.end(); } else c.write('250 ok\r\n'); } });
  }));
  return { box, imap: imap.address().port, smtp: smtp.address().port, close: () => { imap.close(); smtp.close(); } };
}
