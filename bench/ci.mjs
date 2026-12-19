#!/usr/bin/env node
// What the benchmark workflow does on GitHub, chosen by bench/job.json:
//   {"mode": "run", "label": "before", "only": "A01,B02", "concurrency": 2, "budget": 28}
//   {"mode": "grade", "runs": {"before": "<run id>", "after": "<run id>"}}
// In grade mode the results of the earlier runs are downloaded from their
// workflow runs (artifacts) before grading.
import { readFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const here = new URL('.', import.meta.url).pathname;
const job = JSON.parse(readFileSync(here + 'job.json', 'utf8'));
const summary = text => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n'); };
// The results also go into the log (compressed), where they can be read with the run's log.
function printData(file) {
  const data = gzipSync(readFileSync(here + file)).toString('base64');
  console.log(`=== DATA ${file} ${data.length} ===`);
  for (let at = 0; at < data.length; at += 8000) console.log('DATA:' + data.slice(at, at + 8000));
  console.log(`=== END ${file} ===`);
}
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', env: process.env });

// The fingerprint of the test itself (questions, answer key, test library and the program that asks):
// it must be the same for the runs that are compared.
const frozen = ['questions.jsonl', 'library.mjs', 'run.mjs', 'prices.mjs'];
const fingerprint = createHash('sha256').update(frozen.map(f => readFileSync(here + f)).join('\0')).digest('hex').slice(0, 16);
console.log('Test fingerprint:', fingerprint);
summary(`Test fingerprint: \`${fingerprint}\``);
mkdirSync(here + 'results', { recursive: true });

if (job.mode === 'run') {
  const args = ['bench/run.mjs', '--label', job.label, '--concurrency', String(job.concurrency || 2), '--budget', String(job.budget || 28)];
  if (job.only) args.push('--only', job.only);
  if (job.file) args.push('--file', job.file);
  run('node', args);
  const out = JSON.parse(readFileSync(here + `results/${job.label}.json`, 'utf8'));
  summary(`Run **${job.label}** (version ${out.version}): ${out.results.filter(r => r.answer).length} answered, US$ ${out.totalCost.toFixed(2)}.`);
  printData(`results/${job.label}.json`);
} else if (job.mode === 'grade') {
  for (const [label, id] of Object.entries(job.runs || {})) {
    if (existsSync(here + `results/${label}.json`)) continue;
    const dir = `${here}results/download-${label}`;
    run('gh', ['run', 'download', String(id), '-R', process.env.GITHUB_REPOSITORY, '-D', dir]);
    const file = (function find(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { const f = find(p); if (f) return f; } else if (e.name === `${label}.json`) return p; } return null; })(dir);
    if (!file) throw new Error(`No ${label}.json in run ${id}`);
    copyFileSync(file, here + `results/${label}.json`);
  }
  run('node', ['bench/grade.mjs', '--labels', Object.keys(job.runs).join(',')]);
  summary(readFileSync(here + 'results/report.md', 'utf8'));
  printData('results/grades.json'); printData('results/verdicts.json');
} else throw new Error('Unknown mode ' + job.mode);
