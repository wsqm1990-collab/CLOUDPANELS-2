#!/usr/bin/env node
// Grades benchmark runs against the verified answer key and compares them.
//
//   ANTHROPIC_API_KEY=... node bench/grade.mjs --labels before,after
//
// Reads bench/results/<label>.json; writes bench/results/grades.json and
// bench/results/report.md. Each answer is read by a judge model that does not
// know which version wrote it (answers of all versions are mixed in a fixed,
// shuffled order); collections are scored by code from the proposed cards.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { library } from './library.mjs';
import { costOf } from './prices.mjs';
import { found, factFound, scoreCollection, keyOrder, orderFromLines } from './match.mjs';

const here = new URL('.', import.meta.url).pathname;
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? 'true' : all[i + 1]]] : pairs), []));
const labels = (args.labels || 'before,after').split(',').filter(label => existsSync(here + `results/${label}.json`));
if (!labels.length) { console.error('No results to grade.'); process.exit(2); }
const JUDGE_MODEL = args.judge || 'claude-opus-5-5';
const key = process.env.ANTHROPIC_API_KEY || '';
const questions = readFileSync(here + 'questions.jsonl', 'utf8').trim().split('\n').map(line => JSON.parse(line));
const byId = new Map(questions.map(q => [q.id, q]));
const runs = Object.fromEntries(labels.map(label => [label, JSON.parse(readFileSync(here + `results/${label}.json`, 'utf8'))]));
const pathOf = new Map(library.comics.map(c => [c.id, c.path]));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---- The judge ---------------------------------------------------------------
const JUDGE_SYSTEM = `You grade answers of a comic-book assistant against a VERIFIED answer key. The answer key is correct; do not use your own memory to overrule it.
The question was asked in Portuguese; the answer may be in English. Translations, paraphrases and extra correct detail are fine.
References like [[c12 → path]] are buttons that open a file of the user's library; the path after the arrow tells you which file the answer pointed to.
Return ONLY a JSON object, no other text.`;

function expandRefs(text, refs) {
  return String(text || '').replace(/\[\[(c\d+)\]\]/g, (all, ref) => refs?.[ref] ? `[[${ref} → ${pathOf.get(refs[ref]) || refs[ref]}]]` : `[[${ref} → (not a code of the library)]]`);
}

function judgePrompt(q, result) {
  const answer = expandRefs(result.answer, result.refs);
  const lines = [`QUESTION (${q.id}): ${q.question}`, ''];
  let format;
  if (q.category === 'edition') {
    const files = ids => ids.map(id => `  - ${pathOf.get(id)}`).join('\n') || '  (none)';
    lines.push('ANSWER KEY:', q.edition.expect, '', 'Files of the library that are the right answer:', files(q.edition.targets), ...(q.edition.optional?.length ? ['Files that may also be mentioned (optional):', files(q.edition.optional)] : []),
      'Files that are NOT the answer (similar editions):', files(q.edition.decoys));
    format = `{"edition": "correct" | "partial" | "wrong" | "missing", "contradictions": [{"claim": "...", "why": "..."}]}
"correct": the answer identifies the right file(s) of the library (by its [[code]] or by an unambiguous description of its folder/file) AND explains it consistently with the key. "partial": right file(s) but an important part of the key is missing, or only some of the files asked. "wrong": it points to a wrong file or states the key wrongly. "missing": it does not answer.`;
  } else if (q.category === 'chronology') {
    lines.push('ANSWER KEY (in the correct order):', ...q.order.map((item, i) => `  ${i + 1}. key "${item.key}" — ${item.date}`));
    format = `{"order": ["key", ...], "dates": {"<key>": "correct" | "partial" | "missing" | "wrong"}, "contradictions": [{"claim": "...", "why": "..."}]}
"order": the keys of the items in the order the answer finally gives them (use the keys above; leave out items the answer does not place).
"dates": for each key, whether the date or year the answer gives matches the key ("missing" if it gives none; "partial" if only roughly or with a hedge between alternatives).`;
  } else if (q.category === 'collection') {
    const card = result.proposals?.length ? result.proposals.at(-1) : null;
    lines.push('ANSWER KEY:', q.note, '', 'The collection the assistant proposed (scored separately):', card ? [...card.comicIds.map(id => `  - ${pathOf.get(id) || id}`), ...(card.missing || []).map(m => `  - (missing) ${m.title}`)].join('\n') : '  (no collection was proposed)');
    format = `{"contradictions": [{"claim": "...", "why": "..."}]}`;
  } else {
    lines.push('ANSWER KEY (facts the answer must state):', ...q.facts.map(f => `  - "${f.id}": ${f.text}`), ...(q.notes ? ['Notes (accepted alternatives and context):', '  ' + q.notes] : []));
    format = `{"facts": {"<fact id>": "correct" | "partial" | "missing" | "wrong"}, "contradictions": [{"claim": "...", "why": "..."}]}
"correct": stated in agreement with the key (a value allowed by the notes is also correct). "partial": only part of it (e.g. one of two creators) or hedged between alternatives. "missing": not stated. "wrong": stated in a way that contradicts the key.`;
  }
  lines.push('', 'ANSWER TO GRADE:', '<<<', answer || '(empty answer)', '>>>', '', 'Reply with this JSON:', format,
    `"contradictions": every distinct statement in the answer that contradicts the answer key (a wrong number, date, name, creator, file, or accepting a false premise). Do NOT list statements the key does not cover, and do not list omissions. Each wrong statement once.`);
  return lines.join('\n');
}

async function judge(q, result) {
  if (!result.answer) return { skipped: true };
  const body = { model: JUDGE_MODEL, max_tokens: 6000, system: JUDGE_SYSTEM, messages: [{ role: 'user', content: judgePrompt(q, result) }] };
  for (let attempt = 0; attempt < 6; attempt++) {
    let response;
    try { response = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) }); }
    catch { await wait(5000 * (attempt + 1)); continue; }
    if ([429, 500, 502, 503, 504, 529].includes(response.status)) { await response.text().catch(() => {}); await wait(Math.min(90, Number(response.headers.get('retry-after')) || 8 * 2 ** attempt) * 1000); continue; }
    const json = await response.json().catch(() => null);
    if (!response.ok) return { error: json?.error?.message || `HTTP ${response.status}` };
    const text = (json.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const start = text.indexOf('{'), end = text.lastIndexOf('}');
    try { return { ...JSON.parse(text.slice(start, end + 1)), usage: json.usage }; }
    catch { if (json.stop_reason === 'max_tokens') body.max_tokens = 12000; }
  }
  return { error: 'The judge did not answer in JSON.' };
}

// ---- Scores per answer --------------------------------------------------------
const verdictScore = { correct: 1, partial: 0.5, missing: 0, wrong: 0 };
function score(q, result, verdict) {
  const out = { id: q.id, category: q.category, answered: Boolean(result.answer) && !result.error, seconds: result.seconds, cost: result.cost?.total ?? null };
  if (!out.answered) return { ...out, correct: false, coverage: 0, incorrect: 0, clean: false, ...(q.category === 'collection' ? { collection: 0, order: 0 } : {}), ...(q.category === 'chronology' ? { order: 0 } : {}), ...(q.category === 'edition' ? { edition: 0 } : {}) };
  const contradictions = Array.isArray(verdict?.contradictions) ? verdict.contradictions.length : 0;
  const invented = (result.invalidRefs || []).length;
  out.contradictions = contradictions; out.invented = invented; out.judgeError = verdict?.error || null;
  if (['fact', 'adaptation', 'other'].includes(q.category)) {
    const facts = q.facts.map(f => ({ id: f.id, judge: verdict?.facts?.[f.id] || 'missing', pattern: factFound(f, result.answer) }));
    out.facts = facts;
    out.coverage = facts.reduce((s, f) => s + (verdictScore[f.judge] ?? 0), 0) / facts.length;
    out.correct = facts.every(f => f.judge === 'correct') && !contradictions;
    out.incorrect = contradictions + invented;
    out.agreement = facts.filter(f => f.pattern != null).map(f => (f.judge === 'correct' || f.judge === 'partial') === f.pattern);
  } else if (q.category === 'edition') {
    const cited = new Set(Object.values(result.refs || {}));
    out.citesTargets = q.edition.targets.every(id => cited.has(id)); out.citesDecoys = q.edition.decoys.filter(id => cited.has(id)).length;
    out.verdict = verdict?.edition || 'missing';
    out.edition = verdictScore[out.verdict] ?? 0;
    out.coverage = out.edition;
    out.correct = out.verdict === 'correct' && !contradictions;
    out.incorrect = contradictions + invented;
  } else if (q.category === 'collection') {
    const card = result.proposals?.length ? result.proposals.at(-1) : null;
    const c = scoreCollection(card, q);
    Object.assign(out, { proposed: c.proposed, recall: c.recall, precision: c.precision, f1: c.f1, order: c.order, wrongItems: c.wrong, wrongEditions: c.wrongEditions, missingFound: c.missingFound, missingTotal: c.missingTotal, extras: c.extras, sequence: c.sequence,
      doubtful: card?.doubtful?.length || 0, sources: card?.sources?.length || 0 });
    out.collection = c.f1 * c.order;
    out.coverage = c.recall;
    out.correct = c.proposed && c.recall === 1 && c.wrong === 0 && c.order === 1 && !contradictions;
    out.incorrect = contradictions + invented + c.wrong;
  } else if (q.category === 'chronology') {
    const judged = keyOrder(q, verdict?.order);
    const lines = keyOrder(q, orderFromLines(q, result.answer));
    out.order = judged.order; out.present = judged.present; out.orderByLines = lines.order;
    out.dates = verdict?.dates || {};
    out.coverage = q.askDates ? q.order.reduce((s, item) => s + (verdictScore[out.dates[item.key]] ?? 0), 0) / q.order.length : judged.present;
    out.correct = judged.exact && !contradictions && (!q.askDates || q.order.every(item => out.dates[item.key] === 'correct'));
    out.incorrect = contradictions + invented;
  }
  out.clean = out.incorrect === 0;
  return out;
}

// ---- Summary per version -------------------------------------------------------
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
const median = list => { if (!list.length) return 0; const s = [...list].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function summarize(scores, run) {
  const of = category => scores.filter(s => s.category === category);
  const answered = scores.filter(s => s.answered);
  const metrics = {
    precision: 100 * mean(scores.map(s => s.correct ? 1 : 0)),
    incorrectTotal: scores.reduce((sum, s) => sum + (s.incorrect || 0), 0),
    cleanAnswers: 100 * mean(scores.map(s => s.clean ? 1 : 0)),
    coverage: 100 * mean(scores.map(s => s.coverage || 0)),
    collectionQuality: 100 * mean(of('collection').map(s => s.collection || 0)),
    chronology: 100 * mean([...of('chronology'), ...of('collection')].map(s => s.order || 0)),
    editionId: 100 * mean(of('edition').map(s => s.edition || 0)),
    wrongEditionsInCollections: of('collection').reduce((sum, s) => sum + (s.wrongEditions || 0), 0),
    secondsMean: mean(answered.map(s => s.seconds)), secondsMedian: median(answered.map(s => s.seconds)),
    costMean: mean(answered.map(s => s.cost || 0)), costTotal: run.totalCost,
    answered: answered.length, errors: scores.filter(s => !s.answered).length,
    searches: mean(run.results.filter(r => r.cost).map(r => r.cost.searches)), pagesRead: mean(run.results.filter(r => r.cost).map(r => r.cost.fetches)),
  };
  metrics.overall = mean([metrics.precision, metrics.cleanAnswers, metrics.coverage, metrics.collectionQuality, metrics.chronology, metrics.editionId]);
  metrics.byCategory = Object.fromEntries(['fact', 'edition', 'collection', 'chronology', 'adaptation', 'other'].map(c => [c, { precision: 100 * mean(of(c).map(s => s.correct ? 1 : 0)), coverage: 100 * mean(of(c).map(s => s.coverage || 0)), incorrect: of(c).reduce((sum, s) => sum + (s.incorrect || 0), 0) }]));
  metrics.byDifficulty = Object.fromEntries(['easy', 'medium', 'hard'].map(d => [d, 100 * mean(scores.filter(s => byId.get(s.id).difficulty === d).map(s => s.correct ? 1 : 0))]));
  const agreement = scores.flatMap(s => s.agreement || []);
  metrics.patternAgreement = agreement.length ? 100 * mean(agreement.map(a => a ? 1 : 0)) : null;
  const orderPairs = of('chronology').filter(s => s.answered);
  metrics.orderAgreement = orderPairs.length ? 100 * mean(orderPairs.map(s => Math.abs(s.order - s.orderByLines) < 1e-9 ? 1 : 0)) : null;
  return metrics;
}

// ---- Run ------------------------------------------------------------------------
const jobs = [];
for (const label of labels) for (const result of runs[label].results) if (byId.has(result.id)) jobs.push({ label, result });
// A fixed shuffle, so the judge never sees one version's answers in a row.
let seed = 20261219; const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = jobs.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
const verdicts = {}, judgedNow = new Set(); let next = 0, judgeUsage = [];
const cachePath = here + 'results/verdicts.json';
const cached = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
async function worker() {
  while (next < jobs.length) {
    const { label, result } = jobs[next++];
    const id = `${label}/${result.id}`;
    verdicts[id] = cached[id] && !cached[id].error ? cached[id] : key ? await judge(byId.get(result.id), result) : { error: 'no key' };
    if (!(cached[id] && !cached[id].error)) judgedNow.add(result.id);
    if (verdicts[id].usage) judgeUsage.push(verdicts[id].usage);
    process.stdout.write('.');
  }
}
await Promise.all(Array.from({ length: Math.min(4, Number(args.concurrency) || 3) }, worker));
console.log();
writeFileSync(cachePath, JSON.stringify(verdicts, null, 1));
const grades = {}, summaries = {};
for (const label of labels) {
  grades[label] = questions.map(q => score(q, runs[label].results.find(r => r.id === q.id) || { id: q.id, error: { message: 'not run' } }, verdicts[`${label}/${q.id}`]));
  summaries[label] = summarize(grades[label], runs[label]);
}
const judgeCost = costOf(judgeUsage, JUDGE_MODEL);
writeFileSync(here + 'results/grades.json', JSON.stringify({ labels, judge: JUDGE_MODEL, judgeCost, summaries, grades, versions: Object.fromEntries(labels.map(l => [l, runs[l].version])) }, null, 1));

// ---- Report ------------------------------------------------------------------------
const [a, b] = labels;
const pct = (before, after, lowerIsBetter = false) => before === 0 ? (after === 0 ? '0%' : '—') : `${((lowerIsBetter ? before - after : after - before) / before * 100).toFixed(1)}%`;
const n = (v, d = 1) => v == null ? '—' : Number(v).toFixed(d);
const rows = [
  ['Precisão das respostas (% totalmente certas)', 'precision', false, 1],
  ['Informações incorretas (total nas 100)', 'incorrectTotal', true, 0],
  ['Respostas sem nenhuma informação incorreta (%)', 'cleanAnswers', false, 1],
  ['Abrangência (% do gabarito coberto)', 'coverage', false, 1],
  ['Qualidade das coleções (0–100)', 'collectionQuality', false, 1],
  ['Ordem cronológica (% de pares na ordem certa)', 'chronology', false, 1],
  ['Identificação de edições (%)', 'editionId', false, 1],
  ['Tempo de resposta (média, s)', 'secondsMean', true, 1],
  ['Custo por pesquisa (média, US$)', 'costMean', true, 4],
  ['Resultado geral (média das 6 notas de qualidade)', 'overall', false, 1],
];
const report = [`# Benchmark da IA de HQs`, '', `Versões: ${labels.map(l => `${l} = ${runs[l].version}`).join(', ')} · juiz: ${JUDGE_MODEL} (custo do juiz US$ ${judgeCost.total.toFixed(2)})`, ''];
if (b) {
  report.push(`| Categoria | ${a} | ${b} | Melhoria |`, '|---|---|---|---|');
  for (const [name, k, lower, d] of rows) report.push(`| ${name} | ${n(summaries[a][k], d)} | ${n(summaries[b][k], d)} | ${pct(summaries[a][k], summaries[b][k], lower)} |`);
} else {
  report.push(`| Categoria | ${a} |`, '|---|---|');
  for (const [name, k, , d] of rows) report.push(`| ${name} | ${n(summaries[a][k], d)} |`);
}
report.push('', `Julgadas agora: ${judgedNow.size === questions.length ? 'todas' : [...judgedNow].sort().join(', ') || 'nenhuma (veredictos anteriores)'}`,
  `Respondidas: ${labels.map(l => `${l} ${summaries[l].answered}/100 (erros ${summaries[l].errors})`).join(' · ')}`,
  `Concordância juiz × padrões do gabarito: ${labels.map(l => `${l} ${n(summaries[l].patternAgreement)}% (fatos), ${n(summaries[l].orderAgreement)}% (ordens)`).join(' · ')}`, '');
for (const label of labels) report.push(`Por tipo (${label}): ` + Object.entries(summaries[label].byCategory).map(([c, v]) => `${c} ${n(v.precision)}% certas / ${n(v.coverage)}% cobertura / ${v.incorrect} erradas`).join(' · '));
writeFileSync(here + 'results/report.md', report.join('\n') + '\n');
console.log(report.join('\n'));
