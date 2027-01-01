// What happened in the Git of a project folder, here or on another computer: what is not committed yet, and the last commits.
// It only looks. New files go into a copy of the index, so the project's own stays as it is, and no setting of the project starts a program.
import { gunzipSync } from 'node:zlib';
import { fail } from './fail.js';
import { single } from './shell.js';

const GIT = 'g() { git -c core.fsmonitor=false -c core.hooksPath=/dev/null -c core.quotePath=false -c color.ui=false -c log.showSignature=false -c diff.noprefix=false -c diff.mnemonicPrefix=false "$@"; }\nd=$(g rev-parse --absolute-git-dir 2>/dev/null) || exit 3\n';
const DIFF = '--no-ext-diff --no-textconv --relative';
// Folders that nobody wants to read, also when the project forgot to ignore them
const SKIP = ['node_modules', '.venv', 'venv', '__pycache__', '.DS_Store', '.gocache', '.next'].map((x) => `-x ${x}`).join(' ');
const COPY = `i="$d/qowdi.look.$$"; trap 'rm -f "$i" "$i.lock"' EXIT; trap 'exit 1' INT TERM\n`;
const LOOK = `{ if [ ! -f "$d/index" ] || cp "$d/index" "$i"; then export GIT_INDEX_FILE="$i"; g ls-files -o --exclude-standard ${SKIP} -z -- . | tr '\\0\\n' '\\n\\0' | grep -v '/$' | tr '\\0\\n' '\\n\\0' | xargs -0 git --literal-pathspecs -c core.fsmonitor=false -c core.hooksPath=/dev/null add -N --; fi
h=HEAD; g rev-parse -q --verify HEAD >/dev/null || h=$(g hash-object -t tree /dev/null)
g symbolic-ref -q --short HEAD || echo; [ "$h" != HEAD ] || g log -n 30 --format=%H%x1f%ct%x1f%s -- .; echo; g diff ${DIFF} "$h" -- .; } 2>/dev/null`;

// An answer of a command has little room, so it travels small. What still does not fit is cut at a whole file.
async function read(on, what) {
  for (const room of [400_000, 60_000]) {
    const r = await on.run({ command: `${GIT}${COPY}${what} | head -c ${room} | gzip -9 | base64`, timeout: 20_000 });
    if (r.code === 3) return null;
    let b; try { b = gunzipSync(Buffer.from(r.out.replace(/\s/g, ''), 'base64'), { maxOutputLength: 500_000 }); } catch { continue; }
    let text = b.toString('utf8').replace(/^((?:---|\+\+\+) .*)\t$/gm, '$1'); const more = b.length >= room; if (more) text = text.slice(0, Math.max(text.lastIndexOf('\ndiff --git '), 0)) || text.slice(0, text.indexOf('\n\n') + 2);
    return { text, more };
  }
  return fail(502, 'Git did not answer. Try again.');
}
export async function gitOf(on) {
  const r = await read(on, LOOK); if (!r) return { git: false, text: '' };
  const end = r.text.indexOf('\n\n'); const [branch, ...log] = r.text.slice(0, end).split('\n');
  return { git: true, branch, text: r.text.slice(end + 2), more: r.more, commits: log.filter(Boolean).map((l) => { const [id, at, ...title] = l.split('\x1f'); return { id, at: Number(at) * 1000, title: title.join(' ').slice(0, 200) }; }) };
}
export async function commitOf(on, id) {
  if (!/^[0-9a-f]{40,64}$/.test(id)) fail(400, 'That is not a commit.');
  const r = await read(on, `g show --format= ${DIFF} ${single(id)} -- . 2>/dev/null`); return { text: r?.text || '', more: !!r?.more };
}
