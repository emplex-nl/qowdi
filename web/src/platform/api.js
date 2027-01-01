// The playground talks to the same /v1 as everybody else, signed in with the cookie of the app instead of a key.
import { call, useLoad } from '../lib.js';
import { useEffect } from 'react';
const V1 = 'platform/v1/';
export const fetchV1 = (method, path, body, o) => call(method, V1 + path, body, { ...o, ...(body instanceof FormData && { raw: true }) });
export const v1 = async (method, path, body, o) => (await fetchV1(method, path, body, o)).json();
export const useV1 = (path) => useLoad(path && V1 + path);
export const contentOf = (id) => `/api/${V1}files/${id}/content`;
export const useModels = (kind) => useV1('models').data?.data.filter((m) => m.kind === kind) || [];
// Looks again every second and a half while something is still working.
export const useWatch = (load, working) => useEffect(() => { if (!working) return; const t = setInterval(load.reload, 1500); return () => clearInterval(t); }, [working, load.reload]);
export async function* events(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
  for (;;) { const { done, value } = await reader.read(); if (done) return; buf += value; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) if (l.startsWith('data: {')) yield JSON.parse(l.slice(6)); }
}
export const formOf = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) if (x !== undefined && x !== '') f.append(k, x); return f; };
export const size = (n) => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`;
export const at = (secs) => new Date(secs * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const voiceName = (v) => v.replace(/^[a-z]{2}_/, (p) => ({ af_: 'American, ', am_: 'American, ', bf_: 'British, ', bm_: 'British, ' }[p] || `${p.slice(0, 2).toUpperCase()}, `)).replace(/, (\w)/, (_, c) => `, ${c.toUpperCase()}`).replaceAll('_', ' ');
