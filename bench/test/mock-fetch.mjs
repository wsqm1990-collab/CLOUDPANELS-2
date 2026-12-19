// A stand-in for the AI service, to test the benchmark programs without a key or spending.
const realFetch = globalThis.fetch;
let first = true;
const sse = events => new Response(new ReadableStream({ start(c) { const enc = new TextEncoder(); for (const e of events) c.enqueue(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith('https://api.anthropic.com/')) return realFetch(url, init);
  if (first) { first = false; return new Response('{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}', { status: 429, headers: { 'retry-after': '1' } }); }
  const body = JSON.parse(init.body);
  if (!body.stream) { // the judge
    const prompt = body.messages[0].content;
    const facts = [...prompt.matchAll(/^  - "([^"]+)":/gm)].map(m => m[1]);
    const keys = [...prompt.matchAll(/key "([^"]+)"/g)].map(m => m[1]);
    const verdict = { facts: Object.fromEntries(facts.map((f, i) => [f, i === 0 ? 'correct' : 'partial'])), edition: 'correct', order: keys.reverse(), dates: Object.fromEntries(keys.map(k => [k, 'correct'])), contradictions: [{ claim: 'x', why: 'y' }] };
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Here: ' + JSON.stringify(verdict) }], stop_reason: 'end_turn', usage: { input_tokens: 1500, output_tokens: 300 } }), { status: 200 });
  }
  const turns = body.messages.length;
  const start = { type: 'message_start', message: { model: body.model, usage: { input_tokens: 900, cache_creation_input_tokens: 600, cache_read_input_tokens: turns > 1 ? 1200 : 0, output_tokens: 1 } } };
  const end = (reason, searches = 0) => [{ type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 150, server_tool_use: { web_search_requests: searches } } }, { type: 'message_stop' }];
  if (turns === 1) return sse([start,
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srv1', name: 'web_search', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"secret wars reading order"}' } }, { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srv1', content: [{ type: 'web_search_result', url: 'https://example.com', title: 'x' }] } }, { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tu1', name: 'search_library', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"query":"secret wars"}' } }, { type: 'content_block_stop', index: 2 }, ...end('tool_use', 1)]);
  if (turns === 3) {
    const result = JSON.stringify(body.messages[2].content);
    const refs = [...new Set([...result.matchAll(/\bc\d+\b/g)].map(m => m[0]))].slice(0, 4);
    const input = { name: 'Test collection', order: [{ ref: refs[0] }, { missing: 'Marvel Super-Heroes Secret Wars #7' }, ...refs.slice(1).map(ref => ({ ref }))], sources: [{ title: 'x', url: 'https://example.com/a' }] };
    return sse([start, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu2', name: 'propose_collection', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 }, ...end('tool_use')]);
  }
  return sse([start, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done. Crisis on Infinite Earths (1985)\nThe Dark Knight Returns (1986)\nWatchmen (1986)\nBatman: Year One (1987)\nSee [[c1]] and [[c99999]].' } },
    { type: 'content_block_stop', index: 0 }, ...end('end_turn')]);
};
