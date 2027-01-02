import { fail } from './fail.js';

// Only this domain uses the configured Worker. Other mailboxes retain manual routing.
export async function ensureMailRoute(domain, address) {
  if (domain !== process.env.QOWDI_ROUTING_DOMAIN || !address.endsWith(`@${domain}`)) return;
  const zone = process.env.QOWDI_ROUTING_ZONE;
  const worker = process.env.QOWDI_ROUTING_WORKER;
  const token = process.env.QOWDI_ROUTING_TOKEN;
  if (!/^[a-f0-9]{32}$/i.test(zone || '') || !worker || !token) {
    fail(503, 'Complete the Cloudflare mail routing settings before assigning this address.');
  }
  const endpoint = `https://api.cloudflare.com/client/v4/zones/${zone}/email/routing/rules`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const lookup = async () => {
    for (let page = 1; ; page++) {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({ page, per_page: 50 }).toString();
      const response = await request(url, { headers });
      if (!response?.success || !Array.isArray(response.result)) fail(502, 'Could not read the Cloudflare mail routes.');
      const rule = response.result.find(r => r.matchers?.some(m => m.type === 'literal' && m.field === 'to' && m.value?.toLowerCase() === address));
      if (rule || response.result.length < 50 || page >= (response.result_info?.total_pages ?? Infinity)) return rule;
    }
  };
  const matches = rule => rule?.enabled && rule.actions?.length === 1 && rule.actions[0].type === 'worker' && rule.actions[0].value?.[0] === worker;
  const existing = await lookup();
  if (matches(existing)) return;
  if (existing) fail(409, 'This address already has a different Cloudflare mail route.');
  const result = await request(endpoint, {
    method: 'POST', headers,
    body: JSON.stringify({
      name: `Qowdi: ${address}`, enabled: true,
      matchers: [{ type: 'literal', field: 'to', value: address }],
      actions: [{ type: 'worker', value: [worker] }],
    }),
  });
  // A concurrent request or a timeout after Cloudflare saved the rule may already have created it.
  if (!result?.success && !matches(await lookup())) fail(502, 'Cloudflare could not create the mail route for this address.');
}
async function request(url, options) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000), redirect: 'error' });
    return await response.json();
  } catch {
    return null;
  }
}
