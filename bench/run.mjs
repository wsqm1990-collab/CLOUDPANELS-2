#!/usr/bin/env node
// Runs the benchmark questions through the app's own AI code (src/assistant.js),
// composed exactly as the app composes a question, against the test library.
// It records each answer, the collections proposed, the tools used, the time
// and the usage the API reports (to compute the real cost).
//
//   ANTHROPIC_API_KEY=... node bench/run.mjs --label before [--only A01,B02] [--concurrency 2] [--budget 28] [--file dev.jsonl]
//
// The key is read from the environment only; it is never printed or saved.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as assistant from '../src/assistant.js';
import { comicFolderParts } from '../src/app-helpers.js';
import { library, comicDetails } from './library.mjs';
import { costOf, PRICES } from './prices.mjs';

const here = new URL('.', import.meta.url).pathname;
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? 'true' : all[i + 1]]] : pairs), []));
const label = args.label || 'run';
const concurrency = Math.max(1, Math.min(4, Number(args.concurrency) || 2));
const budget = Number(args.budget) || 28;
const key = process.env.ANTHROPIC_API_KEY || '';
if (!/^sk-ant-/.test(key)) { console.error('ANTHROPIC_API_KEY is missing (it must be set as a GitHub Actions secret).'); process.exit(2); }

const questions = readFileSync(here + (args.file || 'questions.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  .filter(q => !args.only || args.only.split(',').includes(q.id));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// What the app gives the AI for one question: the same calls as src/app.js.
// A version that exports assistantSetup() composes it there (and the app uses it).
function compose(state) {
  const folderOf = c => { try { return comicFolderParts(c).join(' / '); } catch { return ''; } };
  const readDetails = async id => { const comic = state.comics.find(c => c.id === id); if (!comic) throw new Error('Not in the library.'); return comicDetails[id] ? structuredClone(comicDetails[id]) : null; };
  if (typeof assistant.assistantSetup === 'function') return assistant.assistantSetup({ state, language: 'en', folderOf, readDetails });
  // 0.9.61 (src/app.js, renderAssistant and send):
  const libraryIndex = assistant.buildLibraryIndex(state, { folderOf });
  const context = { text: assistant.libraryBrief(libraryIndex), byRef: libraryIndex.byRef, tools: assistant.libraryTools(libraryIndex) };
  const proposals = [];
  const tools = { ...context.tools, ...assistant.collectionTools(libraryIndex, { collections: () => state.collections, proposals }), ...assistant.comicDetailsTools(libraryIndex, { readDetails }) };
  return { system: assistant.systemPrompt(context.text, 'en'), tools, proposals, byRef: libraryIndex.byRef };
}

// Reads a copy of the streamed answer for the usage numbers and the web
// searches and pages the AI used. The app reads the other copy as usual.
async function readUsage(stream, request) {
  const reader = stream.getReader(), decoder = new TextDecoder(); let buffer = '';
  const blocks = {};
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let cut;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
      const data = chunk.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
      if (!data) continue; let event; try { event = JSON.parse(data); } catch { continue; }
      if (event.type === 'message_start') { request.model = event.message?.model; Object.assign(request.usage, event.message?.usage || {}); }
      else if (event.type === 'message_delta') { const u = event.usage || {}; for (const [k, v] of Object.entries(u)) if (v != null) request.usage[k] = v; if (event.delta?.stop_reason) request.stop = event.delta.stop_reason; }
      else if (event.type === 'content_block_start') {
        const b = event.content_block || {};
        if (b.type === 'server_tool_use') blocks[event.index] = { name: b.name, json: '' };
        else if (/_tool_result$/.test(b.type || '')) request.serverResults.push({ type: b.type, error: b.content?.error_code || (b.content?.type === 'web_fetch_tool_error' ? b.content.error_code : undefined), url: b.content?.url, count: Array.isArray(b.content) ? b.content.length : undefined });
      } else if (event.type === 'content_block_delta' && blocks[event.index] && event.delta?.type === 'input_json_delta') blocks[event.index].json += event.delta.partial_json || '';
      else if (event.type === 'content_block_stop' && blocks[event.index]) { const b = blocks[event.index]; let input = {}; try { input = JSON.parse(b.json || '{}'); } catch {} request.serverTools.push({ name: b.name, query: input.query, url: input.url }); delete blocks[event.index]; }
    }
  }
}

function recordingFetch(record) {
  return async (url, init = {}) => {
    for (let attempt = 0; ; attempt++) {
      let response;
      try { response = await fetch(url, init); }
      catch (error) { if (error?.name === 'AbortError' || attempt >= 4) throw error; const t = Date.now(); await wait(4000 * (attempt + 1)); record.waitMs += Date.now() - t; record.retries.push({ error: String(error?.message || error).slice(0, 120) }); continue; }
      if ([429, 500, 502, 503, 504, 529].includes(response.status) && attempt < 6) {
        const seconds = Math.min(90, Number(response.headers.get('retry-after')) || 6 * 2 ** attempt);
        await response.text().catch(() => {});
        record.retries.push({ status: response.status, seconds });
        const t = Date.now(); await wait(seconds * 1000); record.waitMs += Date.now() - t; continue;
      }
      let body = {}; try { body = JSON.parse(init.body || '{}'); } catch {}
      const request = { status: response.status, usage: {}, serverTools: [], serverResults: [], tools: (body.tools || []).map(t => t.type || t.name), maxTokens: body.max_tokens };
      record.requests.push(request);
      if (!response.ok || !response.body) { request.error = await response.clone().text().catch(() => '').then(t => t.slice(0, 300)); return response; }
      const [forApp, forUs] = response.body.tee();
      record.reading.push(readUsage(forUs, request).catch(error => { request.readError = String(error?.message || error); }));
      return new Response(forApp, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
  };
}

async function runOne(q) {
  const state = structuredClone(library);
  const setup = compose(state);
  const record = { requests: [], retries: [], reading: [], waitMs: 0 };
  const toolCalls = [];
  const tools = Object.fromEntries(Object.entries(setup.tools).map(([name, tool]) => [name, { ...tool, async run(input) {
    const started = Date.now(); let output;
    try { output = await tool.run(input); return output; }
    finally { toolCalls.push({ name, input, ms: Date.now() - started, chars: String(output ?? '').length }); }
  } }]));
  const started = Date.now(); let answer = '', error = null;
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 15 * 60 * 1000);
  try {
    answer = await assistant.askAssistant({ key, messages: [{ role: 'user', text: q.question }], system: setup.system, signal: controller.signal, web: true, tools,
      onText() {}, fetchImpl: recordingFetch(record), ...(setup.askOptions || {}) });
  } catch (e) { error = { message: String(e?.message || e).slice(0, 300), type: e?.type, status: e?.status }; }
  finally { clearTimeout(timer); }
  await Promise.all(record.reading);
  const seconds = (Date.now() - started - record.waitMs) / 1000;
  const usage = record.requests.map(r => r.usage);
  return { id: q.id, category: q.category, answer, error, seconds: Math.round(seconds * 10) / 10, waitSeconds: Math.round(record.waitMs / 100) / 10,
    cost: costOf(usage), proposals: setup.proposals.map(p => ({ name: p.name, comicIds: p.comicIds, missing: p.missing, sources: p.sources, doubtful: p.doubtful, notes: p.notes, replaceId: p.replaceId })),
    refs: Object.fromEntries([...new Set([...answer.matchAll(/\[\[(c\d+)\]\]/g)].map(m => m[1]))].filter(ref => setup.byRef.has(ref)).map(ref => [ref, setup.byRef.get(ref)])),
    invalidRefs: [...new Set([...answer.matchAll(/\[\[([^\]]{1,20})\]\]/g)].map(m => m[1].trim()))].filter(ref => !setup.byRef.has(ref)),
    toolCalls, requests: record.requests.map(({ status, usage, serverTools, serverResults, tools, stop, error, model }) => ({ status, model, stop, usage, serverTools, serverResults, tools, error })), retries: record.retries };
}

const results = [], startedAt = new Date().toISOString(); let spent = 0, next = 0, stopped = false;
async function worker() {
  while (next < questions.length && !stopped) {
    const q = questions[next++];
    if (spent >= budget) { stopped = true; results.push({ id: q.id, category: q.category, skipped: 'budget' }); continue; }
    const result = await runOne(q);
    spent += result.cost.total; results.push(result);
    console.log(`${result.id} ${result.error ? 'ERROR ' + result.error.message.slice(0, 80) : 'ok'} — ${result.seconds}s, US$ ${result.cost.total.toFixed(4)} (total US$ ${spent.toFixed(2)})`);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
for (const q of questions) if (!results.some(r => r.id === q.id)) results.push({ id: q.id, category: q.category, skipped: 'budget' });
results.sort((a, b) => a.id.localeCompare(b.id));
const out = { label, startedAt, finishedAt: new Date().toISOString(), model: assistant.ASSISTANT_MODEL, prices: PRICES, concurrency, budget,
  version: readFileSync(new URL('../src/index.html', import.meta.url), 'utf8').match(/IPAD · ([0-9.]+)/)?.[1] || '', totalCost: Math.round(spent * 10000) / 10000, results };
mkdirSync(here + 'results', { recursive: true });
writeFileSync(here + `results/${label}.json`, JSON.stringify(out, null, 1));
console.log(`Done: ${results.filter(r => !r.skipped && !r.error).length} answered, ${results.filter(r => r.error).length} errors, ${results.filter(r => r.skipped).length} skipped. US$ ${spent.toFixed(2)}.`);
