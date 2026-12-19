// The test library used by the benchmark: the folders and files of a MEGA
// library as the app would index them, with the details (ComicInfo) a CBZ
// file would carry. It is the same for the "before" and the "after" runs.
// Every comic has a stable id; the answer key refers to these ids.
import { parseMetadata } from '../src/store.js';

const comics = [];
const details = {};
const sizeFor = (kind, n) => {
  // Plausible sizes (bytes), stable per file.
  const base = { issue: 28, album: 62, tpb: 240, omnibus: 900, manga: 95, gn: 70 }[kind] || 30;
  return Math.round((base + ((n * 7919) % 23)) * 1024 * 1024);
};
let counter = 0;
function add(id, path, { kind = 'issue', pages, info, chapters } = {}) {
  counter++;
  const name = path.split('/').pop();
  const format = name.split('.').pop().toLowerCase();
  comics.push({ id, name, path, size: sizeFor(kind, counter), source: 'mega', format, metadata: parseMetadata(name, path) });
  if (format === 'cbz') details[id] = { pages: pages ?? ({ issue: 24 + (counter % 13), album: 48 + (counter % 17), tpb: 160, omnibus: 1100, manga: 200 + (counter % 40), gn: 52 }[kind] || 30), ...(info || {}), ...(chapters ? { chapters } : {}) };
}
const pad = (n, width) => String(n).padStart(width, '0');

// ---- Marvel ------------------------------------------------------------------
for (let n = 1; n <= 12; n++) if (n !== 7) add(`sw84-${pad(n, 2)}`, `Marvel/Clássicos/Secret Wars/Secret Wars ${pad(n, 2)}.cbz`,
  { info: { series: 'Marvel Super-Heroes Secret Wars', volume: '1984', issue: String(n), year: n <= 8 ? '1984' : '1985', publisher: 'Marvel' } });
for (let n = 0; n <= 9; n++) add(`sw15-${pad(n, 2)}`, `Marvel/Eventos/Secret Wars/Secret Wars ${pad(n, 3)}${n === 0 ? ' (FCBD)' : ''}.cbz`,
  { info: { series: 'Secret Wars', volume: '2015', issue: String(n), year: n <= 7 ? '2015' : '2016', publisher: 'Marvel' } });
for (let n = 1; n <= 7; n++) if (n !== 4) add(`cw06-${n}`, `Marvel/Eventos/Civil War (2006)/Civil War 0${n} (2006).cbz`);
add('cwfl-01', 'Marvel/Eventos/Civil War (2006)/Tie-ins/Civil War - Front Line 01 (2006).cbz');
for (let n = 1; n <= 8; n++) add(`cw2-${n}`, `Marvel/Eventos/Civil War II (2016)/Civil War II 00${n} (2016).cbz`);
for (let n = 1; n <= 8; n++) add(`hom-${n}`, `Marvel/Eventos/House of M (2005)/House of M 0${n} (2005).cbz`);
add('homav-01', 'Marvel/Eventos/House of M - Avengers (2007)/House of M - Avengers 01 (2007).cbz');
for (let n = 0; n <= 12; n++) add(`avx-${pad(n, 2)}`, `Marvel/Eventos/Avengers vs. X-Men (2012)/Avengers vs. X-Men ${pad(n, 3)} (2012).cbz`);
for (let n = 1; n <= 6; n++) add(`avxvs-${n}`, `Marvel/Eventos/AvX - VS (2012)/AvX - VS 00${n} (2012).cbz`);
for (let n = 1; n <= 6; n++) add(`ig-${n}`, `Marvel/Cósmico/Infinity Gauntlet (1991)/Infinity Gauntlet 00${n} (1991).cbz`);
for (let n = 1; n <= 6; n++) add(`iw-${n}`, `Marvel/Cósmico/Infinity War (1992)/Infinity War 00${n} (1992).cbz`);
for (let n = 1; n <= 2; n++) add(`tq-${n}`, `Marvel/Cósmico/Thanos Quest (1990)/Thanos Quest 0${n} (1990).cbz`);
for (let n = 129; n <= 143; n++) add(`uxm-${n}`, `Marvel/X-Men/Uncanny X-Men (1963)/Uncanny X-Men ${n} (${n <= 138 ? 1980 : 1981}).cbz`);
add('xm63-001', 'Marvel/X-Men/X-Men (1963)/X-Men 001.cbz', { info: { series: 'X-Men', volume: '1963', issue: '1', year: '1963', publisher: 'Marvel' } });
add('xm91-001', 'Marvel/X-Men/X-Men (1991)/X-Men 001.cbz', { info: { series: 'X-Men', volume: '1991', issue: '1', year: '1991', publisher: 'Marvel' } });
add('asm63-001', 'Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man 001 (1963).cbz');
add('asm63-ann1', 'Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man Annual 001 (1964).cbz');
add('asm63-036', 'Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man 036 (1966).cbz');
add('asm63-129', 'Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man 129 (1974).cbz');
for (let n = 292; n <= 295; n++) add(`asm63-${n}`, `Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man ${n} (1987).cbz`);
for (let n = 298; n <= 300; n++) add(`asm63-${n}`, `Marvel/Spider-Man/Amazing Spider-Man (1963)/The Amazing Spider-Man ${n} (1988).cbz`);
add('asm99-036', 'Marvel/Spider-Man/Amazing Spider-Man (1999)/Amazing Spider-Man 036.cbz', { info: { series: 'The Amazing Spider-Man', volume: '1999', issue: '36', year: '2001', publisher: 'Marvel' } });
add('asm18-001', 'Marvel/Spider-Man/Amazing Spider-Man (2018)/Amazing Spider-Man 001.cbz', { info: { series: 'Amazing Spider-Man', volume: '2018', issue: '1', year: '2018', publisher: 'Marvel' } });
for (const n of [130, 131, 133]) add(`pps76-${n}`, `Marvel/Spider-Man/Peter Parker, The Spectacular Spider-Man (1976)/Spectacular Spider-Man ${n} (1987).cbz`);
for (let n = 30; n <= 33; n++) add(`web85-${n}`, `Marvel/Spider-Man/Web of Spider-Man (1985)/Web of Spider-Man 0${n} (1987).cbz`);
for (let n = 88; n <= 106; n++) add(`hulk99-${pad(n, 3)}`, `Marvel/Hulk/Incredible Hulk (1999)/Incredible Hulk ${pad(n, 3)} (${n <= 94 ? 2006 : 2007}).cbz`);
for (let n = 1; n <= 5; n++) add(`wwh-${n}`, `Marvel/Hulk/World War Hulk (2007)/World War Hulk 00${n} (2007).cbz`);
for (let n = 180; n <= 182; n++) add(`hulk68-${n}`, `Marvel/Hulk/Incredible Hulk (1968)/The Incredible Hulk ${n} (1974).cbz`);
add('wolv82-1', 'Marvel/Wolverine/Wolverine (1982)/Wolverine 01 (1982).cbz');
for (let n = 54; n <= 56; n++) add(`im68-0${n}`, `Marvel/Iron Man/Iron Man (1968)/Iron Man 0${n}.cbz`, { info: { series: 'Iron Man', volume: '1968', issue: String(n), year: '1973', publisher: 'Marvel' } });
add('im98-055', 'Marvel/Iron Man/Iron Man (1998)/Iron Man 055.cbz', { info: { series: 'Iron Man', volume: '1998', issue: '55', year: '2002', publisher: 'Marvel' } });
for (const n of [168, 180, 181, 182]) add(`dd64-${n}`, `Marvel/Daredevil/Daredevil (1964)/Daredevil ${n}.cbr`);
add('av63-001', 'Marvel/Avengers/Avengers (1963)/The Avengers 001 (1963).cbz');
add('ff61-001', 'Marvel/Fantastic Four/Fantastic Four (1961)/Fantastic Four 001 (1961).cbz');

// ---- DC ----------------------------------------------------------------------
for (let n = 1; n <= 12; n++) add(`coie-${pad(n, 2)}`, `DC/Crisis on Infinite Earths (1985)/Crisis on Infinite Earths ${pad(n, 2)} (${n <= 9 ? 1985 : 1986}).cbz`);
for (let n = 1; n <= 12; n++) add(`wm-${pad(n, 2)}`, `DC/Watchmen/Watchmen (1986)/Watchmen ${pad(n, 2)} (${n <= 4 ? 1986 : 1987}).cbz`);
add('bwm-min-01', 'DC/Watchmen/Before Watchmen/Before Watchmen - Minutemen 01 (2012).cbz');
for (let n = 1; n <= 3; n++) add(`clock-${pad(n, 2)}`, `DC/Watchmen/Doomsday Clock (2017)/Doomsday Clock 0${n} (${n === 1 ? 2017 : 2018}).cbz`);
for (let n = 400; n <= 410; n++) if (n !== 406) add(`bat-${n}`, `DC/Batman/Batman (1940)/Batman ${n} (${n <= 403 ? 1986 : 1987}).cbz`);
for (let n = 492; n <= 500; n++) add(`bat-${n}`, `DC/Batman/Batman (1940)/Batman ${n} (1993).cbz`);
for (let n = 605; n <= 620; n++) add(`bat-${n}`, `DC/Batman/Batman (1940)/Batman ${n} (${n <= 610 ? 2002 : 2003}).cbz`);
add('det37-027', 'DC/Batman/Detective Comics (1937)/Detective Comics 027.cbz', { info: { series: 'Detective Comics', volume: '1937', issue: '27', year: '1939', publisher: 'DC' } });
add('det37-664', 'DC/Batman/Detective Comics (1937)/Detective Comics 664 (1993).cbz');
add('det11-027', 'DC/Batman/Detective Comics (2011)/Detective Comics 027.cbz', { info: { series: 'Detective Comics', volume: '2011', issue: '27', year: '2014', publisher: 'DC' } });
for (let n = 1; n <= 13; n++) if (n !== 9) add(`tlh-${pad(n, 2)}`, `DC/Batman/Batman - The Long Halloween (1996)/Batman - The Long Halloween ${pad(n, 2)} (${n <= 1 ? 1996 : 1997}).cbz`);
add('kj-1988', 'DC/Batman/Graphic Novels/Batman - The Killing Joke.cbz', { kind: 'gn', pages: 50, info: { series: 'Batman: The Killing Joke', year: '1988', publisher: 'DC' } });
add('kj-2008', 'DC/Batman/Graphic Novels/Batman - The Killing Joke - Deluxe Edition.cbz', { kind: 'gn', pages: 68, info: { series: 'Batman: The Killing Joke', title: 'The Deluxe Edition', year: '2008', publisher: 'DC' } });
for (let n = 17; n <= 20; n++) add(`mos-0${n}`, `DC/Superman/Superman - The Man of Steel (1991)/Superman - The Man of Steel 0${n} (1992).cbz`);
for (let n = 73; n <= 76; n++) add(`sup87-0${n}`, `DC/Superman/Superman (1987)/Superman 0${n} (${n <= 74 ? 1992 : 1993}).cbz`);
for (let n = 496; n <= 498; n++) add(`adv-${n}`, `DC/Superman/Adventures of Superman (1987)/Adventures of Superman ${n} (1992).cbz`);
for (let n = 683; n <= 685; n++) add(`act-${n}`, `DC/Superman/Action Comics (1938)/Action Comics ${n} (1992).cbz`);
for (let n = 69; n <= 70; n++) add(`jla-0${n}`, `DC/Justice League America (1987)/Justice League America 0${n} (1992).cbz`);
for (let n = 0; n <= 8; n++) add(`bn-${n}`, `DC/Green Lantern/Blackest Night (2009)/Blackest Night 00${n} (${n <= 6 ? 2009 : 2010}).cbz`);
add('gl05-043', 'DC/Green Lantern/Green Lantern (2005)/Green Lantern 043 (2009).cbz');
for (let n = 1; n <= 7; n++) add(`fc-${n}`, `DC/Final Crisis/Final Crisis (2008)/Final Crisis 00${n} (${n <= 5 ? 2008 : 2009}).cbz`);
for (let n = 1; n <= 5; n++) add(`fcl3w-${n}`, `DC/Final Crisis/Final Crisis - Legion of 3 Worlds (2008)/Final Crisis - Legion of 3 Worlds 00${n}.cbz`);
for (let n = 1; n <= 5; n++) add(`fcrev-${n}`, `DC/Final Crisis/Final Crisis - Revelations (2008)/Final Crisis - Revelations 00${n}.cbz`);
for (let n = 1; n <= 10; n++) add(`sandman-${pad(n, 2)}`, `DC/Vertigo/Sandman (1989)/Sandman ${pad(n, 2)} (1989).cbz`);

// ---- Image -------------------------------------------------------------------
add('saga-001', 'Image/Saga/Saga 001 (2012).cbz', { info: { series: 'Saga', volume: '2012', issue: '1', year: '2012', publisher: 'Image' } });
add('saga-tpb1', 'Image/Saga/Saga Vol. 01 (2012).cbz', { kind: 'tpb', pages: 160, info: { series: 'Saga', title: 'Volume One', year: '2012', publisher: 'Image' },
  chapters: [['Chapter One', 1], ['Chapter Two', 45], ['Chapter Three', 69], ['Chapter Four', 93], ['Chapter Five', 117], ['Chapter Six', 139]].map(([label, page]) => ({ page, label })) });

// ---- Europe ------------------------------------------------------------------
const asterix = ['Astérix le Gaulois', 'La Serpe d\'or', 'Astérix et les Goths', 'Astérix gladiateur', 'Le Tour de Gaule d\'Astérix', 'Astérix et Cléopâtre',
  'Le Combat des chefs', 'Astérix chez les Bretons', 'Astérix et les Normands', 'Astérix légionnaire', 'Le Bouclier arverne', 'Astérix aux Jeux olympiques',
  'Astérix et le Chaudron', 'Astérix en Hispanie', 'La Zizanie', 'Astérix chez les Helvètes', 'Le Domaine des dieux', 'Les Lauriers de César', 'Le Devin',
  'Astérix en Corse', 'Le Cadeau de César', 'La Grande Traversée', 'Obélix et Compagnie', 'Astérix chez les Belges', 'Le Grand Fossé', 'L\'Odyssée d\'Astérix',
  'Le Fils d\'Astérix', 'Astérix chez Rahazade'];
// The files are named by title only (no album number), and listed alphabetically.
asterix.forEach((title, i) => add(`ast-${pad(i + 1, 2)}`, `Europeus/Asterix/Astérix - ${title.replace(/'/g, '’')}.cbz`, { kind: 'album' }));
const tintin = ['Tintin au pays des Soviets', 'Tintin au Congo', 'Tintin en Amérique', 'Les Cigares du pharaon', 'Le Lotus bleu', 'L\'Oreille cassée',
  'L\'Île noire', 'Le Sceptre d\'Ottokar', 'Le Crabe aux pinces d\'or', 'L\'Étoile mystérieuse', 'Le Secret de La Licorne', 'Le Trésor de Rackham le Rouge',
  'Les 7 Boules de cristal', 'Le Temple du Soleil', 'Tintin au pays de l\'or noir', 'Objectif Lune', 'On a marché sur la Lune', 'L\'Affaire Tournesol',
  'Coke en stock', 'Tintin au Tibet', 'Les Bijoux de la Castafiore', 'Vol 714 pour Sydney', 'Tintin et les Picaros', 'Tintin et l\'Alph-Art'];
tintin.forEach((title, i) => { if (i !== 5) add(`tin-${pad(i + 1, 2)}`, `Europeus/Tintim/Tintin - ${title.replace(/'/g, '’')}.cbz`, { kind: 'album' }); });
add('blacksad-01', 'Europeus/Blacksad/Blacksad 01 - Quelque part entre les ombres.cbz', { kind: 'album' });
add('corto-01', 'Europeus/Corto Maltese/Corto Maltese - A Balada do Mar Salgado.cbr', { kind: 'album' });

// ---- Brasil ------------------------------------------------------------------
add('monica-abril-001', 'Brasil/Turma da Mônica/Abril/Monica 001.cbr');
add('monica-globo-001', 'Brasil/Turma da Mônica/Globo/Monica 001.cbr');
add('monica-panini-001', 'Brasil/Turma da Mônica/Panini/Monica 001.cbz', { info: { series: 'Mônica', issue: '1', publisher: 'Panini' } });
add('perere-01', 'Brasil/Pererê/Perere 01.cbr');

// ---- Mangá -------------------------------------------------------------------
for (let n = 1; n <= 6; n++) add(`akira-${n}`, `Mangá/Akira/Akira v0${n}.cbz`, { kind: 'manga' });
for (let n = 1; n <= 3; n++) add(`op-${n}`, `Mangá/One Piece/One Piece v00${n}.cbz`, { kind: 'manga' });
for (let n = 1; n <= 3; n++) add(`lobo-${n}`, `Mangá/Lobo Solitário/Lobo Solitário v0${n}.cbr`, { kind: 'manga' });

// The app lists comics in the order its index has them; here, by path.
comics.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }));

export const library = { comics, progress: {}, favorites: [], readLater: [], collections: [] };
export const comicDetails = details;
export const comicIds = new Set(comics.map(c => c.id));
