#!/usr/bin/env node
// What the benchmark workflow does on GitHub, chosen by bench/job.json:
//   {"mode": "run", "label": "before", "only": "A01,B02", "concurrency": 2, "budget": 28}
//   {"mode": "grade", "runs": {"before": "<run id>", "after": "<run id>"}}
//   {"mode": "browser", "script": "test/e2e/volume-reading.real.cjs", "data": "results/volume-real.json"}
//   {"mode": "script", "script": "bench/who.mjs", "args": ["--only", "gwen"], "data": "results/who.json"}
// In grade mode the results of the earlier runs are downloaded from their
// workflow runs (artifacts) before grading.
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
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
  // A version's results may come from more than one run of the same code (a run
  // stopped part-way and the rest run later): {"after": [{"run": id, "file": "after.json"}, ...]}.
  const find = (d, name) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { const f = find(p, name); if (f) return f; } else if (e.name === name) return p; } return null; };
  for (const [label, spec] of Object.entries(job.runs || {})) {
    if (existsSync(here + `results/${label}.json`)) continue;
    const parts = Array.isArray(spec) ? spec : [{ run: spec, file: `${label}.json` }];
    let merged = null;
    for (const [at, part] of parts.entries()) {
      const dir = `${here}results/download-${label}-${at}`;
      run('gh', ['run', 'download', String(part.run), '-R', process.env.GITHUB_REPOSITORY, '-D', dir]);
      const file = find(dir, part.file);
      if (!file) throw new Error(`No ${part.file} in run ${part.run}`);
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (!merged) { merged = { ...data, label, parts: [] }; merged.results = []; }
      merged.parts.push({ run: part.run, file: part.file, startedAt: data.startedAt, totalCost: data.totalCost });
      for (const result of data.results) {
        const at = merged.results.findIndex(r => r.id === result.id);
        if (at < 0) merged.results.push(result);
        else if (!merged.results[at].answer && result.answer) merged.results[at] = result;
      }
    }
    merged.totalCost = merged.parts.reduce((sum, p) => sum + p.totalCost, 0);
    merged.results.sort((a, b) => a.id.localeCompare(b.id));
    console.log(`${label}: ${merged.results.filter(r => r.answer).length} answered from ${parts.length} run(s).`);
    writeFileSync(here + `results/${label}.json`, JSON.stringify(merged, null, 1));
  }
  // The judge's verdicts of an earlier grading can be kept, judging again only the
  // questions whose answer key was corrected since (for every version alike).
  if (job.verdictsFrom) {
    const dir = `${here}results/download-verdicts`;
    run('gh', ['run', 'download', String(job.verdictsFrom), '-R', process.env.GITHUB_REPOSITORY, '-D', dir]);
    const kept = JSON.parse(readFileSync(find(dir, 'verdicts.json'), 'utf8'));
    for (const id of Object.keys(kept)) if ((job.rejudge || []).includes(id.split('/')[1])) delete kept[id];
    console.log(`Kept ${Object.keys(kept).length} verdicts from run ${job.verdictsFrom}; judging again: ${(job.rejudge || []).join(', ')}.`);
    writeFileSync(here + 'results/verdicts.json', JSON.stringify(kept));
  }
  run('node', ['bench/grade.mjs', '--labels', Object.keys(job.runs).join(',')]);
  summary(readFileSync(here + 'results/report.md', 'utf8'));
  printData('results/grades.json'); printData('results/verdicts.json');
} else if (job.mode === 'browser') {
  // A browser check of the built app with the real AI (e.g. test/e2e/volume-reading.real.cjs).
  run('npm', ['install', '--no-audit', '--no-fund']);
  run('npm', ['run', 'build']);
  run('npm', ['install', '--no-save', '--no-audit', '--no-fund', 'playwright@1']);
  run('npx', ['playwright', 'install', '--with-deps', 'chromium']);
  const { spawn } = await import('node:child_process');
  const server = spawn('python3', ['-m', 'http.server', '8099'], { cwd: 'dist', stdio: 'ignore' });
  await new Promise(resolve => setTimeout(resolve, 2000));
  let failed = null;
  try { execFileSync('node', [job.script], { stdio: 'inherit', env: { ...process.env, CLOUDPANELS_URL: 'http://127.0.0.1:8099/index.html' } }); }
  catch (error) { failed = error; }
  finally { server.kill(); }
  if (job.data && existsSync(here + job.data)) printData(job.data);
  if (failed) process.exitCode = 1;
} else if (job.mode === 'script') {
  // A check of one part of the app's code with the real AI (e.g. bench/who.mjs).
  let failed = null;
  try { run('node', [job.script, ...(job.args || [])]); } catch (error) { failed = error; }
  if (job.data && existsSync(here + job.data)) printData(job.data);
  if (failed) process.exitCode = 1;
} else throw new Error('Unknown mode ' + job.mode);
