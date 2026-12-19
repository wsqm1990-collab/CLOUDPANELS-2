// Deterministic checks shared by the grader and its tests.
export const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const re = pattern => new RegExp(pattern, 'i');
/** A pattern is found if it matches the text as written or without accents. */
export const found = (pattern, text) => re(pattern).test(String(text ?? '')) || re(fold(pattern)).test(fold(text));

/** Fact check by the answer key's patterns: every "all" and at least one "any". */
export function factFound(fact, text) {
  if (fact.judge) return null;
  const all = (fact.all || []).every(p => found(p, text));
  const any = !(fact.any || []).length || (fact.any || []).some(p => found(p, text));
  return all && any;
}

/** The issue number written in a title: after "#" or "nº", else the last number that is not a year. */
export function issueOf(title) {
  const text = fold(title);
  const marked = text.match(/(?:#|\bn[ºo°.]\s*|\bissue\s+|\bnumero\s+|\bedicao\s+)\s*0*(\d+)/);
  if (marked) return Number(marked[1]);
  const numbers = [...text.replace(/\((?:19|20)\d\d\)/g, ' ').matchAll(/\b0*(\d+)\b/g)].map(m => Number(m[1])).filter(n => !(n >= 1900 && n <= 2099));
  return numbers.length ? numbers.at(-1) : null;
}

/** Does a "missing" entry of a proposal name this missing item of the answer key? */
export function missingMatches(title, item) {
  if ((item.alt || []).some(p => found(p, title))) return true;
  if (item.match) return found(item.match, title);
  if (!item.series || !found(item.series, title)) return false;
  const issue = issueOf(title.replace(new RegExp(item.series.replace(/^\^\(\?!.*?\)\.\*/, ''), 'i'), ' '));
  return issue === item.issue || (issue == null && item.issueOptional === true);
}

/**
 * Scores a proposed collection against the answer key.
 * Gold items: {id} (a file of the library) or {missing, ...} (an issue the library lacks); optional ones may be left out.
 */
export function scoreCollection(proposal, question) {
  const gold = question.items.map((item, index) => ({ ...item, index }));
  const required = gold.filter(g => !g.optional);
  if (!proposal) return { proposed: false, recall: 0, precision: 0, f1: 0, order: 0, wrong: 0, wrongEditions: 0, missingFound: 0, extras: [], sequence: [] };
  // The sequence as the card shows it: each missing entry before the file it was placed before.
  const sequence = [];
  const missingBefore = new Map();
  for (const m of proposal.missing || []) { const key = m.before || ''; if (!missingBefore.has(key)) missingBefore.set(key, []); missingBefore.get(key).push(m.title); }
  for (const id of proposal.comicIds || []) { for (const title of missingBefore.get(id) || []) sequence.push({ missing: title }); sequence.push({ id }); }
  for (const [key, titles] of missingBefore) if (!key || !(proposal.comicIds || []).includes(key)) for (const title of titles) sequence.push({ missing: title });
  const used = new Set(); const extras = [];
  for (const entry of sequence) {
    const match = entry.id ? gold.find(g => g.id === entry.id && !used.has(g.index)) : gold.find(g => g.missing && !used.has(g.index) && missingMatches(entry.missing, g));
    if (match) { used.add(match.index); entry.gold = match.index; } else extras.push(entry);
  }
  // Items the answer key also accepts anywhere (an interlude a collected edition includes): neither right nor wrong.
  for (const entry of [...extras]) if (entry.missing && (question.allowed || []).some(a => missingMatches(entry.missing, a))) { entry.neutral = true; extras.splice(extras.indexOf(entry), 1); }
  const hits = required.filter(g => used.has(g.index)).length;
  const counted = sequence.filter(e => !e.neutral && (e.gold == null || !gold[e.gold].optional)).length;
  const recall = required.length ? hits / required.length : 1;
  const precision = counted ? hits / counted : 0;
  const f1 = recall + precision ? 2 * recall * precision / (recall + precision) : 0;
  const decoys = new Set(question.decoys || []);
  return { proposed: true, recall, precision, f1, order: pairOrder(sequence.filter(e => e.gold != null).map(e => e.gold)), wrong: extras.length,
    wrongEditions: extras.filter(e => e.id && decoys.has(e.id)).length, missingFound: gold.filter(g => g.missing && !g.optional && used.has(g.index)).length,
    missingTotal: required.filter(g => g.missing).length, extras: extras.map(e => e.id || 'missing: ' + e.missing), sequence: sequence.map(e => e.id || 'missing: ' + e.missing) };
}

/** Share of pairs in the right order, among the items placed (needs at least 2). */
export function pairOrder(positions) {
  if (positions.length < 2) return 0;
  let right = 0, total = 0;
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++) { total++; if (positions[i] < positions[j]) right++; }
  return right / total;
}

/** Order of the chronology items in an answer, read line by line (a cross-check of the judge's reading). */
export function orderFromLines(question, text) {
  const lines = String(text || '').split('\n');
  const position = new Map();
  lines.forEach((line, at) => {
    const keys = question.order.filter(item => item.any.some(p => found(p, line))).map(item => item.key);
    if (keys.length === 1 && !position.has(keys[0])) position.set(keys[0], at);
  });
  return [...position.entries()].sort((a, b) => a[1] - b[1]).map(([key]) => key);
}

/** Pairwise order of chronology keys against the answer key (items the answer left out are skipped). */
export function keyOrder(question, keys) {
  const goldIndex = new Map(question.order.map((item, i) => [item.key, i]));
  const seen = new Set();
  const positions = (keys || []).filter(k => goldIndex.has(k) && !seen.has(k) && seen.add(k)).map(k => goldIndex.get(k));
  return { order: pairOrder(positions), present: positions.length / question.order.length, exact: positions.length === question.order.length && pairOrder(positions) === 1 };
}
