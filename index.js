import { call, addr, API, KEY_URL, MemecoinApiError } from './lib/client.js';
import { usd, pct, num, short, ago, yes, table } from './lib/format.js';
export { API, KEY_URL, MemecoinApiError };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const USAGE = 'Usage: pumpfun-discord-alerts [launches|graduations] [--min-dev-buy 0] [--interval 15] [--once]   (needs DISCORD_WEBHOOK_URL)';

/** The newest launch or graduation events. */
export const recent = (type = 'launches', limit = 50) => call('/v1/memecoin/stream/recent', { query: { type, limit } });

export const keep = (e, { minDevBuy = 0 } = {}) => e.type !== 'launch' || (e.creator_bought_sol || 0) >= minDevBuy;

/** The Discord message for one event. */
export function message(e) {
  const title = (e.type === 'graduation' ? 'Graduated: ' : 'New launch: ') + (e.symbol ? '$' + e.symbol : e.mint);
  const lines = [e.name ? '**' + e.name + '**' : null, '`' + e.mint + '`', e.creator_bought_sol != null ? 'Dev buy: ' + num(e.creator_bought_sol) + ' SOL' : null, e.dex ? 'Now on: ' + e.dex : null, 'https://pump.fun/coin/' + e.mint].filter(Boolean);
  return { username: 'pump.fun alerts', embeds: [{ title, description: lines.join('\n'), color: e.type === 'graduation' ? 0x22c55e : 0x3b82f6, footer: { text: 'Data: memecoinapi.com' }, timestamp: e.at }] };
}

export async function post(webhook, e) {
  const doPost = async () => await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(message(e)) });
  
  let r = await doPost();
  if (r.status === 429) {
    let retryAfter = 2;
    try {
      const body = await r.json();
      if (body.retry_after) retryAfter = Number(body.retry_after);
    } catch {}
    const headerVal = r.headers.get('Retry-After');
    if (headerVal) retryAfter = Math.max(retryAfter, Number(headerVal));
    await sleep(retryAfter * 1000);
    r = await doPost();
  }
  return r.ok;
}

function numFlag(value, name, min, fallback) {
  if (value === undefined) return fallback;
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min) {
    const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
    throw new Error(`Invalid --${name}: ${shown} (expected a finite number >= ${min}).`);
  }
  return n || 0;
}

export async function run(args) {
  const minDevBuy = numFlag(args['min-dev-buy'], 'min-dev-buy', 0, 0);
  const interval = numFlag(args.interval, 'interval', 1, 15);
  const webhook = args.webhook || process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) throw new Error('Set DISCORD_WEBHOOK_URL (Discord channel settings > Integrations > Webhooks).');
  const mode = args._[0];
  if (mode !== undefined && !['launches', 'graduations', 'all', 'both'].includes(mode)) throw new Error('Unknown mode: ' + mode + '.\n' + USAGE);
  const types = (mode === 'all' || mode === 'both') ? ['launches', 'graduations'] : (mode === 'graduations') ? ['graduations'] : ['launches'];
  const opts = { minDevBuy };
  const seen = new Set();
  let first = !args.once;
  for (;;) {
    const events = [];
    for (const type of types) {
      const d = await recent(type);
      events.push(...(d.events || []));
    }
    events.sort((a, b) => new Date(b.at || b.slot) - new Date(a.at || a.slot));
    const fresh = events.filter((e) => !seen.has(e.signature || e.mint)).reverse();
    for (const e of fresh) { seen.add(e.signature || e.mint); if (!first && keep(e, opts)) await post(webhook, e); }
    if (first) console.log('Watching ' + types.join(', ') + '. New ones go to Discord.');
    first = false;
    if (args.once) return null;
    await sleep(interval * 1000);
  }
}
