import test from 'node:test';
import assert from 'node:assert/strict';
import { findArticle, mentions, readAbout, readArticle, stretches } from '../src/encyclopedia.js';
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
  assert.match(text, /== Illuminati ==/); assert.match(text, /floods Wakanda/); assert.match(text, /In New Avengers he tells/);
  assert.doesNotMatch(text, /died in 2021|2024|King in Black|film|cartoon|prisoner|Nothing here/);
  assert.ok(text.indexOf('meet in secret') < text.indexOf('floods Wakanda') && text.indexOf('floods Wakanda') < text.indexOf('In New Avengers he tells'), 'in the article’s order');
  // The comic is that other version’s: then it counts.
  assert.match(stretches({ title: 'Namor', text: NAMOR }, { about: [], name: 'Namor', series: 'Ultimate Fantastic Four', year: 2005, limit: 4200 }), /he is a prisoner whom/);
  // In two parts: how it begins, and what leads to the comic.
  const about = { about: ['Black Panther'], name: 'Namor', series: 'New Avengers', year: 2015 }, start = stretches({ title: 'Namor', text: NAMOR }, { ...about, part: 'start', limit: 2000 }), past = stretches({ title: 'Namor', text: NAMOR }, { ...about, part: 'past', limit: 1100 });
  assert.match(start, /son of a human captain/); assert.doesNotMatch(start, /floods Wakanda/); assert.match(past, /floods Wakanda[^]*In New Avengers he tells/); assert.doesNotMatch(past, /son of a human captain/);
  // A short one comes whole.
  assert.equal(stretches({ title: 'X', text: 'One.\n== Life ==\nTwo.\n== References ==\nThree.' }, {}), 'One.\n== Life ==\nTwo.'); assert.equal(stretches(null), '');
});
test('someone in a list: only their part of it', () => {
  const list = ['A list.', '== Straw Hats ==', '=== Luffy ===', 'He wants to be king.', '== Emperors ==', '=== Shanks ===', 'He gave Luffy the hat.', 'He lost an arm.', '=== Kaido ===', 'A beast.'].join('\n');
  assert.equal(stretches({ title: 'List of One Piece characters', text: list }, { about: ['Luffy'], name: 'Shanks' }), '== Shanks ==\nHe gave Luffy the hat.\nHe lost an arm.');
  assert.equal(stretches({ title: 'List of One Piece characters', section: 'Kaido', text: list }, { name: 'Kaidou' }), '== Kaido ==\nA beast.');
  // Not in a part of its own: only what is about it, never someone else's part.
  const marvel = 'Characters.\n== Taegukgi ==\nTaegukgi met Threnody once.\n== Threnody ==\n== Tag ==\nTag is a mutant.';
  assert.equal(stretches({ title: 'List of Marvel Comics characters: T', text: marvel }, { name: 'Threnody' }), ''); assert.equal(stretches({ title: 'List of X', text: 'People.\nThrenody feeds on death.\nTag runs.' }, { name: 'Threnody' }), 'Threnody feeds on death.');
  assert.equal(stretches({ title: 'House of X', text: 'A series.\nIt sold well.\nKrakoa is a living island.\nMutants live there.\nCritics liked it.' }, { name: 'Krakoa' }), 'Krakoa is a living island.\nMutants live there.');
  assert.match(stretches({ title: 'Bucky Barnes', text: 'A sidekick.\nHe fell.' }, { name: 'Winter Soldier' }), /A sidekick/, 'someone by another name: the article as it is');
});

test('what someone else’s article says of the name: only those paragraphs, up to the comic’s year', () => {
  const panther = ['The Black Panther is a king.', '== Fictional character biography ==', long('He rules Wakanda.'), long('In Avengers vs. X-Men (2012), Namor floods Wakanda.'), long('He swears to kill Namor when it is over.'), long('In 2019 he meets Namor at the bottom of the sea.'), '== In other media ==', long('Namor attacks Wakanda in the film.')].join('\n');
  const text = mentions({ title: 'Black Panther (character)', text: panther }, { name: 'Namor (Namor the Sub-Mariner)', year: 2015 });
  assert.match(text, /^== Fictional character biography ==\nIn Avengers vs\. X-Men \(2012\), Namor floods[^]*He swears to kill Namor/); assert.doesNotMatch(text, /rules Wakanda|bottom of the sea|film/);
  assert.match(mentions({ title: 'P', text: panther }, { name: 'Namor', year: 2015, limit: 400 }), /2012/, 'little room: the years just before the comic first');
  assert.equal(mentions({ title: 'P', text: panther }, { name: 'Magneto' }), ''); assert.equal(mentions(null, { name: 'Namor' }), '');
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

test('what there is on a name: its article and what the one speaking’s says of it; none, busy or late is no trouble', async () => {
  const site = wiki({ pages: { Namor: NAMOR, 'Black Panther (character)': `A king.\n${long('Namor flooded his country in 2012.')}` }, found: [] }), kept = new Map(), name = { name: 'Namor', who: 'Namor (Namor McKenzie)', wiki: 'Namor' };
  const people = [{ name: 'T’Challa', who: 'Black Panther (T’Challa)', wiki: 'Black Panther (character)' }, { who: 'Nobody', wiki: 'Nobody' }], asked = { name, people, about: ['Black Panther (T’Challa)'], series: 'New Avengers', year: 2015, kept, fetchImpl: site.fetchImpl };
  const found = await readAbout(asked);
  assert.equal(found.title, 'Namor'); assert.equal(found.url, 'https://en.wikipedia.org/wiki/Namor'); assert.match(found.start, /son of a human captain/); assert.match(found.past, /floods Wakanda/); assert.equal(found.known, NAMOR);
  assert.equal(found.people.length, 1); assert.equal(found.people[0].name, 'Black Panther (T’Challa)'); assert.match(found.people[0].text, /^Namor flooded his country in 2012/);
  const times = site.asked.length; await readAbout(asked); assert.equal(site.asked.length, times, 'the same articles are not asked for again');
  assert.equal(await readAbout({ name: { name: 'Tessa Quill' }, series: 'Neon Harbor', fetchImpl: site.fetchImpl }), null); assert.match(site.asked.at(-1).search, /^Tessa Quill Neon Harbor comics$/);
  assert.equal(await readAbout({ name, fetchImpl: async () => new Response('', { status: 429 }) }), null);
  const waiting = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  assert.equal(await readAbout({ name, fetchImpl: waiting, ms: 20 }), null, 'too late: written without it');
  const controller = new AbortController(); setTimeout(() => controller.abort(), 10); await assert.rejects(readAbout({ name, fetchImpl: waiting, signal: controller.signal }));
  // What did not come is asked for again the next time.
  const later = new Map(); assert.equal(await readAbout({ name, kept: later, fetchImpl: async () => new Response('', { status: 503 }) }), null); assert.equal((await readAbout({ name, kept: later, fetchImpl: site.fetchImpl })).title, 'Namor');
});
test('what to look for: who is on the page, first in the balloon; the saga, the series and the year', () => {
  const comic = { name: 'New Avengers 33 (2015).cbr', metadata: { title: 'New Avengers 33 (2015)', series: 'New Avengers', year: '2015' } };
  const people = [{ name: 'Black Panther', who: 'Black Panther (T’Challa)', wiki: 'Black Panther (character)' }, { name: 'Namor', who: 'Namor' }, { name: 'Reed', who: 'Mister Fantastic', wiki: 'Mister Fantastic' }, { name: 'Old man', who: 'Old man' }, { name: 'Beast', who: 'Beast', wiki: 'Beast (Marvel Comics)' }];
  const words = articleWords({ name: 'Namor', who: 'Namor' }, { comic, people, collection: { name: 'Time Runs Out' } });
  assert.deepEqual(words.people.map(person => person.wiki), ['Black Panther (character)', 'Mister Fantastic']); assert.deepEqual(words.about, ['Black Panther (T’Challa)', 'Mister Fantastic', 'Old man', 'Beast', 'Time Runs Out']); assert.deepEqual([words.series, words.year], ['New Avengers', 2015]);
  const volume = articleWords({ name: 'X' }, { comic: { name: 'X-Men Omnibus (2011).cbr', metadata: {} }, part: { label: 'Uncanny X-Men #141 (1981)' } }); assert.deepEqual([volume.series, volume.year], ['Uncanny X-Men', 1981]);
  const plain = articleWords({ name: 'X' }, { comic: { name: 'X-Men Omnibus (2011).cbr', metadata: {} } }); assert.deepEqual([plain.series, plain.year, plain.people, plain.about], ['X-Men Omnibus (2011)', 2011, [], []]);
});
