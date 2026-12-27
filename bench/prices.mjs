// API prices used to turn the usage the API reports into dollars.
// Source: platform.claude.com/docs/en/about-claude/pricing and the Claude
// Sonnet 5.5 model page (checked 19 Dec 2026). Web fetch has no extra charge.
export const PRICES = Object.freeze({
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.10 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.20 },
  webSearchPerThousand: 10,
});

/** Dollars for a list of API usage objects (one per request). */
export function costOf(usages, model = 'claude-sonnet-5-5') {
  const p = PRICES[model] || PRICES['claude-sonnet-5-5'], M = 1e6;
  let input = 0, output = 0, cacheWrite = 0, cacheRead = 0, searches = 0, fetches = 0;
  for (const u of usages || []) {
    input += u.input_tokens || 0; output += u.output_tokens || 0; cacheRead += u.cache_read_input_tokens || 0;
    // The total counts: after a web search it goes on growing (the pages found are
    // kept too), while the breakdown by duration stays as it was at the start.
    const created = u.cache_creation || {}, write1h = created.ephemeral_1h_input_tokens || 0;
    const write5m = Math.max(created.ephemeral_5m_input_tokens || 0, (u.cache_creation_input_tokens || 0) - write1h);
    cacheWrite += write5m * p.cacheWrite5m + write1h * p.cacheWrite1h;
    searches += u.server_tool_use?.web_search_requests || 0; fetches += u.server_tool_use?.web_fetch_requests || 0;
  }
  const dollars = input * p.input / M + output * p.output / M + cacheWrite / M + cacheRead * p.cacheRead / M + searches * PRICES.webSearchPerThousand / 1000;
  return { total: Math.round(dollars * 1e6) / 1e6, input, output, cacheRead, searches, fetches };
}
