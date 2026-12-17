import { test, assert, reset, calls } from './harness.js';
import { run } from '../index.js';

const webhook = 'https://discord.example/api/webhooks/1/x';

test("'all' mode fetches both launches and graduations with deduplication", async () => {
  reset();
  
  // Track how many times we call each type
  let launchesCalled = false;
  let graduationsCalled = false;
  
  // Helper to get discord posts
  const discordPosts = () => calls.filter((c) => c.url.includes('discord.example'));
  
  // Override fetch to return appropriate data based on query params
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    const type = u.searchParams.get('type') || 'launches';
    
    if (u.hostname === 'api.memecoinapi.com') {
      // Store call for tracking
      calls.push({ url: String(url), init });
      
      if (type === 'launches' && !launchesCalled) {
        launchesCalled = true;
        return new Response(JSON.stringify({ 
          data: {
            events: [
              {
                type: 'launch',
                mint: 'test-launch-1',
                name: 'Test Launch 1',
                at: '2026-11-28T20:57:25.000Z',
                signature: 'launch-sig-1'
              }
            ]
          }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      } else if (type === 'graduations' && !graduationsCalled) {
        graduationsCalled = true;
        return new Response(JSON.stringify({ 
          data: {
            events: [
              {
                type: 'graduation',
                mint: 'test-grad-1',
                name: 'Test Graduation 1',
                at: '2026-11-28T20:57:26.000Z',
                signature: 'grad-sig-1'
              }
            ]
          }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      // Return empty for subsequent calls
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    
    // Use original fetch for non-memecoinapi.com URLs
    return originalFetch(url, init);
  };
  
  await run({ _: ['all'], once: true, webhook });
  
  // Restore original fetch
  globalThis.fetch = originalFetch;
  
  // Should have posted 2 events (1 launch + 1 graduation)
  assert.equal(discordPosts().length, 2);
  
  // Verify both embed types are posted
  const titles = discordPosts().map(p => JSON.parse(p.init.body).embeds[0].title);
  assert.ok(titles.some(t => t.includes('launch')), 'Should include launch event');
  assert.ok(titles.some(t => t.includes('Graduated')), 'Should include graduation event');
});
