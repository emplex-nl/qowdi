// Fails when something private is about to be published. Run it before every push.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const rules = [
  ['an API key', /\b(sk-(or|ant|proj)-(?!test\b)[\w-]{12,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,}|(hb|qw)-[\w-]{40,}|hf_\w{20,}|AIza[\w-]{30,})/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a home folder', /\/(Users|home)\/(?!you\b|sam\b|\.\.\.)[a-z][\w.-]+\//],
  ['a home network address', /\b(192\.168\.(?!0\.0)\d+\.\d+)\b/],
  ['an email address', /\b[\w.+-]+@(?!example\.|[\w.-]*example\.|users\.noreply)[\w-]+\.(com|nl|org|net|io|eu)\b/i],
  ...(process.env.PRIVATE_WORDS ? [['a private word', new RegExp(process.env.PRIVATE_WORDS, 'i')]] : []),
];
const forbidden = /(^|\/)(\.env(\..*)?|.*\.(db|db-wal|db-shm|pem|key|p12|mobileprovision|gguf|safetensors|log)|secrets\.json|config\.json)$/;
let bad = 0;
for (const f of files) {
  if (forbidden.test(f)) { console.error(`${f}: this kind of file must stay private`); bad++; }
  let text; try { text = readFileSync(f, 'latin1'); } catch { continue; }
  if (f === 'package-lock.json' ) continue;
  text.split('\n').forEach((l, i) => { for (const [what, re] of rules) if (re.test(l) && f !== 'test/secrets.js') { console.error(`${f}:${i + 1}: looks like ${what}`); bad++; } });
}
console.log(bad ? `${bad} problems found.` : `${files.length} files checked, nothing private found.`); process.exit(bad ? 1 : 0);
