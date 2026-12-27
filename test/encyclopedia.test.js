import test from 'node:test';
import assert from 'node:assert/strict';
import { articleFor, findArticle, readArticle, stretches } from '../src/encyclopedia.js';
import { articleWords } from '../src/who-is.js';

const reply = value => new Response(JSON.stringify(value), { status: 200 });
// Wikipedia answering from here: `pages` by title, `found` for a search.
const wiki = ({ pages = {}, found = [], redirects = {} }) => {
  const asked = [];
  const fetchImpl = async (url, init) => {
    const { searchParams, hostname } = new URL(url); asked.push({ hostname, search: searchParams.get('srsearch'), title: searchParams.get('titles'), origin: searchParams.get('origin'), credentials: init.credentials, referrerPolicy: init.referrerPolicy });
    if (searchParams.get('list') === 'search') return reply({ query: { search: found.map(title => ({ title })) } });
    const wanted = searchParams.get('titles'), title = redirects[wanted]?.to || wanted, extract = pages[title];
    return reply({ query: { ...(redirects[wanted] ? { redirects: [{ from: wanted, ...redirects[wanted] }] } : {}), pages: [extract == null ? { title, missing: true } : { title, extract, ...(extract === 'may refer to' ? { pageprops: { disambiguation: '' } } : {}) }] } });
  };
  return { asked, fetchImpl };
};
const long = (text, times = 14) => `${text} ${'It goes on for a while. '.repeat(times)}`.trim();
const NAMOR = [
  'Namor the Sub-Mariner is a character in Marvel comics.', 'He later died in 2021 and came back.',
  '== Publication history ==', long('He first appeared in Motion Picture Funnies Weekly #1 (April 1939).'), long('In 2024 he had a new series.'),
  '== Fictional character biography ==', '=== Origins ===', long('The son of a human captain and a princess of Atlantis.'), long('He grew up under the sea.'),
  '=== 1960s ===', long('The Human Torch finds him in Fantastic Four #4 (1962).'), ...Array.from({ length: 12 }, (_, at) => long(`He fights in story number ${at}.`, 26)),
  '=== Illuminati ===', long('Mister Fantastic, Iron Man and he meet in secret.'), long('Possessed by the Phoenix, he floods Wakanda, and the Black Panther swears revenge.'), long('In New Avengers he tells the Black Panther what he did.'),
  '=== 2020s ===', long('In the King in Black event of 2021 he meets the Black Panther again.'),
  '== Other versions ==', '=== Ultimate Marvel ===', long('In Ultimate Fantastic Four he is a prisoner whom Mister Fantastic finds.'),
  '== In other media ==', long('Tenoch Huerta played him in the film with the Black Panther.'), '=== Television ===', long('A cartoon with the Black Panther.'), '== References ==', 'Nothing here.',
].join('\n');

test('an article for one comic: what is at hand, up to its year, and nothing of films or other versions', () => {
  const text = stretches({ title: 'Namor', text: NAMOR }, { about: ['Black Panther (T’Challa)', 'Mister Fantastic (Reed Richards)'], name: 'Namor (Namor McKenzie)', series: 'New Avengers', year: 2015, limit: 4200 });
  assert.ok(text.length <= 4400, String(text.length));
  assert.match(text, /^Namor the Sub-Mariner is a character/); assert.match(text, /son of a human captain/); assert.match(text, /== Illuminati ==/);
  assert.match(text, /floods Wakanda/); assert.match(text, /In New Avengers he tells/); assert.match(text, /\[…\]/);
  assert.doesNotMatch(text, /died in 2021|2024|King in Black|film|cartoon|prisoner|Nothing here/);
  assert.ok(text.indexOf('human captain') < text.indexOf('floods Wakanda') && text.indexOf('floods Wakanda') < text.indexOf('In New Avengers he tells'), 'in the article’s order');
  // The comic is that other version’s: then it counts.
  assert.match(stretches({ title: 'Namor', text: NAMOR }, { about: [], name: 'Namor', series: 'Ultimate Fantastic Four', year: 2005, limit: 4200 }), /he is a prisoner whom/);
  // A short one comes whole.
  assert.equal(stretches({ title: 'X', text: 'One.\n== Life ==\nTwo.\n== References ==\nThree.' }, {}), 'One.\n== Life ==\nTwo.'); assert.equal(stretches(null), '');
});
test('someone in a list: only their part of it', () => {
  const list = ['A list.', '== Straw Hats ==', '=== Luffy ===', 'He wants to be king.', '== Emperors ==', '=== Shanks ===', 'He gave Luffy the hat.', 'He lost an arm.', '=== Kaido ===', 'A beast.'].join('\n');
  assert.equal(stretches({ title: 'List of One Piece characters', text: list }, { about: ['Luffy'], name: 'Shanks' }), '== Shanks ==\nHe gave Luffy the hat.\nHe lost an arm.');
  assert.equal(stretches({ title: 'List of One Piece characters', section: 'Kaido', text: list }, { name: 'Kaidou' }), '== Kaido ==\nA beast.');
});

test('asked of Wikipedia: by its title, the page a shortcut leads to; never a page of meanings', async () => {
  const site = wiki({ pages: { Namor: 'Namor…', 'List of One Piece characters': '== Shanks ==\nA pirate.', Storm: 'may refer to' }, redirects: { 'Sub-Mariner': { to: 'Namor' }, Shanks: { to: 'List of One Piece characters', tofragment: 'Shanks' } } });
  assert.deepEqual(await readArticle('Sub-Mariner', site), { title: 'Namor', section: '', text: 'Namor…', url: 'https://en.wikipedia.org/wiki/Namor' });
  assert.equal((await readArticle('Shanks', site)).section, 'Shanks'); assert.equal(await readArticle('Storm', site), null); assert.equal(await readArticle('Nobody', site), null); assert.equal(await readArticle(' ', site), null);
  assert.deepEqual(site.asked[0], { hostname: 'en.wikipedia.org', search: null, title: 'Sub-Mariner', origin: '*', credentials: 'omit', referrerPolicy: 'no-referrer' });
});
test('found by searching: its own article or a list with it in, never just anything', async () => {
  const pages = { 'Moira MacTaggert': 'M.', 'Namor': 'N.', 'Gwen Stacy': 'G.', 'Gwen Stacy (The Amazing Spider-Man film series)': 'film', 'List of Marvel Comics characters: T': 'Threnody absorbs death.', 'Storm (Marvel Comics)': 'S.', 'Captain America: The Winter Soldier': 'film' };
  const find = async (name, found, hint) => (await findArticle(name, hint, wiki({ pages, found })))?.title ?? null;
  assert.equal(await find('Gwen Stacy', ['Gwen Stacy (The Amazing Spider-Man film series)', 'Gwen Stacy']), 'Gwen Stacy');
  assert.equal(await find('Namor the Sub-Mariner', ['Sub-Mariner (comic)', 'Namor']), 'Namor'); assert.equal(await find('Storm (Ororo Munroe)', ['Storm (Marvel Comics)']), 'Storm (Marvel Comics)');
  assert.equal(await find('Threnody', ['Mister Sinister', 'List of Marvel Comics characters: T']), 'List of Marvel Comics characters: T'); assert.equal(await find('Trish Tilby', ['X-Factor', 'List of Marvel Comics characters: T']), null, 'not in the list');
  assert.equal(await find('Winter Soldier', ['Captain America: The Winter Soldier']), null); assert.equal(await find('Tessa Quill', ['Neon Genesis']), null); assert.equal(await find('', ['Namor']), null);
});

test('the article for a name: kept for the session; none, busy or late is no trouble', async () => {
  const site = wiki({ pages: { Namor: NAMOR }, found: [] }), kept = new Map(), name = { name: 'Namor', who: 'Namor (Namor McKenzie)', wiki: 'Namor' };
  const article = await articleFor({ name, about: ['Black Panther'], series: 'New Avengers', year: 2015, kept, fetchImpl: site.fetchImpl });
  assert.equal(article.title, 'Namor'); assert.match(article.text, /floods Wakanda/); assert.equal(article.url, 'https://en.wikipedia.org/wiki/Namor');
  await articleFor({ name, about: [], kept, fetchImpl: site.fetchImpl }); assert.equal(site.asked.length, 1, 'not asked again');
  assert.equal(await articleFor({ name: { name: 'Tessa Quill' }, series: 'Neon Harbor', fetchImpl: site.fetchImpl }), null); assert.match(site.asked.at(-1).search, /^Tessa Quill Neon Harbor comics$/);
  assert.equal(await articleFor({ name, fetchImpl: async () => new Response('', { status: 429 }) }), null);
  const waiting = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  assert.equal(await articleFor({ name, fetchImpl: waiting, ms: 20 }), null, 'too late: written without it');
  const controller = new AbortController(); setTimeout(() => controller.abort(), 10); await assert.rejects(articleFor({ name, fetchImpl: waiting, signal: controller.signal }));
});
test('what to look for in it: who is on the page, the saga, the series and the year', () => {
  const comic = { name: 'New Avengers 33 (2015).cbr', metadata: { title: 'New Avengers 33 (2015)', series: 'New Avengers', year: '2015' } };
  assert.deepEqual(articleWords({ name: 'Namor', who: 'Namor' }, { comic, others: ['Namor', 'Black Panther (T’Challa)'], collection: { name: 'Time Runs Out' } }), { about: ['Black Panther (T’Challa)', 'Time Runs Out'], series: 'New Avengers', year: 2015 });
  assert.deepEqual(articleWords({ name: 'X' }, { comic: { name: 'X-Men Omnibus (2011).cbr', metadata: {} }, part: { label: 'Uncanny X-Men #141 (1981)' } }), { about: [], series: 'Uncanny X-Men', year: 1981 });
  assert.deepEqual(articleWords({ name: 'X' }, { comic: { name: 'X-Men Omnibus (2011).cbr', metadata: {} } }), { about: [], series: 'X-Men Omnibus (2011)', year: 2011 });
});
