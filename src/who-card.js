// The card of "Who is this?" on the reader's screen: the names of the balloon
// at the top (to go from one to another), who or what the name is, its origin,
// the story so far and its relations; "More" with the other stories; "Ask more".
// It only shows what it is given and says what was tapped: the reader does the rest.
import { relationsFor, storyTitle } from './who-is.js';

export const WHO_WORDS = Object.freeze({
  en: {
    title: 'Who is this?', into: 'Card language', on: 'On', off: 'Off',
    note: 'Press and hold a balloon: the names in it show too (under the translation, if it is on). Tap a name for a short card: who it is, the origin and what happened in earlier stories. Nothing about the story you are reading, so no spoilers. Reads Wikipedia and uses the assistant’s AI with your key: a few cents per name, once (kept on this device). Off, nothing changes.',
    looking: 'Looking for names…', none: 'No names in this balloon.', namesFailed: 'Could not look for names right now.', speaking: 'speaking',
    loading: name => `Looking up ${name}…`, checking: 'Checking the sources…', earlier: 'Looking at the earlier stories…',
    origin: 'Origin', sofar: 'The story so far', relation: 'Relation',
    more: 'More', moreLoading: 'Looking for the other stories…', before: 'Before this one', also: 'Also appears in', first: 'First appearance', after: 'After this one', later: 'Show later stories (may spoil)', noLater: 'No later stories to show.',
    open: 'Open', notInLibrary: 'Not found in your library', ask: 'Ask more', source: 'Source:', sources: 'Sources:', close: 'Close', retry: 'Try again',
    failed: why => `Could not find this out right now.${why ? ' ' + why : ''}`, noKey: 'This uses the assistant’s AI key. Add your key in Assistant first.',
    chatQuestion: (name, where, page) => `Who is ${name}? I am reading ${where}${page ? ` (page ${page})` : ''}.`,
  },
  'pt-BR': {
    title: 'Quem é?', into: 'Idioma da ficha', on: 'Ligado', off: 'Desligado',
    note: 'Segure o dedo em um balão: os nomes que estão nele também aparecem (embaixo da tradução, se ela estiver ligada). Toque num nome para ver uma ficha curta: quem é, a origem e o que aconteceu nas histórias anteriores. Nada da história que você está lendo, então sem spoiler. Lê a Wikipédia e usa a IA do assistente, com a sua chave: alguns centavos por nome, uma vez só (fica guardado neste aparelho). Desligado, nada muda.',
    looking: 'Procurando nomes…', none: 'Nenhum nome neste balão.', namesFailed: 'Não deu para procurar os nomes agora.', speaking: 'falando',
    loading: name => `Pesquisando ${name}…`, checking: 'Conferindo nas fontes…', earlier: 'Olhando as histórias anteriores…',
    origin: 'Origem', sofar: 'Até aqui', relation: 'Relação',
    more: 'Mais', moreLoading: 'Procurando as outras histórias…', before: 'Antes desta', also: 'Também aparece em', first: 'Primeira aparição', after: 'Depois desta', later: 'Mostrar histórias posteriores (pode ter spoiler)', noLater: 'Nenhuma história posterior para mostrar.',
    open: 'Abrir', notInLibrary: 'Não achei na sua biblioteca', ask: 'Perguntar mais', source: 'Fonte:', sources: 'Fontes:', close: 'Fechar', retry: 'Tentar de novo',
    failed: why => `Não deu para descobrir agora.${why ? ' ' + why : ''}`, noKey: 'Isto usa a chave da IA do assistente. Adicione sua chave no Assistente primeiro.',
    chatQuestion: (name, where, page) => `Quem é ${name}? Estou lendo ${where}${page ? ` (página ${page})` : ''}.`,
  },
  es: {
    title: '¿Quién es?', into: 'Idioma de la ficha', on: 'Activado', off: 'Desactivado',
    note: 'Mantén el dedo sobre un globo: también se ven los nombres que hay en él (debajo de la traducción, si está activada). Toca un nombre para ver una ficha corta: quién es, su origen y lo que pasó en historias anteriores. Nada de la historia que estás leyendo, así que sin spoilers. Lee la Wikipedia y usa la IA del asistente, con tu clave: unos céntimos por nombre, una sola vez (se guarda en este dispositivo). Desactivado, nada cambia.',
    looking: 'Buscando nombres…', none: 'No hay nombres en este globo.', namesFailed: 'No se pudieron buscar los nombres ahora.', speaking: 'hablando',
    loading: name => `Buscando a ${name}…`, checking: 'Comprobando en las fuentes…', earlier: 'Mirando las historias anteriores…',
    origin: 'Origen', sofar: 'Hasta aquí', relation: 'Relación',
    more: 'Más', moreLoading: 'Buscando las otras historias…', before: 'Antes de esta', also: 'También aparece en', first: 'Primera aparición', after: 'Después de esta', later: 'Mostrar historias posteriores (puede haber spoilers)', noLater: 'No hay historias posteriores que mostrar.',
    open: 'Abrir', notInLibrary: 'No la encontré en tu biblioteca', ask: 'Preguntar más', source: 'Fuente:', sources: 'Fuentes:', close: 'Cerrar', retry: 'Reintentar',
    failed: why => `No se pudo averiguar ahora.${why ? ' ' + why : ''}`, noKey: 'Esto usa la clave de IA del asistente. Añade tu clave en el Asistente primero.',
    chatQuestion: (name, where, page) => `¿Quién es ${name}? Estoy leyendo ${where}${page ? ` (página ${page})` : ''}.`,
  },
});

/**
 * The card. `words()` gives the texts in the app's language. The callbacks:
 * onPick(index) another name, onMore(), onOpen(comicId), onAsk(), onRetry(part), onClose().
 */
export function createWhoCard({ parent, words, onPick, onMore, onOpen, onAsk, onRetry, onClose }) {
  const make = (tag, className = '', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const press = (className, text, action) => { const node = make('button', className, text); node.type = 'button'; node.addEventListener('click', event => { event.stopPropagation(); action(); }); return node; };
  const root = make('section', 'reader-who'); root.id = 'reader-who'; root.hidden = true; root.tabIndex = -1; root.setAttribute('role', 'dialog');
  const tabs = make('div', 'reader-who-tabs'), head = make('div', 'reader-who-head'), title = make('h3', 'reader-who-name'), body = make('div', 'reader-who-body');
  const shut = press('reader-who-close', '×', () => onClose?.());
  head.append(title, shut); root.append(tabs, head, body); parent.append(root);
  // Keys scroll the card (or close it); they do not turn the page behind it.
  root.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose?.(); } });
  let rest = null;

  const section = (label, text) => { const box = make('div', 'reader-who-part'); box.append(make('h4', '', label)); if (text) box.append(make('p', '', text)); return box; };
  const waiting = text => { const line = make('p', 'reader-who-wait', text); line.setAttribute('role', 'status'); return line; };
  // (The dot alone, after the words written so far.)
  const writingOn = () => { const line = make('p', 'reader-who-writing'); line.setAttribute('aria-hidden', 'true'); return line; };
  const failure = (message, part) => { const box = make('div', 'reader-who-failed'); box.append(make('p', '', message), press('reader-who-button', words().retry, () => onRetry?.(part))); return box; };
  const linkTo = (label, url) => { const link = make('a', '', label); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; return link; };
  function foot() { const box = make('div', 'reader-who-foot'), ask = press('reader-who-button', words().ask, () => onAsk?.()); ask.id = 'reader-who-ask'; box.append(ask); return box; }
  // (The site alone: a page's title may say too much.)
  const siteOf = url => { const host = new URL(url).hostname.replace(/^www\./, ''); return /(^|\.)wikipedia\.org$/.test(host) ? 'Wikipedia' : host; };
  function storyRow(story, under) {
    const row = make('div', 'reader-who-story'), text = make('div');
    text.append(make('p', 'reader-who-story-title', storyTitle(story)));
    if (under) text.append(make('p', 'reader-who-story-note', under));
    row.append(text);
    if (story.comicId) { const open = press('reader-who-button reader-who-open', words().open, () => onOpen?.(story.comicId)); open.dataset.whoOpen = story.comicId; open.setAttribute('aria-label', `${words().open}: ${story.title}`); row.append(open); }
    else if (story.absent) row.append(make('span', 'reader-who-absent', words().notInLibrary));
    return row;
  }
  return {
    root,
    get isOpen() { return !root.hidden; },
    /** Opens it on one of the balloon's names, while its card is looked up. */
    open(names, active) {
      const w = words(), name = names[active];
      tabs.replaceChildren(); tabs.hidden = names.length < 2;
      if (names.length > 1) names.forEach((item, index) => { const tab = press('reader-who-chip', item.speaking ? `${item.name} · ${w.speaking}` : item.name, () => onPick?.(index)); tab.setAttribute('aria-pressed', String(index === active)); tabs.append(tab); });
      title.textContent = name.name; shut.setAttribute('aria-label', w.close); root.setAttribute('aria-label', `${w.title} ${name.name}`);
      body.replaceChildren(waiting(w.loading(name.name))); rest = null; root.classList.remove('is-writing');
      const wasOpen = !root.hidden; root.hidden = false; root.scrollTop = 0;
      if (!wasOpen) root.focus({ preventScroll: true });
    },
    /** Looking it up on the web, in the part still being waited for. */
    checking(part = 'card') { const line = (part === 'more' ? rest : body)?.querySelector('.reader-who-wait'); if (line) line.textContent = words().checking; },
    /** The card; `writing`: only what the AI has written of it so far. */
    show(card, { speaker = '', writing = false } = {}) {
      const w = words(); title.textContent = card.name; root.setAttribute('aria-label', `${w.title} ${card.name}`); body.replaceChildren();
      // (At its full height from the first word: what is already being read stays where it is.)
      root.classList.toggle('is-writing', writing);
      if (card.role) body.append(make('p', 'reader-who-role', card.role));
      body.append(make('p', 'reader-who-text', card.who));
      if (card.origin) body.append(section(w.origin, card.origin));
      if (card.sofar) body.append(section(w.sofar, card.sofar));
      const relations = relationsFor(card, speaker);
      if (relations.length) { const box = section(w.relation); for (const item of relations) { const line = make('p'); line.append(make('b', '', `${item.with}: `), document.createTextNode(item.text)); box.append(line); } body.append(box); }
      // (Its second part comes a moment after the first.)
      if (writing && card.pending) { const box = section(w.sofar); box.append(waiting(w.earlier)); body.append(box); return; }
      if (writing) { body.append(writingOn()); return; }
      // (Only "Wikipedia": the article's name may be the very thing the comic hides.)
      if (/^https:\/\/[a-z]+\.wikipedia\.org\//.test(card.source || '')) { const line = make('p', 'reader-who-sources', `${w.source} `); line.append(linkTo('Wikipedia', card.source)); body.append(line); }
      const more = press('reader-who-more', w.more, () => onMore?.()); more.id = 'reader-who-more'; more.setAttribute('aria-expanded', 'false');
      rest = make('div', 'reader-who-rest');
      body.append(more, rest, foot());
    },
    moreLoading() { const w = words(), button = body.querySelector('#reader-who-more'); if (!rest) return; if (button) { button.setAttribute('aria-expanded', 'true'); button.disabled = true; } rest.replaceChildren(waiting(w.moreLoading)); },
    showMore(more, { writing = false } = {}) {
      const w = words(); if (!rest) return;
      const button = body.querySelector('#reader-who-more'); if (button) { button.setAttribute('aria-expanded', 'true'); button.disabled = true; }
      rest.replaceChildren();
      if (more.before) { const box = section(w.before); box.append(storyRow(more.before, more.before.note)); rest.append(box); }
      const earlier = more.stories.filter(story => story.when !== 'after'), later = more.stories.filter(story => story.when === 'after');
      if (earlier.length) { const box = section(w.also); for (const story of earlier) box.append(storyRow(story, story.note)); rest.append(box); }
      if (more.first) { const box = section(w.first); box.append(storyRow(more.first, [more.first.date, more.first.note].filter(Boolean).join(' · '))); rest.append(box); }
      // What comes after this comic: even a title can give something away, so only when asked for. (The
      // button is always there: that there is something to show would already say that they are back.)
      if (!writing) {
        const button = press('reader-who-more reader-who-later', w.later, () => {
          const box = section(w.after); if (later.length) for (const story of later) box.append(storyRow(story)); else box.append(make('p', 'reader-who-story-note', w.noLater));
          // (The focus stays in the card: Back and Escape go on closing it.)
          box.tabIndex = -1; button.replaceWith(box); box.focus({ preventScroll: true });
        });
        rest.append(button);
      }
      if (more.sources.length) {
        const line = make('p', 'reader-who-sources', `${w.sources} `);
        more.sources.forEach((source, index) => { if (index) line.append(' · '); line.append(linkTo(siteOf(source.url), source.url)); });
        rest.append(line);
      }
      if (writing) rest.append(writingOn());
    },
    fail(message, part = 'card') {
      if (part === 'more') { const button = body.querySelector('#reader-who-more'); if (button) button.disabled = false; rest?.replaceChildren(failure(message, 'more')); }
      else { root.classList.remove('is-writing'); body.replaceChildren(failure(message, 'card')); }
    },
    close() { if (root.hidden) return false; const inside = root.contains(document.activeElement); root.hidden = true; body.replaceChildren(); tabs.replaceChildren(); rest = null; return inside; },
  };
}
