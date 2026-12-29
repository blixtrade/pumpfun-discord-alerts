import { test, assert, calls, reset, fx } from './harness.js';
import { message, keep, run } from '../index.js';

const webhook = 'https://discord.example/api/webhooks/1/x';
const discordPosts = () => calls.filter((c) => c.url.startsWith('https://discord.example'));

async function expectInvalidFlag(flag, badValues) {
  for (const bad of badValues) {
    reset();
    await assert.rejects(
      run({ _: [], once: true, [flag]: bad }),
      (err) => err instanceof Error && err.message.includes('--' + flag) && err.message.includes(bad === '' ? '""' : String(bad))
    );
    assert.equal(calls.length, 0);
  }
}

test('message', () => { const m = message(fx['stream-recent'].events[0]); assert.match(m.embeds[0].title, /New launch/); assert.ok(m.embeds[0].description.includes(fx['stream-recent'].events[0].mint)); });
test('dev buy filter', () => { assert.ok(!keep({ type: 'launch', creator_bought_sol: 0.1 }, { minDevBuy: 1 })); assert.ok(keep({ type: 'graduation' }, { minDevBuy: 1 })); });
test('--once posts every event to the webhook', async () => { reset(); await run({ _: [], once: true, webhook }); assert.equal(discordPosts().length, fx['stream-recent'].events.length); });
test('rejects invalid --min-dev-buy before webhook or network', () => expectInvalidFlag('min-dev-buy', ['abc', '-1', -0.5, NaN, 'NaN', 'Infinity', '-Infinity', Infinity, '', '   ', true]));
test('rejects invalid --interval before webhook or network', () => expectInvalidFlag('interval', ['abc', '-5', '0', 0, '0.5', NaN, 'NaN', 'Infinity', '-Infinity', Infinity, '', '   ', true]));
test('accepts valid --min-dev-buy and --interval values', async () => {
  reset();
  await run({ _: [], once: true, webhook, 'min-dev-buy': '0.09', interval: '1' });
  assert.equal(discordPosts().length, 1);

  reset();
  await run({ _: [], once: true, webhook, 'min-dev-buy': '0', interval: '15' });
  assert.equal(discordPosts().length, fx['stream-recent'].events.length);
});

test('249: retry on HTTP 429 with retry_after from JSON body', async () => {
  reset();
  let callCount = 0;
  globalThis.fetch = async (url, init) => {
    callCount++;
    if (callCount === 1) {
      return new Response(JSON.stringify({ error: { retry_after: 0.01 } }), { status: 429, headers: { 'content-type': 'application/json' } });
    }
    return new Response(null, { status: 204 });
  };
  const { post } = await import('../index.js');
  const result = await post('https://discord.example/webhook', { type: 'launch', mint: 'test123' });
  assert.equal(result, true);
  assert.equal(callCount, 2);
});

test('250: retry on HTTP 429 with Retry-After header', async () => {
  reset();
  let callCount = 0;
  globalThis.fetch = async (url, init) => {
    callCount++;
    if (callCount === 1) {
      return new Response(null, { status: 429, headers: { 'Retry-After': '0.02' } });
    }
    return new Response(null, { status: 204 });
  };
  const { post } = await import('../index.js');
  const result = await post('https://discord.example/webhook', { type: 'launch', mint: 'test123' });
  assert.equal(result, true);
  assert.equal(callCount, 2);
});

test('an unknown positional mode is rejected', async () => { reset(); await assert.rejects(run({ _: ['graduation'], webhook }), /Unknown mode: graduation/); assert.equal(calls.length, 0); });
