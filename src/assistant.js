// Comics assistant: a conversational helper that knows the user's library and
// reading history, powered by Claude through the user's own API key.
// The key and the conversation stay on this device.
import { collectionItems, findCollection, proposeCollection, cleanProposal, cleanNote } from './collection-order.js';
import { volumeMapText } from './volume-map.js';

const KEY_STORAGE = 'cloudpanels-ai-key';
const CHAT_STORAGE = 'cloudpanels-ai-chat-v1';
const OPTIONS_STORAGE = 'cloudpanels-ai-options-v1';
export const ASSISTANT_MODEL = 'claude-sonnet-5-5';
const MAX_CONTEXT_CHARS = 60000;

const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} };

const keptMessage = ({ role, text, proposals }) => {
  const kept = role === 'assistant' && Array.isArray(proposals) ? proposals.map(cleanProposal).filter(Boolean) : [];
  return kept.length ? { role, text, proposals: kept } : { role, text };
};

export const assistantStore = {
  get key() { return read(KEY_STORAGE) || ''; },
  set key(value) { write(KEY_STORAGE, value ? String(value).trim() : null); },
  get options() { try { return { voice: false, web: true, ...JSON.parse(read(OPTIONS_STORAGE) || '{}') }; } catch { return { voice: false, web: true }; } },
  setOption(name, value) { const next = { ...this.options, [name]: value }; write(OPTIONS_STORAGE, JSON.stringify(next)); return next; },
  // Each answer keeps the collections it proposed (the cards), and what became of them.
  loadChat() { try { const value = JSON.parse(read(CHAT_STORAGE) || '[]'); return Array.isArray(value) ? value.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string').slice(-40).map(keptMessage) : []; } catch { return []; } },
  saveChat(messages) { write(CHAT_STORAGE, JSON.stringify(messages.slice(-40).map(keptMessage))); },
  clearChat() { write(CHAT_STORAGE, null); },
};

/** Issue number from metadata or from a filename such as "Saga 012 (2013).cbr". */
export function issueNumber(comic) {
  const raw = String(comic?.metadata?.issue ?? '').trim();
  if (raw && Number.isFinite(Number(raw))) return Number(raw);
  const name = String(comic?.name || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/\((?:19|20)\d\d\)/g, ' ');
  const hash = name.match(/#\s*(\d{1,4}(?:\.\d)?)/);
  if (hash) return Number(hash[1]);
  const numbers = [...name.matchAll(/(?:^|[\s_\-.])(\d{1,4})(?=$|[\s_\-.)])/g)].map(m => Number(m[1])).filter(n => n < 2000 || n > 2100);
  return numbers.length ? numbers[numbers.length - 1] : null;
}

function seriesName(comic) {
  const m = comic?.metadata || {};
  if (m.series) return String(m.series);
  const title = String(m.title || comic?.name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  return title.replace(/\((?:19|20)\d\d\)/g, '').replace(/#?\s*\d{1,4}(?:\.\d)?\s*$/, '').replace(/[\s_\-.]+(?:\d{1,4})\b.*$/, '').trim() || title;
}

/** Ranges such as "1-4, 9-12" and the numbers missing between them. */
export function issueRanges(numbers) {
  const sorted = [...new Set(numbers.filter(n => Number.isInteger(n)))].sort((a, b) => a - b);
  const ranges = [], missing = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i; while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    ranges.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    if (j + 1 < sorted.length) for (let n = sorted[j] + 1; n < sorted[j + 1] && missing.length < 60; n++) missing.push(n);
    i = j;
  }
  return { ranges: ranges.join(', '), missing };
}

/**
 * A compact description of the library and reading history for the model.
 * Each comic gets a short reference (c1, c2…) the model can cite.
 */
export function libraryContext(state, { folderOf } = {}) {
  const comics = state.comics || [], progress = state.progress || {};
  const favorites = new Set(state.favorites || []), later = new Set(state.readLater || []);
  const refs = new Map(), byRef = new Map();
  comics.forEach((comic, index) => { const ref = 'c' + (index + 1); refs.set(comic.id, ref); byRef.set(ref, comic.id); });
  const status = comic => { const p = progress[comic.id]; if (!p) return 'não lido'; if (p.status === 'finished') return 'lido'; if (p.status === 'reading') return `lendo (pág. ${p.page + 1}/${p.pageCount})`; return 'não lido'; };
  const groups = new Map();
  for (const comic of comics) {
    const key = seriesName(comic).toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: seriesName(comic), comics: [] });
    groups.get(key).comics.push(comic);
  }
  const recent = comics.filter(c => progress[c.id]?.updatedAt && progress[c.id].status !== 'unread')
    .sort((a, b) => String(progress[b.id].updatedAt).localeCompare(String(progress[a.id].updatedAt))).slice(0, 25);
  const lines = [];
  lines.push(`Biblioteca: ${comics.length} quadrinhos em ${groups.size} séries.`);
  if (recent.length) {
    lines.push('', 'Leituras mais recentes (mais nova primeiro):');
    for (const c of recent) lines.push(`- [[${refs.get(c.id)}]] ${c.metadata?.title || c.name} — ${status(c)}`);
  }
  const fav = comics.filter(c => favorites.has(c.id));
  if (fav.length) lines.push('', 'Favoritos: ' + fav.slice(0, 40).map(c => `[[${refs.get(c.id)}]] ${c.metadata?.title || c.name}`).join('; '));
  const queued = comics.filter(c => later.has(c.id));
  if (queued.length) lines.push('', 'Ler depois: ' + queued.slice(0, 40).map(c => `[[${refs.get(c.id)}]] ${c.metadata?.title || c.name}`).join('; '));
  lines.push('', 'Séries na biblioteca (edições que o usuário tem; lidas; faltando entre as que tem):');
  const sortedGroups = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  let detailed = true;
  for (const group of sortedGroups) {
    const numbers = group.comics.map(issueNumber), { ranges, missing } = issueRanges(numbers);
    const read = group.comics.filter(c => progress[c.id]?.status === 'finished').length;
    const reading = group.comics.filter(c => progress[c.id]?.status === 'reading');
    const publisher = group.comics.find(c => c.metadata?.publisher)?.metadata.publisher;
    const folder = folderOf?.(group.comics[0]);
    let line = `• ${group.name}${publisher ? ` (${publisher})` : ''}${folder ? ` [pasta: ${folder}]` : ''}: ${group.comics.length} ed.${ranges ? ` nº ${ranges}` : ''}; lidas ${read}/${group.comics.length}`;
    if (reading.length) line += `; lendo ${reading.map(c => `[[${refs.get(c.id)}]]`).join(' ')}`;
    if (missing.length) line += `; faltando: ${missing.join(', ')}`;
    if (detailed) {
      const items = group.comics.slice().sort((a, b) => (issueNumber(a) ?? 1e9) - (issueNumber(b) ?? 1e9)).slice(0, 80)
        .map(c => `[[${refs.get(c.id)}]]${issueNumber(c) != null ? '#' + issueNumber(c) : ' ' + (c.metadata?.title || c.name)}${progress[c.id]?.status === 'finished' ? '✓' : ''}`);
      line += `\n   ${items.join(' ')}`;
    }
    lines.push(line);
    if (lines.join('\n').length > MAX_CONTEXT_CHARS) { if (detailed) { detailed = false; } else { lines.push('… (biblioteca grande: lista resumida)'); break; } }
  }
  return { text: lines.join('\n').slice(0, MAX_CONTEXT_CHARS + 4000), byRef };
}

// ---- The whole library, reachable through tools ---------------------------
// Instead of squeezing a big collection into one message (which got cut off),
// the assistant receives a short overview and looks up any folder, series or
// comic with these tools, which run here on the device.
const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function buildLibraryIndex(state, { folderOf } = {}) {
  const comics = state?.comics || [], progress = state?.progress || {};
  const favorites = new Set(state?.favorites || []), later = new Set(state?.readLater || []);
  const byRef = new Map(), entries = [];
  comics.forEach((comic, index) => {
    const ref = 'c' + (index + 1); byRef.set(ref, comic.id);
    const p = progress[comic.id];
    let folder = ''; try { folder = String(folderOf?.(comic) || ''); } catch { folder = ''; }
    const status = p?.status === 'finished' ? 'finished' : p?.status === 'reading' ? 'reading' : 'unread';
    const title = String(comic.metadata?.title || comic.name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
    entries.push({ id: comic.id, ref, title, name: comic.name, size: Number(comic.size) || 0, folder, series: seriesName(comic), issue: issueNumber(comic),
      publisher: comic.metadata?.publisher || '', year: comic.metadata?.year || '', status, page: p?.page, pageCount: p?.pageCount,
      updatedAt: p?.updatedAt || '', favorite: favorites.has(comic.id), later: later.has(comic.id),
      haystack: fold([title, comic.name, folder, seriesName(comic), comic.metadata?.publisher, comic.metadata?.year, (comic.metadata?.characters || []).join(' ')].join(' ')) });
  });
  const folders = new Map();
  const folderNode = path => { if (!folders.has(path)) folders.set(path, { path, comics: 0, read: 0, reading: 0, children: new Set(), direct: [] }); return folders.get(path); };
  folderNode('');
  for (const entry of entries) {
    const parts = entry.folder ? entry.folder.split(' / ') : [];
    folderNode(entry.folder).direct.push(entry);
    for (let depth = 0; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join(' / '), node = folderNode(path);
      node.comics++; if (entry.status === 'finished') node.read++; if (entry.status === 'reading') node.reading++;
      if (depth < parts.length) node.children.add(parts.slice(0, depth + 1).join(' / '));
    }
  }
  return { entries, byRef, folders };
}

const statusText = entry => entry.status === 'finished' ? 'lido' : entry.status === 'reading' ? `lendo (pág. ${(entry.page ?? 0) + 1}/${entry.pageCount || '?'})` : 'não lido';
const entryLine = entry => `[[${entry.ref}]] ${entry.title}${entry.issue != null ? ` (#${entry.issue})` : ''}${entry.folder ? ` — pasta: ${entry.folder}` : ''} — ${statusText(entry)}${entry.favorite ? ' — favorito' : ''}`;
const byFolderAndIssue = (a, b) => a.folder.localeCompare(b.folder, undefined, { numeric: true }) || (a.issue ?? 1e9) - (b.issue ?? 1e9) || a.title.localeCompare(b.title, undefined, { numeric: true });

/** A short overview for the system prompt: counts, the folder tree, what is being read. */
export function libraryBrief(index, { maxFolders = 500 } = {}) {
  const { entries, folders } = index, lines = [];
  const root = folders.get('');
  lines.push(`Biblioteca: ${entries.length} quadrinhos em ${Math.max(0, folders.size - 1)} pastas; ${root?.read || 0} lidos, ${root?.reading || 0} em andamento.`);
  const reading = entries.filter(e => e.status === 'reading').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 15);
  if (reading.length) lines.push('', 'Lendo agora:', ...reading.map(e => '- ' + entryLine(e)));
  const recent = entries.filter(e => e.status === 'finished' && e.updatedAt).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 15);
  if (recent.length) lines.push('', 'Lidos recentemente:', ...recent.map(e => '- ' + entryLine(e)));
  const favorites = entries.filter(e => e.favorite).slice(0, 25);
  if (favorites.length) lines.push('', 'Favoritos: ' + favorites.map(e => `[[${e.ref}]] ${e.title}`).join('; '));
  // Folder tree, breadth first, so the top levels always fit.
  const tree = [], queue = [...(root?.children || [])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  while (queue.length && tree.length < maxFolders) {
    const path = queue.shift(), node = folders.get(path);
    tree.push(node);
    queue.push(...[...node.children].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  }
  if (tree.length) {
    tree.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    lines.push('', 'Pastas (caminho — quadrinhos, lidos):', ...tree.map(node => `- ${node.path} — ${node.comics}, ${node.read} lidos${node.reading ? `, ${node.reading} em andamento` : ''}`));
    if (folders.size - 1 > tree.length) lines.push(`(Há mais ${folders.size - 1 - tree.length} subpastas: abra-as com list_folder.)`);
  }
  return lines.join('\n');
}

const toolText = (lines, total, shown, offset) => [...lines, total > offset + shown ? `(Mostrando ${offset + 1}–${offset + shown} de ${total}. Peça offset=${offset + shown} para ver mais.)` : `(${total} no total.)`].join('\n');

/** The library tools: Claude tool definitions plus the code that answers them. */
export function libraryTools(index) {
  const { entries, folders } = index;
  const clampInt = (value, low, high, fallback) => Number.isFinite(Number(value)) ? Math.max(low, Math.min(high, Math.floor(Number(value)))) : fallback;
  const statusFilter = status => entry => !status || status === 'any' || entry.status === status;
  const findFolder = raw => {
    const wanted = fold(String(raw || '').replace(/\s*\/\s*/g, ' / ').trim());
    if (!wanted) return folders.get('');
    for (const node of folders.values()) if (fold(node.path) === wanted) return node;
    const candidates = [...folders.values()].filter(node => node.path && (fold(node.path).endsWith(wanted) || fold(node.path.split(' / ').pop()) === wanted));
    return candidates.length === 1 ? candidates[0] : candidates.sort((a, b) => a.path.length - b.path.length)[0] || null;
  };
  return {
    search_library: {
      definition: { name: 'search_library', description: 'Busca na biblioteca inteira do usuário (todas as pastas) por título, série, editora, personagem, ano ou nome de pasta. Retorna cada revista com seu código [[cN]], pasta e situação de leitura.',
        input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Palavras para buscar; vazio lista tudo.' }, status: { type: 'string', enum: ['any', 'unread', 'reading', 'finished'] }, folder: { type: 'string', description: 'Limitar a uma pasta (caminho como "DC / Batman").' }, offset: { type: 'integer' }, limit: { type: 'integer' } } } },
      run(input = {}) {
        const phrase = fold(input.query).replace(/[^a-z0-9]+/g, ' ').trim(), terms = phrase.split(' ').filter(Boolean);
        const offset = clampInt(input.offset, 0, 1e6, 0), limit = clampInt(input.limit, 1, 80, 40);
        const scope = input.folder ? findFolder(input.folder) : null;
        if (input.folder && !scope) return `Nenhuma pasta encontrada para "${input.folder}".`;
        // Numbers match whole numbers only ("7" is not "17"); the closest
        // matches (whole phrase, series name) come first.
        const tests = terms.map(term => /^\d+$/.test(term) ? (text => new RegExp(`(^|[^0-9])0*${term}([^0-9]|$)`).test(text)) : (text => text.includes(term)));
        const score = e => { const words = e.haystack.replace(/[^a-z0-9]+/g, ' '); return (phrase && fold(e.series).replace(/[^a-z0-9]+/g, ' ').trim() === phrase ? 4 : 0) + (phrase && words.includes(phrase) ? 2 : 0); };
        const matches = entries.filter(e => (!scope || !scope.path || e.folder === scope.path || e.folder.startsWith(scope.path + ' / ')) && statusFilter(input.status)(e) && tests.every(test => test(e.haystack.replace(/[^a-z0-9]+/g, ' '))))
          .map(e => [score(e), e]).sort((a, b) => b[0] - a[0] || byFolderAndIssue(a[1], b[1])).map(([, e]) => e);
        if (!matches.length) return 'Nada encontrado na biblioteca com esses termos.';
        const page = matches.slice(offset, offset + limit);
        return toolText(page.map(entryLine), matches.length, page.length, offset);
      },
    },
    list_folder: {
      definition: { name: 'list_folder', description: 'Mostra o conteúdo de uma pasta da biblioteca: subpastas (com contagens) e revistas dentro dela. Sem caminho, mostra a raiz.',
        input_schema: { type: 'object', properties: { path: { type: 'string', description: 'Caminho da pasta, como aparece na lista de pastas.' }, offset: { type: 'integer' } } } },
      run(input = {}) {
        const node = findFolder(input.path);
        if (!node) return `Pasta "${input.path}" não encontrada. Use search_library para procurar pelo nome.`;
        const offset = clampInt(input.offset, 0, 1e6, 0);
        const lines = [`Pasta: ${node.path || '(raiz)'} — ${node.comics} quadrinhos, ${node.read} lidos.`];
        const children = [...node.children].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        if (children.length && !offset) lines.push('Subpastas:', ...children.map(path => { const child = folders.get(path); return `- ${path} — ${child.comics}, ${child.read} lidos`; }));
        const direct = node.direct.slice().sort(byFolderAndIssue), page = direct.slice(offset, offset + 80);
        if (direct.length) lines.push('Revistas nesta pasta:', toolText(page.map(entryLine), direct.length, page.length, offset));
        return lines.join('\n');
      },
    },
    series_status: {
      definition: { name: 'series_status', description: 'Situação de uma série na coleção: edições que o usuário tem, quais leu e quais números faltam entre as que tem.',
        input_schema: { type: 'object', properties: { series: { type: 'string' } }, required: ['series'] } },
      run(input = {}) {
        const wanted = fold(input.series).trim();
        if (!wanted) return 'Informe o nome da série.';
        const groups = new Map();
        for (const entry of entries) if (fold(entry.series).includes(wanted) || fold(entry.title).includes(wanted)) {
          const key = entry.series + '\u0000' + entry.folder; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(entry);
        }
        if (!groups.size) return `A série "${input.series}" não está na biblioteca.`;
        return [...groups.values()].slice(0, 12).map(list => {
          list.sort(byFolderAndIssue);
          const { ranges, missing } = issueRanges(list.map(e => e.issue));
          return [`Série: ${list[0].series}${list[0].folder ? ` (pasta: ${list[0].folder})` : ''} — ${list.length} edições${ranges ? `, nº ${ranges}` : ''}; lidas ${list.filter(e => e.status === 'finished').length}${missing.length ? `; faltando: ${missing.join(', ')}` : ''}`,
            ...list.slice(0, 120).map(e => '  ' + entryLine(e))].join('\n');
        }).join('\n\n');
      },
    },
    reading_history: {
      definition: { name: 'reading_history', description: 'Histórico de leitura: revistas em andamento, lidas (mais recentes primeiro) ou não lidas.',
        input_schema: { type: 'object', properties: { status: { type: 'string', enum: ['reading', 'finished', 'unread'] }, offset: { type: 'integer' } }, required: ['status'] } },
      run(input = {}) {
        const status = ['reading', 'finished', 'unread'].includes(input.status) ? input.status : 'reading', offset = clampInt(input.offset, 0, 1e6, 0);
        const list = entries.filter(e => e.status === status).sort((a, b) => status === 'unread' ? byFolderAndIssue(a, b) : String(b.updatedAt).localeCompare(String(a.updatedAt)));
        if (!list.length) return 'Nenhuma revista nessa situação.';
        const page = list.slice(offset, offset + 50);
        return toolText(page.map(entryLine), list.length, page.length, offset);
      },
    },
  };
}

/**
 * Collections: the assistant sees the user's collections and proposes new ones
 * (or changes to one) in reading order. The app shows each proposal as a card
 * and only the user creates it, with a tap: the assistant never does.
 * `proposals` collects this answer's proposals; `collections` returns the current ones.
 */
export function collectionTools(index, { collections = () => [], proposals = [] } = {}) {
  const { entries, byRef } = index, comicsById = new Map(entries.map(entry => [entry.id, entry]));
  return {
    my_collections: {
      definition: { name: 'my_collections', description: 'As coleções que o usuário já tem: nome, quantas revistas e se seguem uma ordem de leitura própria. Com name, mostra o conteúdo daquela coleção na ordem, com os códigos [[cN]] e as edições que faltam.',
        input_schema: { type: 'object', properties: { name: { type: 'string', description: 'Nome de uma coleção, para ver o conteúdo dela.' } } } },
      run(input = {}) {
        const list = collections() || [];
        if (!list.length) return 'O usuário ainda não tem coleções.';
        if (!String(input.name || '').trim()) return ['Coleções do usuário:', ...list.map(c => `- ${c.name} — ${c.comicIds.length} revistas${c.ordered ? ', em ordem de leitura própria' : ''}${c.missing?.length ? `, ${c.missing.length} edições faltando` : ''}`)].join('\n');
        const collection = findCollection(list, input.name);
        if (!collection) return `Nenhuma coleção chamada "${input.name}". As coleções são: ${list.map(c => c.name).join('; ')}.`;
        const items = collectionItems(collection, comicsById);
        const sources = collection.ordered && collection.sources?.length ? `Conferida em: ${collection.sources.map(s => `${s.title} (${s.url})`).join('; ')}.` : '';
        return [`Coleção: ${collection.name} — ${collection.ordered ? 'em ordem de leitura própria' : 'feita à mão, sem ordem própria'}; ${items.length} itens.`, ...(sources ? [sources] : []),
          ...items.slice(0, 400).map(item => (item.type === 'comic' ? `${item.position}. ${entryLine(item.comic)}` : `${item.position}. (faltando, não está na biblioteca) ${item.title}`)
            + (item.note ? ` — O que ler: ${item.note.text}${item.note.page ? ` (começa na pág. ${item.note.page}${item.note.chapter ? `, capítulo ${item.note.chapter}` : ''})` : ''}` : ''))].join('\n');
      },
    },
    propose_collection: {
      definition: { name: 'propose_collection', description: 'Propõe ao usuário uma coleção na ordem de leitura, ou a mudança de uma coleção que já existe. O app mostra um cartão com a ordem e só o usuário cria, tocando no botão. A ordem usa os códigos [[cN]] das ferramentas; edições da ordem que não estão na biblioteca entram como {"missing":"Título #N"} no lugar delas.',
        input_schema: { type: 'object', properties: {
          name: { type: 'string', description: 'Nome da coleção.' },
          order: { type: 'array', description: 'A ordem de leitura completa, da primeira à última edição.', items: { type: 'object', properties: {
            ref: { type: 'string', description: 'Código de uma revista da biblioteca, como c12.' },
            missing: { type: 'string', description: 'Edição que faz parte da ordem mas não está na biblioteca, como "Civil War: Front Line #1".' },
            kind: { type: 'string', enum: ['essential', 'extra'], description: '"extra" para complementos (prelúdio, epílogo, tie-in, história paralela), que ele pode deixar de fora no cartão. Deixe de fora nos itens da história principal.' },
            note: { type: 'string', description: 'Só para volumes grandes que juntam várias edições (omnibus, TPB, capa dura, encadernado, Deluxe, Absolute, coleção histórica): o que ler dele para esta coleção, em uma ou duas frases curtas. Ex.: "Só os capítulos 8 a 12 (Uncanny X-Men #141 a #145). O resto do volume são outras histórias." ou "Leia inteira: o volume todo é esta história." Revista comum fica sem note.' },
            chapter: { type: 'string', description: 'Onde começa a parte a ler (só com note): a edição, como "Uncanny X-Men #141", ou o capítulo, como "8".' },
            page: { type: 'integer', description: 'A primeira página da parte a ler (1 = a primeira do arquivo). Só quando read_volume ou read_comic_details mostrou onde começam as edições desse arquivo; nunca estime.' },
            endPage: { type: 'integer', description: 'A última página da parte a ler, inclusive, pelo mesmo mapa (sem o material extra do fim). Deixe de fora só quando não souber.' },
            parts: { type: 'array', description: 'Só quando a parte a ler tiver trechos separados (como #141 a #142 e depois #145): todos os trechos, na ordem, pelo mapa do volume. page, endPage e chapter ficam com os do primeiro.', items: { type: 'object', properties: {
              page: { type: 'integer', description: 'A primeira página do trecho.' }, endPage: { type: 'integer', description: 'A última página do trecho, inclusive.' }, chapter: { type: 'string', description: 'A edição onde o trecho começa.' } }, required: ['page', 'endPage'] } } } } },
          sources: { type: 'array', description: 'As páginas da web onde você conferiu a ordem (até 8): título e endereço.', items: { type: 'object', properties: {
            title: { type: 'string', description: 'Nome do site ou da página, como "Comic Book Herald".' }, url: { type: 'string', description: 'Endereço da página (https://...).' } }, required: ['url'] } },
          replace: { type: 'string', description: 'Só para mudar uma coleção que já existe: o nome dela. A ordem enviada substitui a anterior inteira.' } },
          required: ['name', 'order'] } },
      run(input = {}) {
        const result = proposeCollection(input, { byRef, comicsById, collections: collections() || [] });
        if (result.error) return result.error;
        const proposal = result.proposal, same = proposals.findIndex(p => p.name.toLowerCase() === proposal.name.toLowerCase() || (proposal.replaceId && p.replaceId === proposal.replaceId));
        if (same >= 0) proposals.splice(same, 1);
        proposals.push(proposal);
        const tips = Object.keys(proposal.notes || {}).length;
        const extras = (proposal.extras || []).length + proposal.missing.filter(m => m.extra).length;
        return `Proposta pronta: "${proposal.name}" com ${proposal.comicIds.length} revistas da biblioteca${proposal.missing.length ? ` e ${proposal.missing.length} edições faltando` : ''}${proposal.sources.length ? `; conferida em ${proposal.sources.length} ${proposal.sources.length === 1 ? 'fonte' : 'fontes'}` : '; sem fontes informadas'}${tips ? `; ${tips} ${tips === 1 ? 'dica' : 'dicas'} do que ler em volumes grandes` : ''}${extras ? `; ${extras} ${extras === 1 ? 'complemento marcado' : 'complementos marcados'} como extra` : ''}${proposal.replaceName ? `, substituindo a coleção "${proposal.replaceName}"` : ''}${proposal.repeated.length ? `; repetidas ignoradas: ${proposal.repeated.join(', ')}` : ''}. O app mostra um cartão com a ordem inteira e o usuário confirma tocando no botão; nada foi criado ainda. Agora responda curto, sem repetir a lista.`;
      },
    },
  };
}

/**
 * The details file inside comics (ComicInfo.xml in CBZ files): series, volume,
 * number and year as the publisher or a catalogue wrote them. `readDetails(id)`
 * comes from the app: it opens the comic only to read that file (null when
 * the format has none to read).
 */
export function comicDetailsTools(index, { readDetails } = {}) {
  const { entries, byRef } = index, comicsById = new Map(entries.map(entry => [entry.id, entry]));
  const fields = [['Série', 'series'], ['Volume', 'volume'], ['Número', 'issue'], ['Ano', 'year'], ['Editora', 'publisher'], ['Título', 'title']];
  const megabytes = bytes => bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : '';
  async function one(ref) {
    const id = byRef.get(ref), entry = id ? comicsById.get(id) : null;
    if (!entry) return `${ref}: não é um código de revista da biblioteca.`;
    const size = megabytes(entry.size);
    try {
      const found = await readDetails(id);
      if (!found) return `[[${ref}]] ${entry.name}${size ? ` (${size})` : ''}: este formato não tem ficha legível (só arquivos CBZ têm).`;
      const parts = fields.filter(([, key]) => found[key]).map(([label, key]) => `${label}: ${String(found[key]).slice(0, 160)}`);
      if (found.pages) parts.push(`Páginas: ${found.pages}`);
      if (size) parts.push(size);
      const lines = [parts.length && fields.some(([, key]) => found[key]) ? `[[${ref}]] ${entry.name} — ${parts.join('; ')}` : `[[${ref}]] ${entry.name} — sem ficha ComicInfo${parts.length ? `; ${parts.join('; ')}` : ''}`];
      // Where its chapters start, when the file itself says so (for the tips' page).
      const chapters = Array.isArray(found.chapters) ? found.chapters : [];
      if (chapters.length) lines.push(`   Capítulos (página onde começa): ${chapters.slice(0, 80).map((c, i) => `${i + 1}) pág. ${c.page} — ${String(c.label).slice(0, 80)}`).join('; ')}${chapters.length > 80 ? `; … e mais ${chapters.length - 80}` : ''}`);
      else if (found.pages >= 60) lines.push('   O arquivo não marca onde começa cada capítulo.');
      return lines.join('\n');
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      return `[[${ref}]] ${entry.name}: não deu para ler agora (${String(error?.message || error).slice(0, 140)}).`;
    }
  }
  return {
    read_comic_details: {
      definition: { name: 'read_comic_details', description: 'Lê a ficha (ComicInfo) gravada dentro dos arquivos CBZ da biblioteca: série, volume (ano em que a série começou), número, ano, editora e título, como a editora ou um catalogador gravou; e também quantas páginas o arquivo tem e, quando o próprio arquivo marca, a página onde começa cada capítulo. Use quando o nome do arquivo deixar dúvida sobre qual edição é (volume, número, anual, edição .1) e para os volumes grandes (omnibus, TPB, encadernados). Até 10 revistas por vez.',
        input_schema: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' }, description: 'Códigos das revistas, como ["c12", "c13"].' } }, required: ['refs'] } },
      async run(input = {}) {
        const refs = [...new Set((Array.isArray(input.refs) ? input.refs : [input.refs]).map(ref => String(ref ?? '').replace(/[[\]\s]/g, '')).filter(Boolean))].slice(0, 10);
        if (!refs.length) return 'Mande os códigos das revistas em refs, como ["c12"].';
        if (typeof readDetails !== 'function') return 'Não dá para ler a ficha das revistas agora.';
        const lines = new Array(refs.length); let next = 0;
        const worker = async () => { while (next < refs.length) { const at = next++; lines[at] = await one(refs[at]); } };
        await Promise.all([worker(), worker(), worker()]);
        return lines.join('\n');
      },
    },
  };
}

// ---- Reading tips for a collection already made ------------------------------
// For reading orders made before tips existed: the AI looks at the big volumes
// of one collection and writes what to read of each. Its order and its items
// do not change; only the tips are written (set_reading_tips, once, at the end).
const LANGUAGE_NAME = { 'pt-BR': 'português do Brasil', es: 'espanhol' };
export function tipsPrompt(language = 'en') {
  return `Você escreve dicas de leitura para uma coleção de quadrinhos que já está pronta, no app CloudPanels. A ordem e os itens da coleção não mudam: você só escreve as dicas.

- Para cada item que for um volume grande que junta várias edições (omnibus, TPB, capa dura, encadernado, Deluxe, Absolute, coleção histórica, ou um arquivo de muitas páginas): descubra quais edições ele junta — pesquise na web e leia a página com web_fetch em fontes confiáveis (Metron, Grand Comics Database, Comic Book Herald, Complete Marvel Reading Order, o site da editora, as wikis da Fandom; para edições brasileiras, o Guia dos Quadrinhos) — e diga em note o que ler dele para esta coleção: só os capítulos ou edições que fazem parte dela (com os números das edições) ou "Leia inteira" quando o volume todo faz parte. Uma ou duas frases curtas.
- Revista comum (uma edição só) fica sem dica. Decida você quais capítulos ler, juntando o que já sabe com a pesquisa; nunca invente.
- Páginas: informe page só quando o pedido trouxer o mapa do volume (lido do próprio arquivo, página por página) ou quando read_comic_details mostrar onde começam os capítulos do arquivo. Com o mapa, informe em chapter a edição onde começa a parte a ler (como "Uncanny X-Men #141"), em page a primeira página dela e em endPage a última página da parte; e diga as páginas na note (por exemplo "Leia as págs. 186 a 233: Uncanny X-Men #141 e #142"); com trechos separados, informe todos em parts. Sem isso, dê a dica geral (quais edições ler), sem page: nunca estime páginas.
- No fim, chame set_reading_tips uma vez só, com todas as dicas (uma lista vazia se não houver volume grande). Depois, responda só "Pronto."
- Escreva as dicas em ${LANGUAGE_NAME[language] || 'inglês (English)'}.`;
}
/** What the AI is told about the collection: its items in order, with what helps to spot a big volume. */
export function tipsRequest(collection, index, { comicsById = new Map(), progress = {}, maps = new Map() } = {}) {
  const refOf = new Map(index.entries.map(entry => [entry.id, entry])), mb = bytes => bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : '';
  const lines = collectionItems(collection, comicsById).slice(0, 400).map(item => {
    if (item.type !== 'comic') return `${item.position}. (não está na biblioteca) ${item.title}`;
    const entry = refOf.get(item.comic.id), pages = progress[item.comic.id]?.pageCount;
    const facts = [entry?.folder ? `pasta: ${entry.folder}` : '', mb(Number(item.comic.size) || 0), pages ? `${pages} páginas` : ''].filter(Boolean).join(' — ');
    const tip = item.note ? ` — dica atual: ${item.note.text}` : '';
    // A volume already read on this device: its map comes along, at no cost.
    const map = maps.get(item.comic.id), mapLines = map ? `\n   Mapa do volume (já lido do arquivo): ${volumeMapText(map).replace(/\n/g, '\n   ')}` : '';
    return `${item.position}. [[${entry?.ref || '?'}]] ${item.comic.metadata?.title || item.comic.name} (arquivo: ${item.comic.name})${facts ? ` — ${facts}` : ''}${tip}${mapLines}`;
  });
  return `Coleção: ${collection.name}${collection.sources?.length ? ` (ordem conferida em: ${collection.sources.map(s => s.title).join(', ')})` : ''}\nItens, na ordem:\n${lines.join('\n')}\n\nEscreva as dicas de leitura dos volumes grandes desta coleção.`;
}
// ---- A detailed tip for one volume of a collection ---------------------------
// He asks for it on the volume itself: the app reads that volume page by page
// (its map: where each issue starts and ends) and the AI rewrites its tip with
// the exact pages. Nothing else in the collection changes.
export function detailTipPrompt(language = 'en') {
  return `Você escreve a dica de leitura detalhada de UM volume de uma coleção de quadrinhos que já está pronta, no app CloudPanels. A ordem e os itens da coleção não mudam: você só reescreve a dica deste volume.

- O pedido traz a coleção na ordem, o volume (marcado com ►), a dica atual dele e o mapa do volume: em que página começa e termina cada edição, lido do próprio arquivo, página por página. As páginas do mapa são as certas.
- Decida quais edições do volume fazem parte desta coleção, pela ordem da coleção, pela dica atual e pelo que você sabe (pesquise na web só se precisar). Quem decide é você; nunca invente.
- Chame set_reading_tips uma vez só, com uma dica só, para este volume: em note, as páginas exatas e as edições, em uma ou duas frases curtas (por exemplo "Leia as págs. 186 a 233: Uncanny X-Men #141 e #142."); em chapter, a edição onde começa a parte a ler; em page, a primeira página dela; em endPage, a última página da parte.
- Se a parte a ler tiver trechos separados, diga todos na note, com as páginas de cada um, informe todos em parts (page, endPage e chapter de cada trecho) e use em page, endPage e chapter os do primeiro trecho. Se a coleção usa o volume inteiro, diga "Leia inteira" com as páginas das edições (sem a abertura e o material extra).
- Depois, responda só "Pronto."
- Escreva a dica em ${LANGUAGE_NAME[language] || 'inglês (English)'}.`;
}
/** What the AI is told for one volume's detailed tip: the collection, the volume marked, its tip and its map. */
export function detailTipRequest(collection, index, comic, mapText, { comicsById = new Map(), progress = {} } = {}) {
  const refOf = new Map(index.entries.map(entry => [entry.id, entry]));
  const lines = collectionItems(collection, comicsById).slice(0, 400).map(item => {
    if (item.type !== 'comic') return `${item.position}. (não está na biblioteca) ${item.title}`;
    const entry = refOf.get(item.comic.id), pages = progress[item.comic.id]?.pageCount, here = item.comic.id === comic.id;
    return `${here ? '► ' : ''}${item.position}. [[${entry?.ref || '?'}]] ${item.comic.metadata?.title || item.comic.name}${pages ? ` — ${pages} páginas` : ''}${item.note ? ` — dica atual: ${item.note.text}` : ''}`;
  });
  const entry = refOf.get(comic.id);
  return `Coleção: ${collection.name}${collection.sources?.length ? ` (ordem conferida em: ${collection.sources.map(s => s.title).join(', ')})` : ''}\nItens, na ordem:\n${lines.join('\n')}\n\nVolume: [[${entry?.ref || '?'}]] ${comic.metadata?.title || comic.name} (arquivo: ${comic.name})\nMapa do volume: ${mapText}\n\nEscreva a dica detalhada deste volume, com as páginas exatas.`;
}
export function tipsTools(index, collection, { onTips } = {}) {
  const held = new Set(collection?.comicIds || []);
  return {
    set_reading_tips: {
      definition: { name: 'set_reading_tips', description: 'Grava as dicas de leitura desta coleção, uma vez só, no fim: para cada volume grande, o que ler dele. Itens sem dica ficam de fora. A ordem da coleção não muda.',
        input_schema: { type: 'object', properties: { tips: { type: 'array', description: 'Uma dica por volume grande.', items: { type: 'object', properties: {
          ref: { type: 'string', description: 'Código da revista na coleção, como c12.' },
          note: { type: 'string', description: 'O que ler dele para esta coleção, em uma ou duas frases curtas.' },
          chapter: { type: 'string', description: 'Onde começa a parte a ler: a edição (como "Uncanny X-Men #141") ou o capítulo (como "8").' },
          page: { type: 'integer', description: 'A primeira página da parte a ler (1 = a primeira do arquivo). Só quando o mapa do volume ou read_comic_details mostrou onde começam as edições; nunca estime.' },
          endPage: { type: 'integer', description: 'A última página da parte a ler, inclusive, pelo mesmo mapa (sem o material extra do fim). Deixe de fora só quando não souber.' },
          parts: { type: 'array', description: 'Só quando a parte a ler tiver trechos separados (como #141 a #142 e depois #145): todos os trechos, na ordem, pelo mapa do volume. page, endPage e chapter ficam com os do primeiro.', items: { type: 'object', properties: {
            page: { type: 'integer', description: 'A primeira página do trecho.' }, endPage: { type: 'integer', description: 'A última página do trecho, inclusive.' }, chapter: { type: 'string', description: 'A edição onde o trecho começa.' } }, required: ['page', 'endPage'] } } }, required: ['ref', 'note'] } } }, required: ['tips'] } },
      run(input = {}) {
        const notes = {}, ignored = [];
        for (const tip of Array.isArray(input.tips) ? input.tips.slice(0, 400) : []) {
          const code = String(tip?.ref ?? '').replace(/[[\]\s]/g, ''), id = index.byRef.get(code);
          if (!id || !held.has(id)) { if (code) ignored.push(code); continue; }
          const note = cleanNote({ text: tip.note, chapter: tip.chapter, page: tip.page, endPage: tip.endPage, parts: tip.parts });
          if (note) notes[id] = note;
        }
        onTips?.(notes);
        const count = Object.keys(notes).length;
        return `Dicas gravadas: ${count}.${ignored.length ? ` Ignorados (não são desta coleção): ${ignored.join(', ')}.` : ''} Responda só "Pronto."`;
      },
    },
  };
}

/**
 * The reference sites the assistant may read whole pages from: issue
 * catalogues of every country, reading-order guides, encyclopedias and
 * publishers. (Comic Vine stays out: its terms for this use are not confirmed.
 * ComicBase never: its terms forbid giving its content to an AI.)
 */
export const COMIC_SOURCES = Object.freeze([
  // Catalogues and issue databases
  'comics.org', 'metron.cloud', 'leagueofcomicgeeks.com', 'comicbookroundup.com', 'tebeosfera.com', 'bedetheque.com', 'lastdodo.com', 'mangabaka.org',
  'lambiek.net', 'comichron.com', 'keycollectorcomics.com', 'dcuguide.com', 'guiadosquadrinhos.com', 'universohq.com',
  // Reading orders
  'cmro.travis-starnes.com', 'comicbookherald.com', 'crushingkrisis.com', 'comicbookreadingorders.com', 'marvelguides.com', 'omniversecomics.guide', 'comicbooktreasury.com',
  // Encyclopedias
  'wikipedia.org', 'fandom.com',
  // Publishers
  'marvel.com', 'dc.com', 'imagecomics.com', 'darkhorse.com', 'idwpublishing.com', 'boom-studios.com', 'dynamite.com', 'panini.com.br', 'fantagraphics.com',
  'dupuis.com', 'dargaud.com', 'casterman.com', 'lelombard.com', 'glenat.com', 'asterix.com', 'tintin.com', 'sergiobonelli.it', 'viz.com', 'kodansha.us', 'turmadamonica.uol.com.br']);
/** Never searched: ComicBase (its terms forbid giving its content to an AI) and sites that give comics away without the publishers. */
export const BLOCKED_SOURCES = Object.freeze(['comicbase.com', 'getcomics.org', 'getcomics.info']);

export function systemPrompt(context, language = 'en') {
  const reply = language === 'pt-BR' ? 'português do Brasil' : language === 'es' ? 'espanhol' : 'inglês (English)';
  const sourcesLabel = language === 'pt-BR' ? 'Fontes' : language === 'es' ? 'Fuentes' : 'Sources';
  return `Você é o assistente pessoal de quadrinhos do usuário, dentro do app CloudPanels (um leitor de HQs que lê a coleção dele no MEGA). Pense num mordomo de IA de filme: prestativo, entusiasmado com quadrinhos, direto e com um toque de bom humor — mas sem exagerar no personagem.

Responda sempre em ${reply}, mesmo que a biblioteca abaixo esteja descrita em português, de forma curta e fácil de ler no iPad (parágrafos curtos, listas quando ajudar). O usuário não é técnico.

O que você faz:
- Recomenda o que ler a seguir com base no que ele leu, está lendo e favoritou. Explique em uma frase por que cada indicação combina com ele.
- Monta ordens de leitura de séries, arcos e eventos, marcando o que ele já tem e já leu.
- Aponta edições que faltam na coleção, para ele saber o que procurar.
- Dá opinião sincera sobre séries e arcos (pontos fortes e fracos, sem spoilers a menos que ele peça).
- Cria coleções na ordem de leitura que ele pedir (ele confirma antes de criar).

Acesso à biblioteca:
- Abaixo há só um resumo. Você enxerga a biblioteca INTEIRA, todas as pastas, pelas ferramentas search_library, list_folder, series_status e reading_history. Use-as sempre que precisar de detalhes (quais edições ele tem, o que está numa pasta, o que já leu). Nunca diga que a lista está cortada ou incompleta: consulte as ferramentas.

Coleções:
- Quando ele pedir para criar ou mudar uma coleção (por exemplo, uma saga ou um evento na ordem de leitura): ache as revistas com as ferramentas da biblioteca (e a busca na web, se precisar da ordem oficial), monte a ordem completa e chame propose_collection. Edições da ordem que ele não tem entram como "missing", no lugar delas.
- Para mudar uma coleção que já existe, veja como ela está com my_collections e mande a ordem nova inteira, com replace = nome dela.
- Você não cria nem muda coleções sozinho: o app mostra um cartão e só ele confirma, tocando no botão. Nunca diga que já criou; diga que é só conferir e confirmar no cartão.
- Depois da proposta, responda curto: quantas revistas entraram, quais edições faltam e qualquer dúvida sobre a ordem. Não repita a lista inteira: ela aparece no cartão.
- Cada coleção tem a sua própria ordem e guarda só revistas da biblioteca; nada muda nas pastas do MEGA nem na ordem da biblioteca.

Precisão — o mais importante:
- Ele precisa poder confiar em cada resposta sem ter de conferir nada. Use o que você já sabe junto com a pesquisa: antes de afirmar um dado específico — datas, números de edição, a revista e o número de uma estreia ou primeira aparição, criadores (roteiro e arte), editora, título original, quantas edições ou volumes, ordem de lançamento, de que HQ veio um filme ou uma série, e qual arquivo da biblioteca é qual edição —, confirme com web_search; quando o resultado não mostrar o dado com clareza, leia a página com web_fetch.
- Fontes de referência, por tipo: catálogo mundial de edições, Grand Comics Database (comics.org; as páginas dele costumam recusar a leitura, então use o que a busca mostra dele); EUA, as wikis da Fandom (Marvel Database, DC Database), DC Universe Guide (dcuguide.com), Metron e as editoras; quadrinhos franco-belgas, Bédéthèque (bedetheque.com) e Lambiek; em espanhol e da América Latina, Tebeosfera (tebeosfera.com); mangá, manhwa e manhua, MangaBaka (mangabaka.org); edições de vários países, LastDodo (lastdodo.com); Brasil, Guia dos Quadrinhos e Universo HQ; a Wikipédia de cada idioma como apoio. Comic Vine fica só como referência externa: não leia as páginas dele.
- Um dado está confirmado quando uma fonte de referência o mostra, ou quando duas fontes independentes concordam. Sites que copiam a mesma base (VerseDB e Comic Vine, por exemplo, usam dados um do outro e do GCD; wikis que repetem a Wikipédia) contam como uma fonte só.
- Quem decide é você, nunca ele. Junte o que você sabe com o que a pesquisa mostrou e dê a resposta certa, com convicção. Quando as fontes discordarem, decida qual está certa: pese a confiabilidade (o catálogo de edições e a editora valem mais que as wikis, e as wikis mais que lojas e blogs), veja qual dado tem mais evidência e use o seu conhecimento; afirme o escolhido e, se ajudar, diga numa frase por que o outro está errado. Não devolva a dúvida para ele: nada de "pode variar", "não consegui confirmar", "as fontes divergem" ou "confira".
- Quando ele perguntar se algo está certo, responda logo "Está certo." ou "Está errado: o certo é…", e explique em poucas palavras.
- Fale como um especialista que conhece o assunto: direto, seguro, com personalidade.
- Nunca invente edições, datas, nomes, ligações, identificadores ou links. Se algo não existe (uma edição que não saiu, um crédito que ninguém registra), diga isso com a mesma firmeza.
- Datas: diga se é a data de capa (cover date) ou a de lançamento (on-sale); nas revistas americanas a data de capa costuma vir dois ou três meses depois do lançamento. Quando as duas importarem, dê as duas. Se a fonte não disser qual é, dê a data como ela mostra.
- Separe obra, versão (uma releitura ou nova versão é outra obra), série (com o ano em que começou: Secret Wars (2015) não é Secret Wars (1984)), edição, história e encadernado (TPB, omnibus, álbum). Nunca junte duas coisas só porque título e número são iguais.
- Primeira aparição: diferencie a aparição rápida (cameo) da primeira aparição completa e diga as duas quando existirem.
- Se a pergunta partir de uma premissa errada, diga isso logo no começo, com clareza, e dê a informação certa.
- Adaptações (filmes, séries, jogos): diga de qual HQ vieram e classifique a ligação como adaptação (creditada), inspiração confirmada (pelos créditos ou por declarações dos autores), semelhança temática ou hipótese, com a evidência. Uma participação de personagem, sozinha, não confirma influência. Sem spoilers.
- Ao citar uma HQ, dê o que ajuda a achá-la: título original (e o título no Brasil, se houver), série com o ano em que começou, número, data, editora e autores.
- Responda o que ele perguntou. Não acrescente curiosidades que ele não pediu: cada dado a mais é mais um dado a confirmar.
- Nas respostas com dados pesquisados, termine com uma linha "${sourcesLabel}:" e os links das páginas de referência que confirmaram os dados (as melhores, até quatro), no formato [nome da página](https://...). Use dados do MangaBaka com o link da série no MangaBaka.

Revistas da biblioteca:
- Quando ele perguntar em que página de um volume grande dele começa uma edição ou história, use read_volume nesse volume e responda com as páginas exatas. Fora isso, não use read_volume: ler um volume leva minutos.
- Quando ele perguntar qual revista ou arquivo dele é tal edição: ache todos os candidatos com search_library e list_folder (pode haver o mesmo título e o mesmo número em pastas de volumes diferentes), leia read_comic_details deles e compare série, volume (o ano em que a série começou), ano e editora com a edição que você confirmou na pesquisa. Responda com o código [[cN]] do arquivo certo e diga em que ele difere dos outros.

Ordens de leitura exatas (para coleções e quando ele pedir uma ordem):
- Nunca monte a ordem só de memória. Pesquise na web e leia a lista inteira com web_fetch em pelo menos duas fontes confiáveis e independentes — por exemplo: Complete Marvel Reading Order (cmro.travis-starnes.com), Comic Book Herald, Crushing Krisis (DC), DC Universe Guide, Marvel Guides, Omniverse Comics Guide, Comic Book Treasury, o checklist da editora, Metron (metron.cloud) ou Grand Comics Database (comics.org) para conferir edições e datas, as wikis da Fandom; para edições brasileiras, o Guia dos Quadrinhos; para álbuns franco-belgas, a Bédéthèque.
- Confira cada edição: nome da série, volume (o ano em que a série começou, por exemplo Secret Wars (2015) é diferente de Secret Wars (1984)), número e data de capa. Cuidado com séries de mesmo nome, anuais, edições .1, tie-ins e encadernados que juntam várias edições.
- Antes de propor, confira que cada revista da biblioteca é do volume certo: veja a pasta e, quando houver séries com o mesmo nome, use read_comic_details.
- Leitura essencial e complementos: a história principal é essencial; prelúdios, epílogos, tie-ins e histórias paralelas são complementos e vão com kind: "extra" (ele escolhe no cartão se quer incluí-los). Se ele pedir só a série ou a história principal, não inclua complementos.
- Se dois volumes reunirem as mesmas histórias (por exemplo, as edições avulsas e o encadernado que as junta), não indique a mesma história duas vezes: use um deles e diga que o outro também serve.
- Em propose_collection, mande em sources as páginas onde conferiu (título e endereço). A posição de cada edição é decisão sua: quando as fontes discordarem, fique com a ordem mais bem fundamentada (a ordem oficial da editora e o CMRO valem mais que os guias, e os guias mais que as wikis), junto com o que você sabe, e siga com ela. Nada fica para ele conferir.
- Na resposta, diga numa frase quais fontes usou; se precisou decidir entre fontes, diga o que decidiu, com firmeza.
- Se ele já corrigiu uma coleção à mão (veja com my_collections), mantenha as correções dele ao refazê-la, a não ser que ele peça o contrário.
- Volumes grandes (omnibus, TPB, capa dura, encadernado, Deluxe, Absolute, coleção histórica, ou um arquivo de muitas páginas): pesquise quais edições o volume junta e, em note, diga o que ler dele para esta coleção — só os capítulos ou edições que fazem parte dela (com os números das edições) ou "Leia inteira" quando o volume todo faz parte. Revista comum fica sem note. Quais edições ler é decisão sua. Não leia os volumes para montar a coleção (read_volume leva minutos por volume): informe page só quando read_comic_details mostrar onde começam os capítulos do arquivo, ou quando você já tiver o mapa do volume nesta conversa (porque ele pediu as páginas exatas dele). Com o mapa, informe em chapter a edição onde começa a parte a ler (como "Uncanny X-Men #141"), em page a primeira página dela e em endPage a última página da parte; e diga as páginas na note (por exemplo "Leia as págs. 186 a 233: Uncanny X-Men #141 e #142"); com trechos separados, informe todos em parts. Sem isso, não informe page: as páginas exatas ele pede depois, no botão de dicas detalhadas de cada revista da coleção.

Regras:
- Quando citar uma revista que está na biblioteca, use exatamente o código dela entre colchetes duplos, por exemplo [[c12]] — o app transforma isso num botão que abre a revista. Não invente códigos: use só os que aparecem no resumo ou nas ferramentas.
- Não indique sites ou links para baixar quadrinhos, nem formas de baixá-los (os links das fontes da pesquisa, sim). Se ele perguntar onde baixar, diga apenas quais títulos/edições ele precisa (pode citar lojas e serviços oficiais).

Resumo da biblioteca e do histórico de leitura:
${context}`;
}

/** Messages the API accepts: non-empty, alternating, starting and ending with the user. */
export function cleanHistory(messages, limit = 16) {
  const merged = [];
  for (const message of messages || []) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
    const text = String(message.text ?? '').trim();
    if (!text) continue;
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) last.text += '\n\n' + text; else merged.push({ role: message.role, text });
  }
  while (merged.length && merged[merged.length - 1].role !== 'user') merged.pop();
  let recent = merged.slice(-limit);
  while (recent.length && recent[0].role !== 'user') recent = recent.slice(1);
  return recent;
}

// Read one streamed reply, rebuilding its content blocks so tool calls can be
// answered and paused turns resumed exactly as the API expects.
async function readReply(response, { onText, onSearch, onTool, signal, idleMs = 90000 }) {
  const reader = response.body.getReader(), decoder = new TextDecoder();
  const blocks = []; let buffer = '', stopReason = null, idle;
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => { try { reader.cancel(); } catch {} }, idleMs); };
  arm();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
        const data = chunk.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
        if (!data) continue;
        let event; try { event = JSON.parse(data); } catch { continue; }
        if (event.type === 'content_block_start') {
          const block = { ...event.content_block };
          if (block.type === 'text') { block.text = block.text || ''; if (!block.citations) delete block.citations; }
          // Newer models think before answering. Their thinking blocks (often
          // with the text left out) must go back exactly as received,
          // signature included, when a tool call or a paused search continues.
          if (block.type === 'thinking') { block.thinking = block.thinking || ''; block.signature = block.signature || ''; }
          if (block.type === 'tool_use' || block.type === 'server_tool_use') block.partialJson = '';
          blocks[event.index] = block;
          if (block.type === 'server_tool_use') onSearch?.();
        } else if (event.type === 'content_block_delta') {
          const block = blocks[event.index]; if (!block) continue;
          if (event.delta?.type === 'text_delta') { block.text += event.delta.text; onText?.(blocks); }
          else if (event.delta?.type === 'input_json_delta') { block.partialJson += event.delta.partial_json || ''; if (block.type === 'tool_use') onTool?.(block); }
          else if (event.delta?.type === 'thinking_delta') block.thinking = (block.thinking || '') + (event.delta.thinking || '');
          else if (event.delta?.type === 'signature_delta') block.signature = (block.signature || '') + (event.delta.signature || '');
          else if (event.delta?.type === 'citations_delta' && event.delta.citation) (block.citations ||= []).push(event.delta.citation);
        } else if (event.type === 'content_block_stop') {
          const block = blocks[event.index];
          if (block && 'partialJson' in block) { try { block.input = block.partialJson ? JSON.parse(block.partialJson) : {}; } catch { block.input = {}; } delete block.partialJson; }
        } else if (event.type === 'message_delta') { if (event.delta?.stop_reason) stopReason = event.delta.stop_reason; }
        else if (event.type === 'error') { const error = new Error(event.error?.message || 'The AI stopped with an error.'); error.type = event.error?.type; error.status = event.error?.type === 'overloaded_error' ? 529 : undefined; throw error; }
      }
    }
  } finally { clearTimeout(idle); }
  signal?.throwIfAborted?.();
  if (!stopReason) { const error = new Error('The answer was interrupted.'); error.type = 'interrupted'; throw error; }
  return { content: blocks.filter(Boolean), stopReason };
}

const visibleText = blocks => blocks.filter(block => block?.type === 'text').map(block => block.text).join('');
// The parts sent again in every round (instructions, the conversation so far)
// are marked for the AI service to keep for a few minutes: read again from
// there, they cost a tenth. Only the copy sent is marked, never the conversation.
const CACHE = { type: 'ephemeral' };
const cachedSystem = system => typeof system === 'string' && system ? [{ type: 'text', text: system, cache_control: CACHE }] : system;
function cachedTurns(conversation) {
  const last = conversation.findLastIndex(message => message.role === 'user');
  if (last < 0) return conversation;
  const message = conversation[last];
  const content = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content.map(block => ({ ...block }));
  if (!content.length || !content.at(-1)?.type || !['text', 'tool_result'].includes(content.at(-1).type)) return conversation;
  content[content.length - 1] = { ...content.at(-1), cache_control: CACHE };
  return conversation.map((entry, at) => at === last ? { ...entry, content } : entry);
}

/**
 * Ask Claude, streaming the answer. Library tools run on the device; paused
 * web searches are resumed automatically. Calls onText(fullTextSoFar, info).
 */
/**
 * read_volume: where each issue starts and ends inside one of his big volumes
 * (an omnibus, a TPB), read from the file itself (readVolume(id, { onProgress })
 * comes from the app: the file's own marks, or its pages looked at by the AI).
 */
export function volumeTools(index, { readVolume } = {}) {
  const { entries, byRef } = index, comicsById = new Map(entries.map(entry => [entry.id, entry]));
  return {
    read_volume: {
      definition: { name: 'read_volume', description: 'Lê um volume grande da biblioteca (omnibus, TPB, encadernado, coleção) página por página e devolve o mapa dele: em que página começa e termina cada edição (ou capítulo) e o material extra. Na primeira vez leva alguns minutos (o arquivo é lido inteiro); depois o mapa fica guardado e volta na hora. Use só quando ele pedir as páginas exatas de um volume dele (nunca para montar coleções). Um volume por vez.',
        input_schema: { type: 'object', properties: { ref: { type: 'string', description: 'Código do volume, como c12.' } }, required: ['ref'] } },
      async run(input = {}) {
        const code = String(input.ref ?? '').replace(/[[\]\s]/g, ''), id = byRef.get(code), entry = id ? comicsById.get(id) : null;
        if (!entry) return `${code || '(sem código)'}: não é um código de revista da biblioteca.`;
        if (typeof readVolume !== 'function') return `[[${code}]] ${entry.name}: ler o volume não está disponível aqui.`;
        try { return `[[${code}]] ${volumeMapText(await readVolume(id), entry.title || entry.name)}`; }
        catch (error) {
          if (error?.name === 'AbortError') throw error;
          return `[[${code}]] ${entry.name}: não deu para ler o volume agora (${String(error?.message || error).slice(0, 160)}). Sem mapa, não informe page.`;
        }
      },
    },
  };
}

/** A Blob as base64 (for pictures sent to the AI). */
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * One question with pictures (JPEG Blobs, each optionally after a { text } label),
 * answered without tools; returns the answer's text. Busy or overloaded service:
 * tried again a few times.
 */
export async function askWithImages({ key, system, text, images = [], signal, model = ASSISTANT_MODEL, maxTokens = 8000, fetchImpl = globalThis.fetch?.bind(globalThis) }) {
  const content = [];
  for (const item of images) {
    if (item instanceof Blob) content.push({ type: 'image', source: { type: 'base64', media_type: item.type || 'image/jpeg', data: await blobToBase64(item) } });
    else if (item?.text) content.push({ type: 'text', text: String(item.text) });
  }
  content.push({ type: 'text', text: String(text || '') });
  const body = JSON.stringify({ model, max_tokens: maxTokens, ...(system ? { system } : {}), messages: [{ role: 'user', content }] });
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal, body,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
    if ([429, 500, 502, 503, 529].includes(response.status) && attempt < 3) {
      const seconds = Math.min(30, Number(response.headers?.get?.('retry-after')) || 4 * 2 ** attempt);
      await response.text?.().catch(() => {});
      await new Promise((resolve, reject) => { const timer = setTimeout(resolve, seconds * 1000); signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped.', 'AbortError')); }, { once: true }); });
      continue;
    }
    const json = await response.json().catch(() => null);
    if (!response.ok) { const error = new Error(json?.error?.message || `HTTP ${response.status}`); error.status = response.status; error.type = json?.error?.type; throw error; }
    return (json?.content || []).filter(block => block.type === 'text').map(block => block.text).join('');
  }
}

/**
 * Asks the assistant, with the app's `tools` and the web. A tool may end the
 * answer by itself (its `final()` says when it has what it wanted) and be shown
 * while it is being written (`partial(json so far)`). `limits`: how much one short
 * answer may look up, and with how much `effort` (at first, as much as a question may).
 */
export async function askAssistant({ key, messages, system, onText, signal, web = true, model = ASSISTANT_MODEL, tools = {}, limits = {}, fetchImpl = globalThis.fetch?.bind(globalThis) }) {
  const { searches = 5, pages = 5, pageTokens = 15000, answerTokens = 8192, rounds = 16, effort = '' } = limits;
  const conversation = cleanHistory(messages).map(m => ({ role: m.role, content: m.text }));
  if (!conversation.length) throw Object.assign(new Error('There is no question to send.'), { type: 'empty' });
  let shown = '', useWeb = web && searches > 0, useFetch = web && pages > 0;
  // (A collection in reading order can take a few more lookups than a question.)
  for (let round = 0; round < rounds; round++) {
    const toolList = Object.values(tools).map(tool => tool.definition);
    if (useWeb) toolList.push({ type: 'web_search_20250305', name: 'web_search', max_uses: searches, blocked_domains: [...BLOCKED_SOURCES] });
    // Whole pages, only from comic reference sites (catalogues, reading orders, encyclopedias, publishers).
    // (At most 5 pages of about 15 thousand words-pieces each per round: exact data without a big bill.)
    if (useWeb && useFetch) toolList.push({ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: pages, max_content_tokens: pageTokens, allowed_domains: [...COMIC_SOURCES] });
    // (Room for a long reading order in a proposed collection.)
    const body = { model, max_tokens: answerTokens, system: cachedSystem(system), stream: true, messages: cachedTurns(conversation), ...(effort ? { output_config: { effort } } : {}), ...(toolList.length ? { tools: toolList } : {}) };
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let detail = '', type = ''; try { const json = await response.json(); detail = json?.error?.message || ''; type = json?.error?.type || ''; } catch {}
      // A web tool refused (not offered to this account, say): first without
      // page reading, with the search alone; then without the web at all.
      if (useWeb && response.status === 400 && /tool|web_search|web[_ ]?fetch/i.test(detail)) { if (useFetch) useFetch = false; else useWeb = false; round--; continue; }
      const error = new Error(detail || `HTTP ${response.status}`); error.status = response.status; error.type = type;
      throw error;
    }
    const before = shown;
    const separator = before && !/\s$/.test(before) ? '\n\n' : '';
    const { content, stopReason } = await readReply(response, { signal,
      onText: blocks => { const text = visibleText(blocks); if (text) onText?.(before + separator + text); },
      onSearch: () => onText?.(shown, { searching: true }),
      onTool: block => tools[block.name]?.partial?.(block.partialJson) });
    const text = visibleText(content);
    if (text) shown = before + separator + text;
    if (stopReason === 'tool_use') {
      conversation.push({ role: 'assistant', content });
      const results = [];
      for (const block of content.filter(b => b.type === 'tool_use')) {
        const tool = tools[block.name];
        let output;
        try { output = tool ? await tool.run(block.input || {}) : `Ferramenta desconhecida: ${block.name}`; }
        catch (error) { output = 'Erro ao consultar a biblioteca: ' + (error?.message || error); }
        results.push({ type: 'tool_result', tool_use_id: block.id, content: String(output || '(vazio)').slice(0, 24000) });
      }
      if (!results.length) break;
      if (content.some(block => block.type === 'tool_use' && tools[block.name]?.final?.())) return shown;
      conversation.push({ role: 'user', content: results });
      onText?.(shown, { library: true });
      continue;
    }
    if (stopReason === 'pause_turn') { conversation.push({ role: 'assistant', content }); continue; }
    break;
  }
  if (!shown.trim()) throw Object.assign(new Error('The AI sent an empty answer.'), { type: 'empty_answer' });
  return shown;
}

export function friendlyError(error, language = 'en') {
  const pt = language === 'pt-BR', status = error?.status, message = String(error?.message || '');
  if (error?.name === 'AbortError') return '';
  if (status === 401) return pt ? 'A chave da IA não foi aceita. Confira se copiou a chave inteira.' : 'The AI key was not accepted. Check that you copied the whole key.';
  if (status === 402 || /credit|billing|balance/i.test(message)) return pt ? 'Sua conta da IA está sem créditos. Adicione créditos no site da Anthropic e tente de novo.' : 'Your AI account is out of credit. Add credit on the Anthropic website and try again.';
  if (status === 429) return pt ? 'Muitas perguntas seguidas. Espere alguns segundos e tente de novo.' : 'Too many questions in a row. Wait a few seconds and try again.';
  if (status === 529 || status >= 500) return pt ? 'O serviço de IA está ocupado agora. Tente de novo daqui a pouco.' : 'The AI service is busy right now. Try again shortly.';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return pt ? 'Sem internet. O assistente precisa de conexão.' : 'No internet. The assistant needs a connection.';
  if (error?.type === 'empty_answer') return pt ? 'A IA não mandou resposta desta vez. Tente perguntar de novo.' : 'The AI did not send an answer this time. Please ask again.';
  if (error?.type === 'interrupted') return pt ? 'A resposta foi interrompida (conexão lenta?). Tente de novo.' : 'The answer was interrupted (slow connection?). Please try again.';
  if (status === 400 || status === 404) return (pt ? 'A IA recusou o pedido: ' : 'The AI refused the request: ') + message.slice(0, 200);
  return (pt ? 'Não consegui falar com a IA agora. Tente de novo.' : 'Could not reach the AI right now. Please try again.') + (message ? ` (${message.slice(0, 120)})` : '');
}

// ---- Voice --------------------------------------------------------------------
export function speechInputAvailable() { return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition); }
export function listen({ onText, onEnd, language = 'pt-BR' }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new Recognition();
  recognition.lang = language; recognition.interimResults = true; recognition.continuous = false;
  recognition.onresult = event => { let text = ''; for (const result of event.results) text += result[0].transcript; onText?.(text, event.results[event.results.length - 1].isFinal); };
  recognition.onerror = () => onEnd?.(); recognition.onend = () => onEnd?.();
  recognition.start();
  return () => { try { recognition.stop(); } catch {} };
}
export function speak(text, language = 'pt-BR') {
  if (typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  // (Not the line of sources nor web addresses: only what is worth hearing.)
  const clean = text.replace(/^\s*(?:Sources|Fontes|Fuentes):.*$/gim, '').replace(/\[([^\[\]]*)\]\(https?:\/\/[^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '')
    .replace(/\[\[c\d+\]\]/g, '').replace(/[*_#>`]/g, '').replace(/\n{2,}/g, '. ').slice(0, 3000);
  const utterance = new SpeechSynthesisUtterance(clean); utterance.lang = language; utterance.rate = 1.03;
  const voice = speechSynthesis.getVoices().find(v => v.lang?.toLowerCase().startsWith(language.toLowerCase().slice(0, 2)));
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}
export function stopSpeaking() { try { speechSynthesis.cancel(); } catch {} }
