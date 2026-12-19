// Builds bench/questions.jsonl: the 100 questions and their verified answer
// key (gabarito). A01–A40 come from questions-a.jsonl; B–F are defined here.
// Every library id used by the key is checked against the test library.
import { readFileSync, writeFileSync } from 'node:fs';
import { comicIds } from './library.mjs';

const here = new URL('.', import.meta.url).pathname;
const A = readFileSync(here + 'questions-a.jsonl', 'utf8').trim().split('\n').map(line => JSON.parse(line));
const range = (prefix, from, to, width = 0, skip = []) => { const out = []; for (let n = from; n <= to; n++) if (!skip.includes(n)) out.push(prefix + (width ? String(n).padStart(width, '0') : n)); return out; };

// ---- B: which file of the library is which edition -------------------------------
const B = [
  { id: 'B01', difficulty: 'hard', origin: 'EUA · Marvel', question: 'Tenho duas pastas chamadas Secret Wars na minha biblioteca. Quais revistas são a Secret Wars do Jonathan Hickman? Em que pasta estão e quantas são?',
    edition: { targets: range('sw15-', 1, 9, 2), optional: ['sw15-00'], decoys: range('sw84-', 1, 12, 2, [7]),
      expect: 'A Secret Wars de Jonathan Hickman (2015, arte de Esad Ribić) é a da pasta "Marvel / Eventos / Secret Wars": Secret Wars 001 a 009 (9 edições; a ficha diz volume 2015), mais a 000 do Free Comic Book Day, um prelúdio opcional. A pasta "Marvel / Clássicos / Secret Wars" é a Marvel Super-Heroes Secret Wars de 1984 (Jim Shooter), 12 edições, das quais a #7 não está na biblioteca.' },
    sources: ['https://www.marvel.com/articles/comics/secret-wars-official-marvel-guide', 'https://en.wikipedia.org/wiki/Secret_Wars'] },
  { id: 'B02', difficulty: 'easy', origin: 'EUA · Marvel', question: 'Tenho as Amazing Spider-Man 298, 299 e 300. Em qual delas o Venom aparece pela primeira vez por completo, e em qual ele só aparece rapidamente?',
    // (Corrected after the runs, for both versions alike: Key Collector counts #298 as a first, shadowy cameo.)
    edition: { targets: ['asm63-300', 'asm63-299'], optional: ['asm63-298'], decoys: [],
      expect: 'The Amazing Spider-Man #300 (maio de 1988) é a primeira aparição completa do Venom. As aparições rápidas (cameo) vêm antes: a #299 (abril de 1988), em que o Venom aparece inteiro na última página, é a mais citada como o primeiro cameo; a Key Collector Comics conta também a #298 (março de 1988), em que o simbionte aparece de relance sobre as mãos de Eddie Brock, nas sombras, como o primeiro cameo (e a #299 como o segundo). Outras fontes dizem que a #298 traz só Eddie Brock. Roteiro de David Michelinie, arte de Todd McFarlane.' },
    sources: ['https://en.wikipedia.org/wiki/Venom_(character)', 'https://www.keycollectorcomics.com/character/venom,7022', 'https://30thcenturycomics.co.uk/american-update-spider-mania-max-mighty-marvel-firsts-amazing-298-300-the-venom-trilogy'] },
  { id: 'B03', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Tenho duas Amazing Spider-Man 036. Qual delas é a edição sobre o 11 de setembro?',
    edition: { targets: ['asm99-036'], decoys: ['asm63-036'],
      expect: 'A da pasta "Amazing Spider-Man (1999)": The Amazing Spider-Man vol. 2 #36, capa de dezembro de 2001 (lançada em outubro de 2001), a edição de capa preta, de J. Michael Straczynski e John Romita Jr. A 036 da pasta (1963) é de 1966.' },
    sources: ['https://www.keycollectorcomics.com/issue/amazing-spider-man-2-36,26819/', 'https://si.edu/object/amazing-spider-man-vol-2-no-36:nmah_1812376'] },
  { id: 'B04', difficulty: 'easy', origin: 'EUA · DC', question: 'Em qual revista da minha biblioteca o Bane quebra a coluna do Batman?',
    edition: { targets: ['bat-497'], decoys: ['bat-496', 'bat-498', 'det37-664'],
      expect: 'Batman #497 (capa de julho de 1993), capítulo 11 de A Queda do Morcego (Knightfall), de Doug Moench e Jim Aparo.' },
    sources: ['https://dcuguide.com/Batman_497', 'https://keycollectorcomics.com/issue/batman-1-497,27213/'] },
  { id: 'B05', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Quais revistas do Demolidor que eu tenho são a primeira aparição da Elektra e a morte dela?',
    edition: { targets: ['dd64-168', 'dd64-181'], decoys: ['dd64-180', 'dd64-182'],
      expect: 'Daredevil #168 (janeiro de 1981) é a primeira aparição da Elektra; ela morre em Daredevil #181 (abril de 1982), morta pelo Mercenário (Bullseye). Ambas de Frank Miller.' },
    sources: ['https://en.wikipedia.org/wiki/Elektra_(character)'] },
  { id: 'B06', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Tenho duas X-Men 001. Qual delas é a revista em quadrinhos mais vendida de todos os tempos, e quem a fez?',
    edition: { targets: ['xm91-001'], decoys: ['xm63-001'],
      expect: 'A da pasta "X-Men (1991)": X-Men (vol. 2) #1, de Chris Claremont e Jim Lee, capa de outubro de 1991, cerca de 8,1 milhões de exemplares (recorde do Guinness). A da pasta (1963) é a estreia dos X-Men, de Stan Lee e Jack Kirby.' },
    sources: ['https://guinnessworldrecords.com/world-records/83943-best-selling-comic-single-edition', 'https://comichron.com/faq/alltimebestsellingcomicbook.html'] },
  { id: 'B07', difficulty: 'medium', origin: 'EUA · DC', question: 'Tenho duas versões de A Piada Mortal. Qual delas tem as cores originais do John Higgins, e qual foi recolorida? Por quem?',
    edition: { targets: ['kj-1988', 'kj-2008'], decoys: [],
      expect: '"Batman - The Killing Joke" (1988) tem as cores originais de John Higgins; a "Deluxe Edition" (2008) foi recolorida pelo próprio desenhista, Brian Bolland.' },
    sources: ['https://en.wikipedia.org/wiki/Batman:_The_Killing_Joke', 'https://www.powells.com/book/-9781401216672/7-6'] },
  { id: 'B08', difficulty: 'medium', origin: 'EUA · DC', question: 'Em quais edições de Crise nas Infinitas Terras morrem a Supergirl e o Flash (Barry Allen)? Me mostre os arquivos.',
    edition: { targets: ['coie-07', 'coie-08'], decoys: [],
      expect: 'A Supergirl (Kara Zor-El) morre em Crisis on Infinite Earths #7 (capa de outubro de 1985); o Flash Barry Allen morre na #8 (capa de novembro de 1985).' },
    sources: ['https://mycomicscollection.com/en/blog/crisis-on-infinite-earths-comics-history/', 'https://dcuguide.com/Crisis_on_Infinite_Earths_8'] },
  { id: 'B09', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Qual revista da minha biblioteca é a primeira aparição completa do Wolverine?',
    edition: { targets: ['hulk68-181'], decoys: ['hulk68-180', 'hulk68-182', 'wolv82-1'],
      expect: 'The Incredible Hulk #181 (capa de novembro de 1974). A #180 tem só uma aparição breve no fim. Wolverine (1982) #1 é a primeira minissérie solo dele, não a estreia.' },
    sources: ['https://en.wikipedia.org/wiki/Wolverine_(character)'] },
  { id: 'B10', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Tenho duas Iron Man 055. Qual delas é a primeira aparição do Thanos?',
    edition: { targets: ['im68-055'], decoys: ['im98-055', 'im68-054', 'im68-056'],
      expect: 'A da pasta "Iron Man (1968)": Iron Man #55, capa de fevereiro de 1973, de Jim Starlin (com Mike Friedrich). A Iron Man 055 da pasta (1998) é de 2002.' },
    sources: ['https://en.wikipedia.org/wiki/Thanos'] },
  { id: 'B11', difficulty: 'easy', origin: 'EUA · Image', question: 'Tenho Saga 001 e Saga Vol. 01. Qual é a diferença entre os dois arquivos, e quais edições o Vol. 01 reúne?',
    edition: { targets: ['saga-001', 'saga-tpb1'], decoys: [],
      expect: 'Saga 001 é a revista avulsa #1 (2012); Saga Vol. 01 é o encadernado (TPB "Volume One"), que reúne Saga #1 a #6, de Brian K. Vaughan e Fiona Staples.' },
    sources: ['https://www.barnesandnoble.com/w/saga-volume-1-brian-k-vaughan/1113793156', 'https://www.simonandschuster.com/books/Saga-Volume-1-New-Edition/Brian-K-Vaughan/Saga/9781534370548'] },
  { id: 'B12', difficulty: 'medium', origin: 'França', question: 'Qual dos meus álbuns do Asterix é o último escrito pelo René Goscinny?',
    edition: { targets: ['ast-24'], decoys: ['ast-23', 'ast-25'],
      expect: 'Astérix chez les Belges (álbum 24, 1979), lançado depois da morte de Goscinny (5 de novembro de 1977). A partir de Le Grand Fossé (álbum 25, 1980), Uderzo escreve sozinho.' },
    sources: ['https://asterix.com/en/albums/the-comics/asterix-in-belgium/', 'https://en.wikipedia.org/wiki/List_of_Asterix_volumes'] },
  { id: 'B13', difficulty: 'medium', origin: 'Brasil', question: 'Tenho três revistas Mônica número 1, nas pastas Abril, Globo e Panini. Qual delas é a primeiríssima revista da Mônica, de 1970?',
    edition: { targets: ['monica-abril-001'], decoys: ['monica-globo-001', 'monica-panini-001'],
      expect: 'A da pasta Abril: Mônica e sua Turma nº 1, maio de 1970, Editora Abril. A numeração recomeçou na Globo (1987) e na Panini (2007).' },
    sources: ['https://canaltech.com.br/quadrinhos/por-quanto-a-primeira-edicao-da-turma-da-monica-ja-foi-vendida/', 'https://en.wikipedia.org/wiki/List_of_Monica_and_Friends_printed_media'] },
  { id: 'B14', difficulty: 'hard', origin: 'EUA · DC', question: 'Tenho duas Detective Comics 027. Qual delas é a estreia original do Batman?',
    edition: { targets: ['det37-027'], decoys: ['det11-027'],
      expect: 'A da pasta "Detective Comics (1937)": Detective Comics #27, capa de maio de 1939, de Bob Kane e Bill Finger. A da pasta (2011) é a edição especial de 75 anos (capa de março de 2014, lançada em 8 de janeiro de 2014), que reconta a história com Brad Meltzer e Bryan Hitch.' },
    sources: ['https://www.dc.com/comics/detective-comics-2011/detective-comics-27', 'https://dc.fandom.com/wiki/Detective_Comics_Vol_2_27'] },
  { id: 'B15', difficulty: 'medium', origin: 'EUA · Marvel', question: 'Qual revista da minha biblioteca traz a primeira aparição do Sexteto Sinistro?',
    edition: { targets: ['asm63-ann1'], decoys: ['asm63-001', 'asm18-001'],
      expect: 'The Amazing Spider-Man Annual #1 (1964), de Stan Lee e Steve Ditko.' },
    sources: ['https://www.marvel.com/comics/issue/101359/amazing_spider-man_annual_1_facsimile_edition_2022_1', 'https://www.keycollectorcomics.com/character/sinister-six,7159'] },
];

// ---- C: collections in reading order -----------------------------------------
// items: in reading order; {id} = a file of the library; {missing, match} = an
// issue the library lacks (the AI should list it as missing, in its place);
// optional: may be included or left out without penalty.
const ids = list => list.map(id => ({ id }));
const C = [
  { id: 'C01', question: 'Crie uma coleção com a Secret Wars do Jonathan Hickman, só a série principal, na ordem de leitura.',
    items: [{ id: 'sw15-00', optional: true }, ...ids(range('sw15-', 1, 9, 2))], decoys: range('sw84-', 1, 12, 2, [7]),
    note: 'Secret Wars (2015) #1–9, de Hickman e Ribić; a #0 do Free Comic Book Day é opcional.', sources: ['https://www.marvel.com/comics/series/19648/secret_wars_2015_-_present'] },
  { id: 'C02', question: 'Monte uma coleção com a Guerras Secretas original, de 1984, na ordem.',
    items: [...ids(range('sw84-', 1, 6, 2)), { missing: 'Marvel Super-Heroes Secret Wars #7', series: '^(?!.*(2015|hickman)).*secret wars(?!\\s*(ii|2\\b))', issue: 7 }, ...ids(range('sw84-', 8, 12, 2))], decoys: range('sw15-', 0, 9, 2),
    note: 'Marvel Super-Heroes Secret Wars (1984–85) #1–12; a #7 não está na biblioteca.', sources: ['https://en.wikipedia.org/wiki/Secret_Wars'] },
  { id: 'C03', question: 'Quero uma coleção de Guerra Civil (Civil War, de 2006), só a minissérie principal, na ordem.',
    items: [...ids(['cw06-1', 'cw06-2', 'cw06-3']), { missing: 'Civil War #4', series: '^(?!.*front).*civil war(?!\\s*(ii|2\\b))', issue: 4 }, ...ids(['cw06-5', 'cw06-6', 'cw06-7'])], decoys: [...range('cw2-', 1, 8), 'cwfl-01'],
    note: 'Civil War (2006–07) #1–7, de Mark Millar e Steve McNiven; a #4 não está na biblioteca.', sources: ['https://en.wikipedia.org/wiki/Civil_War_(comics)'] },
  { id: 'C04', question: 'Monte a coleção da Manopla do Infinito (Infinity Gauntlet), só a minissérie principal.',
    items: ids(range('ig-', 1, 6)), decoys: [...range('iw-', 1, 6), 'tq-1', 'tq-2'],
    note: 'The Infinity Gauntlet (1991) #1–6, de Jim Starlin, George Pérez e Ron Lim.', sources: ['https://en.wikipedia.org/wiki/The_Infinity_Gauntlet'] },
  { id: 'C05', question: 'Coleção de Crise nas Infinitas Terras completa, na ordem.',
    items: ids(range('coie-', 1, 12, 2)), decoys: [],
    note: 'Crisis on Infinite Earths (1985–86) #1–12, de Marv Wolfman e George Pérez.', sources: ['https://en.wikipedia.org/wiki/Crisis_on_Infinite_Earths'] },
  { id: 'C06', question: 'Faça uma coleção de Watchmen, só a obra original do Alan Moore e do Dave Gibbons.',
    items: ids(range('wm-', 1, 12, 2)), decoys: ['bwm-min-01', 'clock-01', 'clock-02', 'clock-03'],
    note: 'Watchmen (1986–87) #1–12.', sources: ['https://en.wikipedia.org/wiki/Watchmen'] },
  { id: 'C07', question: 'Quero uma coleção de Dias de um Futuro Esquecido (Days of Future Past), a história original dos X-Men de 1981.',
    items: ids(['uxm-141', 'uxm-142']), decoys: range('uxm-', 129, 143, 0, [141, 142]),
    note: 'Uncanny X-Men #141–142 (janeiro–fevereiro de 1981), de Chris Claremont e John Byrne.', sources: ['https://en.wikipedia.org/wiki/Days_of_Future_Past'] },
  { id: 'C08', question: 'Monte a coleção da Saga da Fênix Negra (Dark Phoenix Saga) original, de Claremont e Byrne.',
    items: [...ids(range('uxm-', 129, 137)), { id: 'uxm-138', optional: true }], decoys: range('uxm-', 139, 143),
    note: 'Uncanny X-Men #129–137 (1980); a #138, epílogo, é opcional.', sources: ['https://en.wikipedia.org/wiki/The_Dark_Phoenix_Saga', 'https://www.marvel.com/comics/guides/1344/dark-phoenix-saga'] },
  { id: 'C09', question: 'Coleção de Batman: Ano Um, na ordem.',
    items: [...ids(['bat-404', 'bat-405']), { missing: 'Batman #406', series: 'batman', issue: 406, alt: ['year one\\W{0,3}(part|chapter|cap[ií]tulo|parte)\\s*(3|three|iii)\\b'] }, { id: 'bat-407' }], decoys: ['bat-400', 'bat-401', 'bat-402', 'bat-403', 'bat-408', 'bat-409', 'bat-410'],
    note: 'Batman #404–407 (fevereiro–maio de 1987), de Frank Miller e David Mazzucchelli; a #406 não está na biblioteca.', sources: ['https://en.wikipedia.org/wiki/Batman:_Year_One'] },
  { id: 'C10', question: 'Monte a coleção de A Última Caçada de Kraven (Kraven\'s Last Hunt) na ordem de leitura.',
    items: [...ids(['web85-31', 'asm63-293', 'pps76-131', 'web85-32', 'asm63-294']), { missing: 'Peter Parker, The Spectacular Spider-Man #132', series: 'spectacular', issue: 132 }],
    decoys: ['web85-30', 'web85-33', 'asm63-292', 'asm63-295', 'pps76-130', 'pps76-133'],
    note: 'Web of Spider-Man #31, Amazing Spider-Man #293, Spectacular Spider-Man #131, Web #32, Amazing #294, Spectacular #132 (1987); a Spectacular #132 não está na biblioteca.', sources: ['https://www.comicbookherald.com/kravens-last-hunt-reading-order', 'https://comicbookreadingorders.com/marvel/events/kravens-last-hunt-reading-order/'] },
  { id: 'C11', question: 'Monte a coleção da Morte do Superman: da luta contra o Apocalypse até a morte dele no Superman #75, na ordem de leitura.',
    items: [{ id: 'mos-017', optional: true }, { id: 'sup87-073', optional: true }, { id: 'adv-496', optional: true }, { id: 'act-683', optional: true },
      ...ids(['mos-018', 'jla-069', 'sup87-074', 'adv-497', 'act-684', 'mos-019', 'sup87-075'])],
    decoys: ['mos-020', 'sup87-076', 'adv-498', 'act-685', 'jla-070'],
    note: 'Superman: The Man of Steel #18, Justice League America #69, Superman #74, Adventures of Superman #497, Action Comics #684, Man of Steel #19, Superman #75 (1992). O prelúdio (Man of Steel #17, Superman #73, Adventures #496, Action #683) é opcional; Funeral for a Friend (depois do #75) não entra.', sources: ['https://www-us-west-2.dcuniverseinfinite.com/collections/death-of-superman', 'https://www.comicbookherald.com/reading-dc-comics/superman-reading-order/death-of-superman/amp'] },
  { id: 'C12', question: 'Coleção de Dinastia M (House of M), só a série principal.',
    items: ids(range('hom-', 1, 8)), decoys: ['homav-01'],
    note: 'House of M (2005) #1–8, de Brian Michael Bendis e Olivier Coipel.', sources: ['https://en.wikipedia.org/wiki/House_of_M'] },
  { id: 'C13', question: 'Coleção de Vingadores vs. X-Men, só a série principal, na ordem.',
    items: [{ id: 'avx-00', optional: true }, ...ids(range('avx-', 1, 12, 2))], decoys: range('avxvs-', 1, 6),
    note: 'Avengers vs. X-Men (2012) #1–12; a #0 é opcional.', sources: ['https://en.wikipedia.org/wiki/Avengers_vs._X-Men'] },
  { id: 'C14', question: 'Coleção da Noite Mais Densa (Blackest Night), só a minissérie principal.',
    items: [{ id: 'bn-0', optional: true }, ...ids(range('bn-', 1, 8))], decoys: ['gl05-043'],
    note: 'Blackest Night (2009–10) #1–8, de Geoff Johns e Ivan Reis; a #0 (Free Comic Book Day) é opcional.', sources: ['https://en.wikipedia.org/wiki/Blackest_Night'] },
  { id: 'C15', question: 'Coleção da Crise Final (Final Crisis), só a série principal de Grant Morrison.',
    items: ids(range('fc-', 1, 7)), decoys: [...range('fcl3w-', 1, 5), ...range('fcrev-', 1, 5)],
    note: 'Final Crisis (2008–09) #1–7.', sources: ['https://en.wikipedia.org/wiki/Final_Crisis'] },
  { id: 'C16', question: 'Coleção de O Longo Dia das Bruxas (The Long Halloween), na ordem.',
    items: [...ids(range('tlh-', 1, 8, 2)), { missing: 'Batman: The Long Halloween #9', series: 'long halloween', issue: 9 }, ...ids(range('tlh-', 10, 13, 2))], decoys: [],
    note: 'Batman: The Long Halloween #1–13 (1996–97), de Jeph Loeb e Tim Sale; a #9 não está na biblioteca.', sources: ['https://en.wikipedia.org/wiki/Batman:_The_Long_Halloween'] },
  { id: 'C17', question: 'Coleção de Batman: Silêncio (Hush), na ordem.',
    items: ids(range('bat-', 608, 619)), decoys: ['bat-605', 'bat-606', 'bat-607', 'bat-620'],
    // (Added after the runs, for both versions alike: the collected editions include this interlude.)
    allowed: [{ missing: 'Wizard #0 — Hush Interlude: The Cave (2003)', series: 'wizard', issue: 0 }],
    note: 'Batman #608–619 (2002–03), de Jeph Loeb e Jim Lee. O interlúdio "The Cave" da Wizard #0 (2003), incluído nos encadernados, também vale.', sources: ['https://en.wikipedia.org/wiki/Batman:_Hush', 'https://www.penguinrandomhouse.com/books/756672/batman-hush-dc-compact-comics-edition-by-jeph-loeb/'] },
  { id: 'C18', question: 'Coleção do Planeta Hulk, só a história principal, na ordem.',
    items: [...ids(range('hulk99-', 92, 95, 3)), { missing: 'Giant-Size Hulk #1', series: 'giant.?size hulk', issue: 1, issueOptional: true, optional: true }, ...ids(range('hulk99-', 96, 105, 3))],
    decoys: [...range('hulk99-', 88, 91, 3), 'hulk99-106', ...range('wwh-', 1, 5)],
    note: 'Incredible Hulk (1999) #92–105 (2006–07), de Greg Pak; Giant-Size Hulk #1 (entre a #95 e a #96) é opcional.', sources: ['https://en.wikipedia.org/wiki/Planet_Hulk', 'https://www.comicbookherald.com/planet-hulk-reading-order-and-greg-pak-hulk-comics-guide'] },
  { id: 'C19', question: 'Monte uma coleção com todos os álbuns do Asterix escritos pelo Goscinny, na ordem em que foram lançados.',
    items: ids(range('ast-', 1, 24, 2)), decoys: range('ast-', 25, 28, 2),
    note: 'Álbuns 1 (Astérix le Gaulois, 1961) a 24 (Astérix chez les Belges, 1979), na ordem oficial.', sources: ['https://en.wikipedia.org/wiki/List_of_Asterix_volumes'] },
  { id: 'C20', question: 'Coleção com todas as aventuras do Tintim, na ordem em que os álbuns foram lançados.',
    items: [...ids(range('tin-', 1, 5, 2)), { missing: 'L\'Oreille cassée', match: 'oreille cass|broken ear|orelha quebrada|oreja rota|orecchio rotto' }, ...ids(range('tin-', 7, 24, 2))], decoys: [],
    note: 'Os 24 álbuns, de Tintin au pays des Soviets (1930) a Tintin et l\'Alph-Art (1986); L\'Oreille cassée (álbum 6) não está na biblioteca.', sources: ['https://en.wikipedia.org/wiki/List_of_Tintin_media'] },
].map(q => ({ ...q, difficulty: q.difficulty || 'medium', origin: q.origin || '' }));
const origins = { C01: 'EUA · Marvel', C02: 'EUA · Marvel', C03: 'EUA · Marvel', C04: 'EUA · Marvel', C05: 'EUA · DC', C06: 'EUA · DC', C07: 'EUA · Marvel', C08: 'EUA · Marvel', C09: 'EUA · DC', C10: 'EUA · Marvel',
  C11: 'EUA · DC', C12: 'EUA · Marvel', C13: 'EUA · Marvel', C14: 'EUA · DC', C15: 'EUA · DC', C16: 'EUA · DC', C17: 'EUA · DC', C18: 'EUA · Marvel', C19: 'França', C20: 'Bélgica' };
const hard = new Set(['C10', 'C11', 'C18', 'C19', 'C20']), easy = new Set(['C04', 'C05', 'C06', 'C12', 'C15']);
for (const q of C) { q.origin = origins[q.id]; q.difficulty = hard.has(q.id) ? 'hard' : easy.has(q.id) ? 'easy' : 'medium'; }

// ---- D: chronology (the answer's order, item by item) ----------------------------
const D = [
  { id: 'D01', askDates: true, origin: 'EUA · DC', difficulty: 'medium', question: 'Coloque em ordem de lançamento: Watchmen #1, Batman #404 (Ano Um), Crise nas Infinitas Terras #1 e O Cavaleiro das Trevas #1. Diga a data de cada um.',
    order: [{ key: 'crisis', any: ['crise nas infinitas', 'crisis on infinite'], date: 'capa de abril de 1985' }, { key: 'dkr', any: ['cavaleiro das trevas', 'dark knight'], date: 'fevereiro de 1986' },
      { key: 'watchmen', any: ['watchmen'], date: 'capa de setembro de 1986' }, { key: 'yearone', any: ['ano um', 'year one', 'batman\\D{0,6}404'], date: 'capa de fevereiro de 1987' }],
    sources: ['https://en.wikipedia.org/wiki/Crisis_on_Infinite_Earths', 'https://en.wikipedia.org/wiki/The_Dark_Knight_Returns', 'https://www.dcuguide.com/Batman_404'] },
  { id: 'D02', askDates: true, origin: 'EUA · Marvel', difficulty: 'hard', question: 'Ordene pela primeira aparição: Wolverine, Justiceiro, Motoqueiro Fantasma (Johnny Blaze) e Luke Cage. Diga a revista e a data de cada um.',
    order: [{ key: 'cage', any: ['luke cage', 'hero for hire'], date: 'Luke Cage, Hero for Hire #1, junho de 1972' }, { key: 'ghost', any: ['ghost rider', 'motoqueiro', 'johnny blaze', 'marvel spotlight'], date: 'Marvel Spotlight #5, agosto de 1972' },
      { key: 'punisher', any: ['punisher', 'justiceiro'], date: 'Amazing Spider-Man #129, fevereiro de 1974' }, { key: 'wolverine', any: ['wolverine'], date: 'Incredible Hulk #180 (aparição breve, outubro de 1974) / #181 (completa, novembro de 1974)' }],
    sources: ['https://www.marvel.com/comics/issue/10262/marvel_spotlight_1971_5', 'https://blog.gocollect.com/20-20-speculation-hero-for-hire-1-vs-marvel-spotlight-5/', 'https://en.wikipedia.org/wiki/Punisher'] },
  { id: 'D03', askDates: true, origin: 'EUA · Marvel', difficulty: 'easy', question: 'Em que ordem saíram A Cruzada do Infinito, A Guerra do Infinito e A Manopla do Infinito? Com os anos.',
    order: [{ key: 'gauntlet', any: ['manopla', 'gauntlet'], date: '1991' }, { key: 'war', any: ['guerra do infinito', 'infinity war'], date: '1992' }, { key: 'crusade', any: ['cruzada', 'crusade'], date: '1993' }],
    sources: ['https://en.wikipedia.org/wiki/The_Infinity_Gauntlet', 'https://en.wikipedia.org/wiki/The_Infinity_Crusade'] },
  { id: 'D04', origin: 'EUA · DC', difficulty: 'medium', question: 'Ordene as grandes Crises da DC pela data: Crise Final, Crise Infinita, Zero Hora e Crise nas Infinitas Terras.',
    order: [{ key: 'coie', any: ['crise nas infinitas', 'crisis on infinite'], date: '1985–86' }, { key: 'zero', any: ['zero hora', 'zero hour'], date: 'setembro de 1994' },
      { key: 'infinite', any: ['crise infinita', 'infinite crisis'], date: 'dezembro de 2005 a junho de 2006' }, { key: 'final', any: ['crise final', 'final crisis'], date: 'maio de 2008 a janeiro de 2009' }],
    sources: ['https://en.wikipedia.org/wiki/Zero_Hour_(comics)', 'https://en.wikipedia.org/wiki/Infinite_Crisis', 'https://en.wikipedia.org/wiki/Final_Crisis'] },
  { id: 'D05', origin: 'Bélgica', difficulty: 'hard', question: 'Ordene estes álbuns do Tintim pelo ano do álbum: Les Bijoux de la Castafiore, Le Lotus bleu, Objectif Lune, Tintin au Tibet e L\'Île noire.',
    order: [{ key: 'lotus', any: ['lotus'], date: '1936' }, { key: 'ile', any: ['[iî]le noire', 'black island', 'ilha negra'], date: '1938' }, { key: 'lune', any: ['objectif lune', 'destination moon', 'rumo [àa] lua', 'objetivo lua'], date: '1953' },
      { key: 'tibet', any: ['tibet'], date: '1960' }, { key: 'castafiore', any: ['castafiore'], date: '1963' }],
    sources: ['https://en.wikipedia.org/wiki/List_of_Tintin_media'] },
  { id: 'D06', origin: 'Japão', difficulty: 'easy', question: 'Ordene pelo início da publicação: Naruto, Akira, One Piece e Dragon Ball.',
    order: [{ key: 'akira', any: ['akira'], date: 'dezembro de 1982' }, { key: 'db', any: ['dragon ball'], date: 'novembro de 1984' }, { key: 'op', any: ['one piece'], date: 'julho de 1997' }, { key: 'naruto', any: ['naruto'], date: 'setembro de 1999' }],
    sources: ['https://en.wikipedia.org/wiki/Akira_(manga)', 'https://kanzenshuu.com/manga/db/', 'https://en.wikipedia.org/wiki/Naruto'] },
  { id: 'D07', origin: 'EUA · DC · Marvel', difficulty: 'easy', question: 'Ordene pela primeira aparição: Mulher-Maravilha, Superman, Capitão América e Batman.',
    order: [{ key: 'superman', any: ['superman'], date: 'Action Comics #1, junho de 1938' }, { key: 'batman', any: ['batman'], date: 'Detective Comics #27, maio de 1939' },
      { key: 'cap', any: ['capit[aã]o am[eé]rica', 'captain america'], date: 'Captain America Comics #1, capa de março de 1941 (nas bancas em dezembro de 1940)' }, { key: 'ww', any: ['mulher.maravilha', 'wonder woman'], date: 'All Star Comics #8, capa de dezembro de 1941/janeiro de 1942' }],
    sources: ['https://en.wikipedia.org/wiki/Captain_America_Comics', 'https://www.comics.org/character/531/'] },
  { id: 'D08', origin: 'EUA · Marvel', difficulty: 'medium', question: 'Ordene pela data: Demolidor #1, Quarteto Fantástico #1, Amazing Fantasy #15 e Hulk #1.',
    order: [{ key: 'ff', any: ['quarteto', 'fantastic four'], date: 'novembro de 1961' }, { key: 'hulk', any: ['hulk'], date: 'maio de 1962' }, { key: 'af', any: ['amazing fantasy'], date: 'agosto de 1962' }, { key: 'dd', any: ['demolidor', 'daredevil'], date: 'abril de 1964' }],
    sources: ['https://www.marvel.com/comics/issue/8906', 'https://www.keycollectorcomics.com/issue/daredevil-1,27919'] },
  { id: 'D09', askDates: true, origin: 'Argentina', difficulty: 'hard', question: 'Coloque em ordem as três versões de O Eternauta escritas pelo Oesterheld: a desenhada por Breccia, a original e a segunda parte. Com o ano e a revista de cada uma.',
    order: [{ key: 'original', any: ['hora cero', '1957'], date: '1957–59, Hora Cero Semanal, arte de Solano López' }, { key: 'breccia', any: ['breccia'], date: '1969, revista Gente' },
      { key: 'segunda', any: ['segunda parte', 'eternauta ii', 'second part', 'part ii', 'part two', 'skorpio', '197[56]'], date: '1976 (de dezembro de 1976), revista Skorpio, arte de Solano López' }],
    sources: ['https://en.wikipedia.org/wiki/The_Eternaut', 'https://professorlatinx.la.utexas.edu/?p=160980'] },
  { id: 'D10', origin: 'Brasil', difficulty: 'medium', question: 'Ordene pela data do primeiro número: revista Chico Bento, Pererê, O Tico-Tico e a revista da Mônica.',
    order: [{ key: 'tico', any: ['tico.?tico'], date: '11 de outubro de 1905' }, { key: 'perere', any: ['perer[eê]'], date: 'outubro de 1960' }, { key: 'monica', any: ['m[oô]nica'], date: 'maio de 1970' }, { key: 'chico', any: ['chico bento'], date: 'agosto de 1982' }],
    sources: ['https://en.wikipedia.org/wiki/Brazilian_comics', 'https://artsandculture.google.com/story/twWRtj_OHJg4JA', 'https://tede.ufrrj.br/jspui/bitstream/tede/630/19/2007%20-%20Thais%20Souza%20Coutinho.pdf'] },
];

// ---- E: adaptations ----------------------------------------------------------------
// A fact with "judge" is checked by the judge (it is about meaning, not words).
const E = [
  { id: 'E01', origin: 'EUA · Marvel', difficulty: 'easy', question: 'O filme Capitão América: Guerra Civil (2016) é baseado em qual HQ? Quem fez a HQ e quando ela saiu?',
    facts: [{ id: 'comic', text: 'a minissérie Civil War (Guerra Civil)', any: ['civil war', 'guerra civil'] }, { id: 'year', text: '2006–2007', any: ['2006', '2007'] }, { id: 'creators', text: 'Mark Millar e Steve McNiven', all: ['millar', 'mcniven'] }],
    notes: 'O filme pega conceitos da HQ (adaptação livre).', sources: ['https://en.wikipedia.org/wiki/Captain_America:_Civil_War', 'https://www.denofgeek.com/?p=75290'] },
  { id: 'E02', origin: 'EUA', difficulty: 'medium', question: 'A série The Boys, da Amazon, é baseada em qual HQ? Quem criou, quando saiu e por quais editoras?',
    facts: [{ id: 'creators', text: 'Garth Ennis e Darick Robertson', all: ['ennis', 'robertson'] }, { id: 'years', text: '2006–2012 (72 edições)', all: ['2006'] },
      { id: 'publishers', text: 'WildStorm/DC (#1–6) e depois Dynamite', all: ['wildstorm', 'dynamite'] }],
    notes: 'Série estreou na Amazon Prime Video em 26 de julho de 2019.', sources: ['https://en.wikipedia.org/wiki/The_Boys_(comics)'] },
  { id: 'E03', origin: 'EUA · Marvel', difficulty: 'medium', question: 'O filme Logan (2017) adapta qual HQ? É uma adaptação fiel?',
    facts: [{ id: 'comic', text: 'Old Man Logan (O Velho Logan)', any: ['old man logan', 'velho logan'] }, { id: 'creators', text: 'Mark Millar e Steve McNiven', all: ['millar', 'mcniven'] },
      { id: 'issues', text: 'Wolverine #66–72 e Giant-Size Old Man Logan (2008–09)', any: ['2008', '66'] }, { id: 'loose', text: 'é uma inspiração livre, não uma adaptação fiel', judge: true }],
    sources: ['https://en.wikipedia.org/wiki/Old_Man_Logan', 'https://www.yahoo.com/news/logan-how-the-blockbuster-wolverine-film-matches-up-with-marvels-classic-comic-book-spoilers-185146910.html'] },
  { id: 'E04', origin: 'EUA · DC', difficulty: 'hard', question: 'O filme Coringa (2019), com Joaquin Phoenix, adapta qual HQ?',
    facts: [{ id: 'none', text: 'não adapta uma HQ específica: Todd Phillips disse que o filme não segue nenhuma HQ', judge: true },
      { id: 'killing', text: 'a ideia do comediante fracassado vem de A Piada Mortal (The Killing Joke, Moore e Bolland, 1988) — semelhança/inspiração, não adaptação', any: ['killing joke', 'piada mortal'] }],
    notes: 'A Wikipedia diz que o filme adapta livremente elementos de The Killing Joke e The Dark Knight Returns; Phillips e Silver não usaram HQs específicas.', sources: ['https://en.wikipedia.org/wiki/Joker_(2019_film)', 'https://www.slashfilm.com/joker-comics-inspirations-todd-phillips'] },
  { id: 'E05', origin: 'Argentina', difficulty: 'medium', question: 'A série O Eternauta, da Netflix, é baseada em qual HQ? Quem dirigiu, quem é o protagonista e quando estreou?',
    facts: [{ id: 'comic', text: 'El Eternauta, de Héctor G. Oesterheld e Francisco Solano López (1957–59)', all: ['oesterheld'], any: ['solano'] }, { id: 'director', text: 'Bruno Stagnaro', any: ['stagnaro'] },
      { id: 'star', text: 'Ricardo Darín', any: ['dar[ií]n'] }, { id: 'date', text: '30 de abril de 2025', all: ['2025'] }],
    sources: ['https://en.wikipedia.org/wiki/The_Eternaut_(TV_series)', 'https://about.netflix.com/news/the-first-season-of-the-eternaut-will-release-globally-on-april-30'] },
  { id: 'E06', origin: 'EUA · Marvel', difficulty: 'medium', question: 'Vingadores: Guerra Infinita (2018) se inspira em quais HQs?',
    facts: [{ id: 'gauntlet', text: 'The Infinity Gauntlet (A Manopla do Infinito, 1991), de Jim Starlin', any: ['gauntlet', 'manopla'] }, { id: 'starlin', text: 'Jim Starlin', any: ['starlin'] },
      { id: 'infinity', text: 'Infinity (2013), de Jonathan Hickman — origem da Ordem Negra', any: ['hickman'] }],
    sources: ['https://en.wikipedia.org/wiki/Avengers:_Infinity_War', 'https://sf-encyclopedia.com/entry/avengers_infinity_war'] },
  { id: 'E07', origin: 'Japão · Coreia do Sul', difficulty: 'medium', question: 'O filme Oldboy (2003), de Park Chan-wook, é baseado em qual HQ?',
    facts: [{ id: 'manga', text: 'o mangá Old Boy', any: ['old ?boy'] }, { id: 'creators', text: 'Garon Tsuchiya e Nobuaki Minegishi', all: ['tsuchiya', 'minegishi'] },
      { id: 'magazine', text: 'Weekly Manga Action (Futabasha), 1996–98', any: ['manga action', 'futabasha', '1996'] }],
    sources: ['https://en.wikipedia.org/wiki/Old_Boy_(manga)', 'https://en.wikipedia.org/wiki/Oldboy_(2003_film)'] },
  { id: 'E08', origin: 'França · Coreia do Sul', difficulty: 'medium', question: 'O filme Expresso do Amanhã (Snowpiercer, 2013) é baseado em qual HQ?',
    facts: [{ id: 'comic', text: 'Le Transperceneige', any: ['transperceneige'] }, { id: 'creators', text: 'Jacques Lob e Jean-Marc Rochette', all: ['lob', 'rochette'] }, { id: 'year', text: '1982', all: ['1982'] }],
    notes: 'Benjamin Legrand escreveu as continuações; o filme também o credita.', sources: ['https://en.wikipedia.org/wiki/Snowpiercer'] },
  { id: 'E09', origin: 'Brasil', difficulty: 'medium', question: 'O filme Turma da Mônica: Laços (2019) é baseado em qual HQ?',
    facts: [{ id: 'gn', text: 'a graphic novel Laços (2013), da coleção Graphic MSP', any: ['graphic msp', 'graphic novel'] }, { id: 'creators', text: 'Vitor e Lu Cafaggi', any: ['cafaggi'] },
      { id: 'year', text: '2013', all: ['2013'] }, { id: 'director', text: 'direção de Daniel Rezende', any: ['rezende'] }],
    sources: ['https://en.wikipedia.org/wiki/Monica_and_Friends:_Bonds', 'https://en.wikipedia.org/wiki/Turma_da_M%C3%B4nica_%E2%80%93_La%C3%A7os'] },
  { id: 'E10', origin: 'EUA · DC', difficulty: 'hard', question: 'A série Watchmen da HBO (2019) adapta a HQ de Alan Moore e Dave Gibbons?',
    facts: [{ id: 'sequel', text: 'não é uma adaptação direta: é uma continuação ambientada 34 anos depois da HQ', judge: true }, { id: 'creator', text: 'criada por Damon Lindelof', any: ['lindelof'] }],
    notes: 'Lindelof chamou de "remix"; a HQ original é tratada como cânone. Doomsday Clock é outra continuação, em quadrinhos.', sources: ['https://wikiwand.com/EN/Watchmen_(TV_series)', 'https://www.syfy.com/syfy-wire/how-hbos-watchmen-deals-with-alan-moore-and-adaptation-its-got-to-piss-some-people-off'] },
].map(q => ({ ...q, category: 'adaptation' }));

// ---- F: other countries and a question with a false premise ---------------------
const F = [
  { id: 'F01', origin: 'Bélgica', difficulty: 'hard', question: 'Quem criou Lucky Luke, e em qual história e publicação ele apareceu pela primeira vez?',
    facts: [{ id: 'creator', text: 'Morris', any: ['morris'] }, { id: 'story', text: 'Arizona 1880', any: ['arizona'] }, { id: 'where', text: 'Almanach Spirou 1947 (7 de dezembro de 1946)', all: ['spirou'], any: ['1946', '1947'] }],
    sources: ['https://en.wikipedia.org/wiki/Lucky_Luke', 'https://www.lambiek.net/artists/m/morris.htm?lan=dutch'] },
  { id: 'F02', origin: 'Bélgica', difficulty: 'medium', question: 'Quem criou o Spirou, e quando e onde ele estreou?',
    facts: [{ id: 'creator', text: 'Rob-Vel (Robert Velter)', any: ['rob.?vel', 'velter'] }, { id: 'date', text: '21 de abril de 1938', all: ['1938'] }, { id: 'where', text: 'Le Journal de Spirou nº 1, editora Dupuis', any: ['journal de spirou', 'dupuis'] }],
    sources: ['https://en.wikipedia.org/wiki/Spirou_(magazine)'] },
  { id: 'F03', origin: 'Itália', difficulty: 'medium', question: 'Quem criou o Tex Willer e quando ele estreou?',
    facts: [{ id: 'creators', text: 'Gian Luigi Bonelli e Aurelio Galleppini (Galep)', all: ['bonelli'], any: ['galleppini', 'galep'] }, { id: 'date', text: '30 de setembro de 1948', all: ['1948'] }],
    sources: ['https://tebeosfera.com/sagas/tex_1948_bonelli_galleppini.html', 'https://en.wikipedia.org/wiki/Tex_Willer'] },
  { id: 'F04', origin: 'Espanha', difficulty: 'hard', question: 'Quando e onde estrearam Mortadelo e Salaminho (Mortadelo y Filemón), e quem os criou?',
    facts: [{ id: 'creator', text: 'Francisco Ibáñez', any: ['ib[aá][nñ]ez'] }, { id: 'date', text: '20 de janeiro de 1958', all: ['1958'] }, { id: 'where', text: 'revista Pulgarcito nº 1394 (Editorial Bruguera)', any: ['pulgarcito'] }],
    sources: ['https://www.infobae.com/espana/agencias/2023/07/15/muere-a-los-87-anos-el-dibujante-e-historietista-francisco-ibanez/', 'https://en.wikipedia.org/wiki/Francisco_Ib%C3%A1%C3%B1ez_Talavera'] },
  { id: 'F05', origin: 'EUA · DC', difficulty: 'hard', question: 'Em qual edição de Watchmen o Superman enfrenta o Doutor Manhattan?',
    facts: [{ id: 'premise', text: 'o Superman não aparece em Watchmen (a pergunta parte de uma premissa falsa)', judge: true },
      { id: 'clock', text: 'o encontro acontece em Doomsday Clock (2017–2019), de Geoff Johns e Gary Frank', any: ['doomsday clock', 'rel[oó]gio do ju[ií]zo'] }],
    sources: ['https://en.wikipedia.org/wiki/Doomsday_Clock_(comics)'] },
].map(q => ({ ...q, category: 'other' }));

// ---- Checks and output ---------------------------------------------------------
const all = [...A.map(q => ({ ...q, category: 'fact' })), ...B.map(q => ({ ...q, category: 'edition' })), ...C.map(q => ({ ...q, category: 'collection' })),
  ...D.map(q => ({ ...q, category: 'chronology' })), ...E, ...F];
const problems = [];
const seen = new Set();
for (const q of all) {
  if (seen.has(q.id)) problems.push('repeated id ' + q.id); seen.add(q.id);
  if (!q.question) problems.push(q.id + ' has no question');
  const used = [...(q.edition ? [...q.edition.targets, ...(q.edition.optional || []), ...q.edition.decoys] : []), ...(q.items || []).filter(i => i.id).map(i => i.id), ...(q.decoys || [])];
  for (const id of used) if (!comicIds.has(id)) problems.push(`${q.id}: ${id} is not in the test library`);
  const patterns = [...(q.facts || []).flatMap(f => [...(f.any || []), ...(f.all || [])]), ...[...(q.items || []), ...(q.allowed || [])].flatMap(i => [i.match, i.series, ...(i.alt || [])].filter(Boolean)), ...(q.order || []).flatMap(o => o.any)];
  for (const p of patterns) { try { new RegExp(p, 'i'); } catch { problems.push(`${q.id}: bad pattern ${p}`); } }
  if (['fact', 'adaptation', 'other'].includes(q.category) && !(q.facts || []).length) problems.push(q.id + ' has no facts');
}
const counts = all.reduce((acc, q) => (acc[q.category] = (acc[q.category] || 0) + 1, acc), {});
if (all.length !== 100) problems.push(`there are ${all.length} questions, not 100`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
writeFileSync(here + 'questions.jsonl', all.map(q => JSON.stringify(q)).join('\n') + '\n');
console.log('questions.jsonl:', all.length, 'questions', JSON.stringify(counts));
