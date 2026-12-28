import { openComic, pageImageSize, DISPLAY_PIXELS } from './reader.js';
import { wholePageFit, pageFit, slideFitMode, slideThreshold, guidedPanelFit, guidedPanelMargin, readingParts, pageReadingSteps, resolvePanelIndex, canSwipePages, decideTapNavigation, turnInputs } from './reader-interactions.js';
import { analyzePagePanels } from './panel-analyzer.js';
import { analyzePageBalloons, balloonAnalysisSize } from './balloon-analyzer.js';
import { lumaPicture, wallBetween } from './balloon-walls.js';
import { createBalloonZoom, prepareCutout } from './balloon-zoom.js';
import { balloonSequence, createBalloonStepper, readingTime, stepPause } from './balloon-steps.js';
import { QUICK_ACTIONS, QUICK_MAX, quickActions, toggleQuickAction, twoFingerTap } from './quick-menu.js';
import { readableSteps, letterTarget, stepFrame, stepPosition } from './readable-steps.js';
import { createReaderNavigationTimer } from './reader-navigation.js';
import { createPageTransition } from './reader-transitions.js';
import { stepReadingPosition, spreadPartners } from './reader-position.js';
import { PageThumbnails, pageThumbnailComicKey, createThumbnailWorker, shrinkPage, fitInside, cropPage } from './page-thumbnails.js';
import { toCropped, toWhole } from './page-crop.js';
import { createKeepAwake } from './keep-awake.js';
import { tipStretches, tipPosition, stretchLeft, shortChapter } from './tip-pages.js';
import { createSpeaker, linesForStep, panelsKeyOf, requestPageScript, pageImageForScript, scriptKey, ScriptDisk, sceneForStep, requestTranslations, linesAtPoint, worthRetrying, TRANSLATE_NAMES } from './read-aloud.js';
import { createNaturalVoice, createCast, voicePlan, naturalVoiceSupported, TTS_BYTES, CAST } from './natural-voice.js';
import { createSoundscape } from './soundscape.js';
import { createBackgroundListening, backgroundListeningSupported } from './background-audio.js';
import { noteAloud, listeningBeat } from './aloud-log.js';
import { createLockScreen } from './lock-screen.js';
import { assistantStore, friendlyError } from './assistant.js';
import { readAbout } from './encyclopedia.js';
import { WHO_VERSION, articleWords, cardAsChat, comicLine, namesAt, peopleOn, placeStories, requestCard, requestMore, requestNames, whoKey } from './who-is.js';
import { WHO_WORDS, createWhoCard } from './who-card.js';
import { rubberBand, inverseRubberBand, releaseVelocity, lockAxis, decidePageTurn, turnDuration, stepScroll, neighbourGeometry, entryEdge, stripDrag, sideDragAction, sideStep } from './reader-gestures.js';

const MiB = 1024 * 1024;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const abortError = () => new DOMException('Reading cancelled.', 'AbortError');

const STRINGS = {
  en: {
    library: 'Library', now: 'NOW READING', close: 'Close reader', markRead: 'Mark as read', marked: 'Read',
    previous: 'Previous page or panel', next: 'Next page or panel', previousShort: 'Previous', nextShort: 'Next', swipeResistance: 'Swipe resistance', swipeLevels: ['Very light', 'Light', 'Balanced', 'Firm', 'Very firm'], navigation: 'Reading navigation', navigationButtons: 'Navigation buttons', navigationOff: 'Off', navigationDelay: n => `Hide after ${n} seconds`, page: 'Page', pageOf: (p, n) => `Page ${p} of ${n}`,
    loading: 'Opening comic…', loadingPage: p => `Loading page ${p}…`, loadingPdf: 'Loading PDF into temporary memory (maximum 128 MB)…', downloading: p => `Downloading comic… ${p}%`, extracting: 'Unpacking pages…', indexing: 'Large comic: finding its pages (only the first time)…',
    readHint: 'Your place is saved on this device.', panelStatus: (p, n) => `Panel ${p} of ${n}`, retry: 'Try again',
    failed: 'This comic could not be opened.', pageFailed: 'This page could not be displayed. Your previous position is unchanged.',
    reachedEnd: 'You have reached the last page. Mark this comic as read when you are finished.', finished: 'Marked as read. Your place is saved.',
    fit: 'Fit page', zoomIn: 'Zoom in', zoomOut: 'Zoom out', guided: 'Panel view', edit: 'Edit page panels',
    choose: 'Choose a panel layout', suggestions: 'These are layout suggestions, not detected comic panels. You can redraw them for this page.',
    stacked: '2 stacked panels', grid: '4-panel grid', draw: 'Draw panels', cancel: 'Cancel',
    drawHint: 'Draw around each panel in reading order. Drag from one corner to the opposite corner.',
    savedPanels: n => `${n} panel${n === 1 ? '' : 's'} · Draw in reading order`, undo: 'Undo', clear: 'Clear', done: 'Done',
    panelSmall: 'Draw a larger rectangle around the panel.', panelLimit: 'A page can contain up to 100 panels.',
    noPage: 'Load a page before creating panels.', layoutSaved: 'Panel layout saved for this page.',
    storage: 'Your place could not be saved. Export a library backup before closing this page.',
  },
  'pt-BR': {
    library: 'Biblioteca', now: 'LENDO AGORA', close: 'Fechar leitor', markRead: 'Marcar como lido', marked: 'Lido',
    previous: 'Página ou quadro anterior', next: 'Próxima página ou quadro', previousShort: 'Anterior', nextShort: 'Próxima', swipeResistance: 'Resistência do deslize', swipeLevels: ['Muito leve', 'Leve', 'Equilibrada', 'Firme', 'Muito firme'], navigation: 'Navegação da leitura', navigationButtons: 'Botões de navegação', navigationOff: 'Desativados', navigationDelay: n => `Ocultar após ${n} segundos`, page: 'Página', pageOf: (p, n) => `Página ${p} de ${n}`,
    loading: 'Abrindo quadrinho…', loadingPage: p => `Carregando página ${p}…`, loadingPdf: 'Carregando PDF na memória temporária (máximo de 128 MB)…', downloading: p => `Baixando quadrinho… ${p}%`, extracting: 'Preparando as páginas…', indexing: 'Quadrinho grande: localizando as páginas (só na primeira vez)…',
    readHint: 'Sua posição fica salva neste aparelho.', panelStatus: (p, n) => `Quadro ${p} de ${n}`, retry: 'Tentar novamente',
    failed: 'Não foi possível abrir este quadrinho.', pageFailed: 'Não foi possível exibir esta página. Sua posição anterior foi mantida.',
    reachedEnd: 'Você chegou à última página. Marque como lido quando terminar.', finished: 'Marcado como lido. Sua posição está salva.',
    fit: 'Ajustar página', zoomIn: 'Ampliar', zoomOut: 'Reduzir', guided: 'Por quadro', edit: 'Editar quadros da página',
    choose: 'Escolha a disposição dos quadros', suggestions: 'Estas são sugestões de disposição, não quadros detectados. Você pode redesenhá-los nesta página.',
    stacked: '2 quadros empilhados', grid: 'Grade de 4 quadros', draw: 'Desenhar quadros', cancel: 'Cancelar',
    drawHint: 'Desenhe cada quadro na ordem de leitura. Arraste de um canto ao canto oposto.',
    savedPanels: n => `${n} quadro${n === 1 ? '' : 's'} · Desenhe na ordem de leitura`, undo: 'Desfazer', clear: 'Limpar', done: 'Concluir',
    panelSmall: 'Desenhe um retângulo maior ao redor do quadro.', panelLimit: 'Uma página pode ter até 100 quadros.',
    noPage: 'Carregue uma página antes de criar quadros.', layoutSaved: 'Disposição dos quadros salva para esta página.',
    storage: 'Não foi possível salvar sua posição. Exporte um backup da biblioteca antes de fechar esta página.',
  },
  es: {
    library: 'Biblioteca', now: 'LEYENDO AHORA', close: 'Cerrar lector', markRead: 'Marcar como leído', marked: 'Leído',
    previous: 'Página o viñeta anterior', next: 'Página o viñeta siguiente', previousShort: 'Anterior', nextShort: 'Siguiente', swipeResistance: 'Resistencia del deslizamiento', swipeLevels: ['Muy ligera', 'Ligera', 'Equilibrada', 'Firme', 'Muy firme'], navigation: 'Navegación de lectura', navigationButtons: 'Botones de navegación', navigationOff: 'Desactivados', navigationDelay: n => `Ocultar tras ${n} segundos`, page: 'Página', pageOf: (p, n) => `Página ${p} de ${n}`,
    loading: 'Abriendo cómic…', loadingPage: p => `Cargando página ${p}…`, loadingPdf: 'Cargando PDF en la memoria temporal (máximo 128 MB)…', downloading: p => `Descargando cómic… ${p}%`, extracting: 'Preparando las páginas…', indexing: 'Cómic grande: buscando sus páginas (solo la primera vez)…',
    readHint: 'Tu posición se guarda en este dispositivo.', panelStatus: (p, n) => `Viñeta ${p} de ${n}`, retry: 'Reintentar',
    failed: 'No se pudo abrir este cómic.', pageFailed: 'No se pudo mostrar esta página. Se conserva tu posición anterior.',
    reachedEnd: 'Has llegado a la última página. Marca el cómic como leído cuando termines.', finished: 'Marcado como leído. Tu posición está guardada.',
    fit: 'Ajustar página', zoomIn: 'Ampliar', zoomOut: 'Reducir', guided: 'Por viñeta', edit: 'Editar viñetas de la página',
    choose: 'Elige la disposición de las viñetas', suggestions: 'Son sugerencias de disposición, no viñetas detectadas. Puedes volver a dibujarlas para esta página.',
    stacked: '2 viñetas apiladas', grid: 'Cuadrícula de 4', draw: 'Dibujar viñetas', cancel: 'Cancelar',
    drawHint: 'Dibuja cada viñeta en el orden de lectura. Arrastra de una esquina a la opuesta.',
    savedPanels: n => `${n} viñeta${n === 1 ? '' : 's'} · Dibuja en orden de lectura`, undo: 'Deshacer', clear: 'Borrar', done: 'Listo',
    panelSmall: 'Dibuja un rectángulo más grande alrededor de la viñeta.', panelLimit: 'Una página puede contener hasta 100 viñetas.',
    noPage: 'Carga una página antes de crear viñetas.', layoutSaved: 'Disposición guardada para esta página.',
    storage: 'No se pudo guardar tu posición. Exporta una copia de la biblioteca antes de cerrar esta página.',
  },
};

const FEATURE_STRINGS = {
  en: { navigate: 'Page navigator', preview: 'Tap a page to open it, or move the slider and let go.', go: 'Go', bookmarks: 'Bookmarks', addBookmark: 'Bookmark this position', noBookmarks: 'No bookmarks in this comic yet.', label: 'Label', note: 'Note', save: 'Save bookmark', edit: 'Edit', remove: 'Delete', cancel: 'Cancel', close: 'Done', appearance: 'Reading appearance', brightness: 'Brightness', contrast: 'Contrast', background: 'Background', black: 'Black', paper: 'Paper', sepia: 'Sepia', reset: 'Reset appearance', local: 'Bookmarks and notes are saved on this device and included in library backups.', width: 'Fit width', widthHint: 'Scroll vertically to read the page · Swipe sideways to turn pages', bookmarkSaved: 'Bookmark saved.', bookmarkDeleted: 'Bookmark deleted.', guided: 'Guided reading' },
  'pt-BR': { navigate: 'Navegar pelas páginas', preview: 'Toque numa página para abrir, ou arraste o controle e solte.', go: 'Ir', bookmarks: 'Marcadores', addBookmark: 'Marcar esta posição', noBookmarks: 'Este quadrinho ainda não tem marcadores.', label: 'Título', note: 'Anotação', save: 'Salvar marcador', edit: 'Editar', remove: 'Excluir', cancel: 'Cancelar', close: 'Concluir', appearance: 'Aparência da leitura', brightness: 'Brilho', contrast: 'Contraste', background: 'Fundo', black: 'Preto', paper: 'Papel', sepia: 'Sépia', reset: 'Restaurar aparência', local: 'Marcadores e anotações ficam neste aparelho e são incluídos no backup da biblioteca.', width: 'Ajustar à largura', widthHint: 'Role na vertical para ler a página · Deslize para os lados para trocar de página', bookmarkSaved: 'Marcador salvo.', bookmarkDeleted: 'Marcador excluído.', guided: 'Leitura guiada' },
  es: { navigate: 'Navegar por las páginas', preview: 'Toca una página para abrirla, o mueve el control y suéltalo.', go: 'Ir', bookmarks: 'Marcadores', addBookmark: 'Marcar esta posición', noBookmarks: 'Este cómic aún no tiene marcadores.', label: 'Título', note: 'Nota', save: 'Guardar marcador', edit: 'Editar', remove: 'Eliminar', cancel: 'Cancelar', close: 'Listo', appearance: 'Aspecto de lectura', brightness: 'Brillo', contrast: 'Contraste', background: 'Fondo', black: 'Negro', paper: 'Papel', sepia: 'Sepia', reset: 'Restablecer aspecto', local: 'Los marcadores y notas se guardan en este dispositivo y se incluyen en la copia de la biblioteca.', width: 'Ajustar al ancho', widthHint: 'Desplázate verticalmente para leer · Desliza a los lados para pasar páginas', bookmarkSaved: 'Marcador guardado.', bookmarkDeleted: 'Marcador eliminado.', guided: 'Lectura guiada' },
};

/** A bounded, session-only LRU for exact or contained byte intervals. */
export class ReadingRangeBuffer {
  constructor(source, budget = 64 * MiB, signal) {
    this.source = source; this.budget = clamp(Number(budget) || 64 * MiB, 16 * MiB, 256 * MiB);
    this.signal = signal; this.ranges = new Map(); this.bytes = 0;
  }
  async read(start, end, { signal } = {}) {
    this.signal?.throwIfAborted(); signal?.throwIfAborted();
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > this.source.size) throw new Error('Invalid reading interval.');
    const key = `${start}:${end}`;
    let entry = this.ranges.get(key), foundKey = key;
    if (!entry) {
      for (const [candidate, range] of this.ranges) {
        if (range.start <= start && range.end >= end) { entry = range; foundKey = candidate; break; }
      }
    }
    if (entry) {
      this.ranges.delete(foundKey); this.ranges.set(foundKey, entry);
      return entry.bytes.subarray(start - entry.start, end - entry.start);
    }
    const whole = this._fromWhole(start, end);
    if (whole) return whole;
    const bytes = await this.source.read(start, end, { signal: signal || this.signal });
    this.signal?.throwIfAborted(); signal?.throwIfAborted();
    if (!(bytes instanceof Uint8Array) || bytes.length !== end - start) throw new Error('The cloud returned an incomplete page.');
    // A single very large page remains readable without displacing the entire
    // configured budget or retaining another copy after the engine uses it.
    if (bytes.length && bytes.length <= this.budget) {
      while (this.bytes + bytes.length > this.budget || this.ranges.size >= 2048) {
        const oldest = this.ranges.keys().next().value;
        const removed = this.ranges.get(oldest); if (!removed) break;
        this.bytes -= removed.bytes.length; this.ranges.delete(oldest);
      }
      const previous = this.ranges.get(key); if (previous) this.bytes -= previous.bytes.length;
      this.ranges.set(key, { start, end, bytes }); this.bytes += bytes.length;
    }
    return bytes;
  }
  _fromWhole(start, end) {
    if (!this.chunks || start === end) return null;
    const size = ReadingRangeBuffer.CHUNK, first = Math.floor(start / size), last = Math.floor((end - 1) / size);
    for (let i = first; i <= last; i++) if (!this.chunks[i]) return null;
    if (first === last) return this.chunks[first].subarray(start - first * size, end - first * size);
    const out = new Uint8Array(end - start);
    for (let i = first, offset = 0; i <= last; i++) {
      const from = Math.max(start, i * size) - i * size, to = Math.min(end, (i + 1) * size) - i * size;
      out.set(this.chunks[i].subarray(from, to), offset); offset += to - from;
    }
    return out;
  }
  /** Bring the whole comic into temporary memory in the background, so page
   * turns no longer wait for the cloud. Nothing is written to the device. */
  async loadWhole(limit = 300 * MiB) {
    if (this.chunks || this.source.blob || !(this.source.size > 0) || this.source.size > limit) return false;
    const size = ReadingRangeBuffer.CHUNK, count = Math.ceil(this.source.size / size);
    this.chunks = new Array(count);
    try {
      for (let i = 0; i < count; i++) {
        this.signal?.throwIfAborted();
        if (!this.chunks) return false;
        const start = i * size, end = Math.min(this.source.size, start + size);
        const bytes = await this.source.read(start, end, { signal: this.signal });
        if (!this.chunks) return false;
        if (!(bytes instanceof Uint8Array) || bytes.length !== end - start) throw new Error('Incomplete chunk.');
        this.chunks[i] = bytes;
      }
      // The small page ranges are no longer needed once everything is here.
      this.ranges.clear(); this.bytes = 0;
      return true;
    } catch { return false; }
  }
  get wholeBytes() { return this.chunks ? this.chunks.reduce((sum, chunk) => sum + (chunk?.length || 0), 0) : 0; }
  clear() { this.ranges.clear(); this.bytes = 0; this.chunks = null; }
}
ReadingRangeBuffer.CHUNK = 4 * MiB;

export function createReaderController({ store, onChange, onActivity, onCoverFirstPage, onNextComic, nextFrom, readingTip, whoContext, whoIndex, onOpenStory, onAskMore } = {}) {
  if (!store) throw new Error('The reader needs a library store.');
  const element = id => { const node = document.getElementById(id); if (!node) throw new Error(`Missing reader control: ${id}`); return node; };
  const dialog = element('reader'), stage = element('reader-stage'), image = element('reader-image');
  // Closing the reader is an explicit Library action. Browser Back/Escape and
  // native light-dismiss requests must not discard an active reading session.
  dialog.setAttribute('closedby', 'none');
  const wrap = image.parentElement, overlay = element('reader-canvas-overlay'), shell = dialog.querySelector('.reader-shell');
  const status = element('reader-status'), input = element('reader-page-input'), total = element('reader-page-total');
  const buttons = Object.fromEntries(['close', 'finish', 'prev', 'next', 'zoom-out', 'fit', 'zoom-in', 'guided', 'edit-panels'].map(name => [name, element(`reader-${name}`)]));
  for (const control of [buttons.guided, buttons.fit]) { control.removeAttribute('data-i18n'); for (const label of control.querySelectorAll('[data-i18n]')) label.removeAttribute('data-i18n'); }
  const immersiveButton = document.createElement('button'); immersiveButton.id = 'reader-immersive'; immersiveButton.type = 'button'; immersiveButton.className = 'button ghost compact';
  const fullscreenButton = document.createElement('button'); fullscreenButton.id = 'reader-fullscreen'; fullscreenButton.type = 'button'; fullscreenButton.className = 'button ghost compact';
  const restoreButton = document.createElement('button'); restoreButton.id = 'reader-restore-controls'; restoreButton.type = 'button'; restoreButton.className = 'button secondary compact';
  const fillButton = document.createElement('button'); fillButton.id = 'reader-fill'; fillButton.type = 'button'; fillButton.className = 'button ghost compact';
  const panButton = document.createElement('button'); panButton.id = 'reader-pan'; panButton.type = 'button'; panButton.className = 'button ghost compact';
  const resumeButton = document.createElement('button'); resumeButton.id = 'reader-resume-reading'; resumeButton.type = 'button'; resumeButton.className = 'button primary compact'; resumeButton.hidden = true;
  const featureButtons = Object.fromEntries(['navigate', 'bookmarks', 'appearance'].map(name => {
    const button = document.createElement('button'); button.id = `reader-${name}`; button.type = 'button'; button.className = 'button ghost compact'; return [name, button];
  }));
  const fitHint = document.createElement('div'); fitHint.className = 'reader-fit-hint'; fitHint.setAttribute('role', 'status'); fitHint.hidden = true; shell.append(fitHint);
  // Readable balloons: a few dots show where the reader is among a panel's close views (then fade).
  const stepDots = document.createElement('div'); stepDots.className = 'reader-step-dots'; stepDots.setAttribute('aria-hidden', 'true'); shell.append(stepDots);
  // Natural voice messages (download, ready, problems) get their own clearly visible place.
  const voiceNote = document.createElement('div'); voiceNote.className = 'reader-voice-note'; voiceNote.id = 'reader-voice-note'; voiceNote.setAttribute('role', 'status'); voiceNote.hidden = true; shell.append(voiceNote);
  // Balloon translator (optional): pressing and holding a balloon shows its translation here.
  const translationCard = document.createElement('div'); translationCard.className = 'reader-translation'; translationCard.id = 'reader-translation'; translationCard.setAttribute('role', 'status'); translationCard.hidden = true; shell.append(translationCard);
  // Who is this? (optional): the card of a name in a balloon.
  const whoCard = createWhoCard({ parent: shell, words: () => whoWords(), onPick: index => openWho(index), onMore: () => { void showWhoMore(); }, onRetry: part => { if (part === 'more') void showWhoMore(); else openWho(whoState.active); },
    onOpen: comicId => { closeWho(); onOpenStory?.(comicId); }, onAsk: () => askMoreAbout(), onClose: () => closeWho() });
  let voiceNoteTimer;
  function showVoiceNote(message, duration = 5000) { clearTimeout(voiceNoteTimer); voiceNote.textContent = message; voiceNote.hidden = false; voiceNoteTimer = setTimeout(() => { voiceNote.hidden = true; }, duration); }
  // A collection's reading tip for this volume: marks outside the page only. With the
  // controls shown, a badge says where the reader is in the part to read; the page strip
  // frames the tip's pages; and a short note says when a part ends (it can be turned off).
  const tipBadge = document.createElement('div'); tipBadge.className = 'reader-tip-badge'; tipBadge.id = 'reader-tip-badge'; tipBadge.hidden = true; shell.append(tipBadge);
  const tipNote = document.createElement('div'); tipNote.className = 'reader-tip-note'; tipNote.id = 'reader-tip-note'; tipNote.setAttribute('role', 'status'); tipNote.hidden = true; shell.append(tipNote);
  let tip = null, tipShownPage = -1, tipNoteTimer;
  const tipNoted = new Set(), tipNotices = () => store.state.settings.readerTipNotices !== false;
  function tipWords() {
    const lang = language();
    if (lang === 'pt-BR') return { inside: (at, of, end) => `✦ ${at} de ${of} · até a p. ${end}`, before: page => `✦ próximo: p. ${page}`, after: '✦ Fim da dica', start: '✦ A dica começa aqui', partEnd: page => `✦ Fim do trecho · próximo: p. ${page}`, tipEnd: next => next ? `✦ Fim da dica · próxima: ${next}` : '✦ Fim da dica', notices: 'Avisos das dicas de leitura (fim de cada trecho)', on: 'Sim', off: 'Não' };
    if (lang === 'es') return { inside: (at, of, end) => `✦ ${at} de ${of} · hasta la p. ${end}`, before: page => `✦ siguiente: p. ${page}`, after: '✦ Fin del consejo', start: '✦ El consejo empieza aquí', partEnd: page => `✦ Fin del tramo · siguiente: p. ${page}`, tipEnd: next => next ? `✦ Fin del consejo · siguiente: ${next}` : '✦ Fin del consejo', notices: 'Avisos de los consejos de lectura (fin de cada tramo)', on: 'Sí', off: 'No' };
    return { inside: (at, of, end) => `✦ ${at} of ${of} · to p. ${end}`, before: page => `✦ next: p. ${page}`, after: '✦ End of the tip', start: '✦ The tip starts here', partEnd: page => `✦ End of this part · next: p. ${page}`, tipEnd: next => next ? `✦ End of the tip · next: ${next}` : '✦ End of the tip', notices: 'Reading tip notices (end of each part)', on: 'On', off: 'Off' };
  }
  function loadTip(value) {
    tip = null; tipShownPage = -1; tipNoted.clear(); clearTimeout(tipNoteTimer); tipNote.hidden = true; tipBadge.hidden = true;
    try { const found = readingTip?.(value), stretches = tipStretches(found?.note); if (stretches.length) tip = { stretches, next: String(found?.next || '').slice(0, 80) }; } catch { tip = null; }
  }
  // The badge sits right above the bottom bar (and the line of text over it, when there is one).
  function placeTipBadge() {
    const parent = tipBadge.offsetParent, bar = dialog.querySelector('.reader-toolbar');
    if (tipBadge.hidden || !parent || !bar) return;
    let top = bar.getBoundingClientRect().top;
    const line = status.getBoundingClientRect();
    if (line.height > 0 && line.top < top && top - line.bottom < 40) top = line.top;
    const below = parent.getBoundingClientRect().bottom - top;
    if (below > 0 && below < parent.clientHeight) tipBadge.style.bottom = `${Math.round(below + 8)}px`;
  }
  if (typeof ResizeObserver === 'function') { const watch = new ResizeObserver(() => placeTipBadge()); watch.observe(dialog.querySelector('.reader-toolbar')); watch.observe(status); }
  function showTipNote(message) { clearTimeout(tipNoteTimer); tipNote.textContent = message; tipNote.hidden = false; tipNoteTimer = setTimeout(() => { tipNote.hidden = true; }, 2800); }
  function syncTip() {
    const ready = Boolean(tip && book && currentPage >= 0 && !loading && !editing);
    if (!ready) { tipBadge.hidden = true; return; }
    const position = tipPosition(tip.stretches, currentPage + 1), words = tipWords();
    const label = !position ? '' : position.kind === 'inside' ? words.inside(position.at, position.of, position.part.endPage)
      : position.kind === 'before' ? words.before(position.part.page) : position.kind === 'start' ? words.start : words.after;
    if (tipBadge.textContent !== label) tipBadge.textContent = label;
    tipBadge.hidden = !label; tipBadge.classList.toggle('inside', position?.kind === 'inside' || position?.kind === 'start'); placeTipBadge();
    if (turning || currentPage === tipShownPage) return;
    // A part just ended (a page turn forward past its last page): say what comes next, once.
    const left = tipShownPage >= 0 ? stretchLeft(tip.stretches, tipShownPage + 1, currentPage + 1) : null;
    tipShownPage = currentPage;
    if (left && tipNotices() && !tipNoted.has(left.index)) { tipNoted.add(left.index); showTipNote(left.next ? words.partEnd(left.next.page) : words.tipEnd(tip.next)); }
  }
  buttons.fit.after(fillButton, panButton); shell.append(resumeButton); dialog.classList.add('reader-overlay-controls');
  buttons.next.after(featureButtons.navigate); dialog.querySelector('.reader-panel-controls').append(featureButtons.bookmarks, featureButtons.appearance);
  dialog.querySelector('.reader-panel-controls').prepend(immersiveButton, fullscreenButton); shell.append(restoreButton);
  // Read aloud (optional): Listen/Pause in the top bar, and floating at the
  // top left while reading without controls. Both stay hidden unless it is on.
  const listenButton = document.createElement('button'); listenButton.id = 'reader-listen'; listenButton.type = 'button'; listenButton.className = 'button secondary compact reader-listen'; listenButton.hidden = true;
  const listenFloat = document.createElement('button'); listenFloat.id = 'reader-listen-float'; listenFloat.type = 'button'; listenFloat.className = 'button secondary compact reader-listen reader-listen-float'; listenFloat.hidden = true;
  buttons.finish.before(listenButton); shell.append(listenFloat);
  // Lock (with read aloud on): the screen stays on but dark and touches do
  // nothing, so the phone can go into a pocket while the story is read.
  const lockButton = document.createElement('button'); lockButton.id = 'reader-lock-button'; lockButton.type = 'button'; lockButton.className = 'button secondary compact reader-listen reader-lock-button'; lockButton.hidden = true;
  const lockFloat = document.createElement('button'); lockFloat.id = 'reader-lock-float'; lockFloat.type = 'button'; lockFloat.className = 'button secondary compact reader-listen reader-listen-float reader-lock-float'; lockFloat.hidden = true;
  listenButton.after(lockButton); shell.append(lockFloat);
  // Keep the basic back/forward actions discoverable while the larger toolbar
  // is hidden. This overlay never takes space away from the comic viewport.
  const quickNavigation = document.createElement('nav'); quickNavigation.id = 'reader-quick-navigation'; quickNavigation.className = 'reader-quick-navigation'; quickNavigation.hidden = true;
  const quickButtons = Object.fromEntries(['prev', 'next'].map(name => {
    const button = document.createElement('button'); button.id = `reader-quick-${name}`; button.type = 'button'; button.className = 'reader-quick-button';
    const label = document.createElement('span'); label.className = 'reader-quick-label';
    const arrow = buttons[name].querySelector('svg')?.cloneNode(true);
    if (arrow) button.append(arrow); button.append(label); return [name, button];
  }));
  const quickPosition = document.createElement('div'); quickPosition.className = 'reader-quick-position';
  const quickPage = document.createElement('span'), quickPanel = document.createElement('span'); quickPanel.className = 'reader-quick-panel'; quickPanel.hidden = true;
  quickPosition.append(quickPage, quickPanel); quickNavigation.append(quickButtons.prev, quickPosition, quickButtons.next); shell.append(quickNavigation);
  let book, comic, rangeBuffer, sessionController, pageController;
  let serial = 0, pageSerial = 0, currentPage = -1, panel = 0, guided = false, loading = false, editing = false;
  // Pages actually shown, and pages (or next comics) that could not be opened:
  // read aloud tells a failed try (no connection) from a real move.
  let shownSerial = 0, pageErrors = 0, lastPageProblem = null;
  // Crop borders (optional): the part of the whole page shown (null: all of it).
  // Panels are kept as parts of the whole page and turned into parts of the
  // shown page here, so they stay right with the option on or off.
  let currentCrop = null, cropMemo = { source: null, box: null, rects: [] };
  let currentURL, imageWidth = 0, imageHeight = 0, pageWidth = 0, draft = [], pointer, popup;
  let storageWarning = '', lastStatus = '', errorStatus = false, retryPage;
  let immersive = false, panMode = false, prefetchTimer, restoreTimer, hintTimer, fullscreenOwned = false, fullscreenRequest;
  let analysisController, analysisGeneration = 0, analysisPending = false, guidedFallbackPage = -1, cameraFrame, cameraGeneration = 0, cameraFinish, cameraLand;
  let positionCommitted = false, overview = false, turning = false, guidedMode = 'whole', guidedFillFromBottom = false, spreadPages = [], lastTap, appFullscreenAsked = false;
  // With the screen off nothing is drawn, so pages change at once (no animation to wait for).
  const pageTransition = createPageTransition({ stage, wrap, image, overlay, reducedMotion: () => document.visibilityState === 'hidden' || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) });
  // Small pictures of the pages for the page navigator (kept on this device).
  const pageThumbs = new PageThumbnails();
  // They are made in a background worker, so a large page never stalls reading.
  const thumbWorker = createThumbnailWorker();
  let thumbSeedTimer;
  // The screen stays on while a comic is open (iPadOS turns it off after 30
  // seconds in Low Power Mode); 15 minutes without a touch lets it sleep again.
  const keepAwake = createKeepAwake();
  const keepAwakeEnabled = () => store.state.settings.readerKeepAwake !== false;
  // Decoded pages kept ready around the current one (previous, current, next),
  // so a swipe shows the neighbouring page under the finger at once.
  const decodedPages = new Map();
  // The neighbouring page that slides in beside the current one while turning.
  const neighbourLayer = document.createElement('div'); neighbourLayer.className = 'reader-neighbour'; neighbourLayer.setAttribute('aria-hidden', 'true'); neighbourLayer.hidden = true;
  const neighbourImage = document.createElement('img'); neighbourImage.alt = ''; neighbourImage.draggable = false;
  const neighbourNote = document.createElement('div'); neighbourNote.className = 'reader-neighbour-note';
  neighbourLayer.append(neighbourImage, neighbourNote); shell.append(neighbourLayer);
  const pageAnimation = () => store.state.settings.readerPageAnimation || 'slide';
  const pageDuration = () => store.state.settings.readerPageDuration || 420;
  const baseTurnLabels = () => language() === 'pt-BR'
    ? { animation: 'Animação da página', slide: 'Deslizar', fade: 'Dissolver', none: 'Sem animação', speed: 'Velocidade da animação', speeds: ['Rápida', 'Suave', 'Lenta'], overview: 'Página inteira · Deslize para continuar', next: 'Abrindo a próxima revista da pasta…', nextFailed: 'Não foi possível abrir a próxima revista. Confira a conexão com o MEGA ou selecione novamente o arquivo local.', end: 'Fim desta pasta. Esta revista foi marcada como lida.' }
    : language() === 'es'
      ? { animation: 'Animación de página', slide: 'Deslizar', fade: 'Disolver', none: 'Sin animación', speed: 'Velocidad de animación', speeds: ['Rápida', 'Suave', 'Lenta'], overview: 'Página completa · Desliza para continuar', next: 'Abriendo el siguiente cómic de la carpeta…', nextFailed: 'No se pudo abrir el siguiente cómic. Comprueba MEGA o vuelve a seleccionar el archivo local.', end: 'Fin de esta carpeta. El cómic está marcado como leído.' }
      : { animation: 'Page animation', slide: 'Slide', fade: 'Fade', none: 'No animation', speed: 'Animation speed', speeds: ['Quick', 'Smooth', 'Slow'], overview: 'Whole page · Swipe to continue', next: 'Opening the next comic in this folder…', nextFailed: 'Could not open the next comic. Check your MEGA connection or reselect the local file.', end: 'End of this folder. This comic is marked as read.' };
  const slideLabels = () => language() === 'pt-BR'
    ? { hint: 'Deslize para o lado para ver a página inteira', toggle: 'Página dupla em pé: ocupar a altura e deslizar', on: 'Ligado', off: 'Desligado', note: 'Com o iPad em pé, a página dupla ocupa a altura da tela: deslize para o lado para ver ela toda e, na ponta, deslize de novo para virar a página.' }
    : language() === 'es'
      ? { hint: 'Desliza hacia el lado para ver la página entera', toggle: 'Página doble en vertical: ocupar el alto y deslizar', on: 'Activado', off: 'Desactivado', note: 'Con el iPad en vertical, la página doble ocupa el alto de la pantalla: desliza hacia el lado para verla entera y, en el borde, desliza otra vez para pasar la página.' }
      : { hint: 'Slide sideways to see the whole page', toggle: 'Double pages upright: fill the height and slide', on: 'On', off: 'Off', note: 'With the iPad upright, a double page fills the height of the screen: slide sideways to see all of it, and at its edge slide again to turn the page.' };
  let slideHintShown = false;
  let viewportFrame, viewportWidth = 0, viewportHeight = 0, suppressClicksUntil = 0, closeIntent;
  let persistenceTimer, persistenceGeneration = 0;
  const activePointers = new Set();
  const cancelledPointers = new Set();
  const pendingURLs = new Set();
  let navigationSessionShown = false, navigationPointerFocus = false;
  const navigationTimer = createReaderNavigationTimer({ onChange: visible => {
    const releasePointerFocus = !visible && navigationPointerFocus && quickNavigation.contains(document.activeElement);
    quickNavigation.hidden = !visible; dialog.classList.toggle('reader-has-quick-navigation', visible);
    if (releasePointerFocus && dialog.open) stage.focus({ preventScroll: true });
  } });
  const navigationSeconds = () => [0, 3, 5, 8].includes(store.state.settings.readerNavigationSeconds) ? store.state.settings.readerNavigationSeconds : 3;
  const swipeResistance = () => [1, 2, 3, 4, 5].includes(store.state.settings.readerSwipeResistance) ? store.state.settings.readerSwipeResistance : 3;
  // How pages turn: swiping and tapping the sides (default), only swiping,
  // or only tapping the sides (see turnInputs).
  const turnBy = () => turnInputs(store.state.settings.readerTurnMode);
  const tapWords = () => language() === 'pt-BR'
    ? { overview: 'Página inteira · Toque para continuar', hint: 'Toque nos cantos para trocar de página · Mover página permite explorar as bordas', detected: n => `${n} quadros encontrados · Toque nos cantos para avançar`, widthHint: 'Role na vertical para ler a página · Toque nos cantos para trocar de página' }
    : language() === 'es'
      ? { overview: 'Página completa · Toca para continuar', hint: 'Toca los lados para pasar páginas · Mover página permite explorar los bordes', detected: n => `${n} viñetas encontradas · Toca los lados para avanzar`, widthHint: 'Desplázate verticalmente para leer · Toca los lados para pasar páginas' }
      : { overview: 'Whole page · Tap to continue', hint: 'Tap the sides to turn pages · Use Move page to explore the edges', detected: n => `${n} panels found · Tap the sides to advance`, widthHint: 'Scroll vertically to read the page · Tap the sides to turn pages' };
  const turnLabels = () => turnBy().swipe ? baseTurnLabels() : { ...baseTurnLabels(), overview: tapWords().overview };
  // A comic read through a collection goes on to the next one of the collection.
  const collectionTurnWords = () => language() === 'pt-BR'
    ? { next: 'Abrindo a próxima revista da coleção…', end: 'Fim da coleção. Esta revista foi marcada como lida.' }
    : language() === 'es'
      ? { next: 'Abriendo el siguiente cómic de la colección…', end: 'Fin de la colección. El cómic está marcado como leído.' }
      : { next: 'Opening the next comic in this collection…', end: 'End of this collection. This comic is marked as read.' };
  const featureText = () => turnBy().swipe ? baseFeatureText() : { ...baseFeatureText(), widthHint: tapWords().widthHint };
  const panLabels = () => turnBy().swipe ? basePanLabels() : { ...basePanLabels(), hint: tapWords().hint };
  const guidedLabels = () => turnBy().swipe ? baseGuidedLabels() : { ...baseGuidedLabels(), detected: tapWords().detected };
  const turnModeLabels = () => language() === 'pt-BR'
    ? { title: 'Virar a página com', both: 'Deslizar e tocar', swipe: 'Só deslizar', tap: 'Só tocar (cantos)' }
    : language() === 'es'
      ? { title: 'Pasar la página con', both: 'Deslizar y tocar', swipe: 'Solo deslizar', tap: 'Solo tocar (lados)' }
      : { title: 'Turn pages by', both: 'Swipe and tap', swipe: 'Swipe only', tap: 'Tap the sides only' };
  const language = () => store.state.settings.language || 'en';
  const text = () => STRINGS[language()] || STRINGS.en;
  const baseFeatureText = () => FEATURE_STRINGS[language()] || FEATURE_STRINGS.en;
  const rtl = () => store.state.settings.readingDirection === 'rtl';
  const notify = () => onChange?.();
  const storedPanels = () => {
    if (!comic || currentPage < 0) return [];
    const source = store.getPanels(comic.id, currentPage);
    if (!currentCrop) return source;
    if (cropMemo.source !== source || cropMemo.box !== currentCrop) cropMemo = { source, box: currentCrop, rects: shownPanels(source, currentCrop) };
    return cropMemo.rects;
  };
  const cropBordersOn = () => store.state.settings.readerCropBorders === true;
  // Whole-page panels as parts of a cropped page (one lying only in the cut margin is left out).
  const shownPanels = (rects, box) => box ? rects.map(rect => toCropped(rect, box)).filter(rect => rect.width > .01 && rect.height > .01) : rects;
  const wholePanels = (rects, box) => box ? rects.map(rect => toWhole(rect, box)) : rects;
  // The steps of Panel view as they are without readable balloons (panels, parts, areas)…
  const baseSteps = () => !guided || editing ? storedPanels() : guidedFallbackPage === currentPage ? pageParts() : guidedPlus() ? pageSteps() : storedPanels();
  // …and with them (close views of the balloons), the steps the reader goes through.
  const panels = () => {
    const base = baseSteps();
    return guided && !editing && readableTarget() ? readableFor(base, guidedFallbackPage === currentPage) : base;
  };
  // What a list of steps holds (lists are compared by this: stored panels come as new copies each time).
  const stepsKey = steps => steps.map(step => `${step.x},${step.y},${step.width},${step.height},${step.part || 0}`).join(';');
  const readableActive = () => guided && !editing && readableTarget() > 0;
  // A place kept outside the reader (saved position, bookmarks, other devices) counts only the
  // steps without close views (each of those steps stays, or is shown whole first), so it
  // means the same with readable balloons on or off.
  function basePanel(index = panel) {
    if (!readableActive()) return index;
    const steps = panels(), step = steps[index];
    if (!steps.some(item => item?.part) || !step) return index;
    if (guidedFallbackPage === currentPage) return 0;
    if (step.part) return step.family;
    let count = 0; for (let at = 0; at < index; at++) if (!steps[at].part) count++;
    return count;
  }
  // The step for such a place (-1: the last step).
  function stepIndex(target) {
    const steps = panels();
    if (!readableActive() || target === -1 || !steps.some(item => item?.part)) return resolvePanelIndex(target, steps.length);
    if (guidedFallbackPage === currentPage) return 0;
    let count = -1, last = 0;
    for (let at = 0; at < steps.length; at++) if (!steps[at].part) { last = at; if (++count === Math.max(0, Math.floor(Number(target) || 0))) return at; }
    return last;
  }
  const focusLabel = (n, count) => text().panelStatus(n, count);
  // Enhanced guided view: a page with no panels found is read in parts. The
  // parts follow the screen's shape and are never saved as the page's panels;
  // with the option off there are none and the whole page shows, as before.
  let partsMemo = { key: '', parts: [] };
  function pageParts() {
    if (!guidedPlus() || !imageWidth || !imageHeight) return [];
    const available = availableSize(), direction = rtl() ? 'rtl' : 'ltr';
    // Held sideways such a page already fills the width and scrolls (see guidedWholeFills).
    if (available.width > available.height && wholePageFit({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height }).width < available.width * .92) return [];
    const key = `${imageWidth}x${imageHeight}:${Math.round(available.width)}x${Math.round(available.height)}:${direction}`;
    if (partsMemo.key !== key) partsMemo = { key, parts: readingParts({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height, direction }) };
    return partsMemo.parts;
  }
  // Enhanced guided view: drawing outside the panels found (a splash behind
  // them, a big title) is visited too, in reading order, big areas in parts,
  // so no balloon is skipped. Nothing is saved; off, only the panels show.
  let busyMemo = { key: '', grid: null }, stepsMemo = { key: '', steps: [] };
  function busyGrid() {
    const candidate = decodedPages.get(currentPage)?.candidate, drawable = candidate?.decodedImage;
    if (!drawable?.complete || !(drawable.naturalWidth > 0) || !(drawable.naturalHeight > 0)) return null;
    if (busyMemo.key === candidate.url) return busyMemo.grid;
    const cols = 48, rows = clamp(Math.round(cols * drawable.naturalHeight / drawable.naturalWidth), 16, 96);
    const canvas = document.createElement('canvas'); canvas.width = cols * 4; canvas.height = rows * 4;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    let data;
    try { context.drawImage(drawable, 0, 0, canvas.width, canvas.height); data = context.getImageData(0, 0, canvas.width, canvas.height).data; }
    catch { return null; } finally { canvas.width = canvas.height = 0; }
    const busy = new Uint8Array(cols * rows), stride = cols * 4;
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      let low = 255, high = 0, sum = 0;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
        const offset = ((row * 4 + dy) * stride + col * 4 + dx) * 4, light = .2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2];
        if (light < low) low = light; if (light > high) high = light; sum += light;
      }
      // Plain white or black paper is not drawing; anything else is.
      busy[row * cols + col] = high - low <= 30 && (sum / 16 >= 225 || sum / 16 <= 35) ? 0 : 1;
    }
    busyMemo = { key: candidate.url, grid: { busy, cols, rows } };
    return busyMemo.grid;
  }
  function pageSteps() {
    const rects = storedPanels();
    if (!rects.length || !imageWidth || !imageHeight) return rects;
    const grid = busyGrid();
    if (!grid) return rects;
    const available = availableSize(), direction = rtl() ? 'rtl' : 'ltr';
    const key = `${busyMemo.key}|${panelsKeyOf(rects)}|${Math.round(available.width)}x${Math.round(available.height)}|${direction}`;
    if (stepsMemo.key === key) return stepsMemo.steps;
    const steps = pageReadingSteps({ rects, ...grid, imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height, direction });
    stepsMemo = { key, steps };
    return steps;
  }
  const partsPage = () => guided && !editing && guidedFallbackPage === currentPage && panels().length > 0;
  // Panels found on the page, or the parts of a page without them.
  const panelMode = () => guidedMode === 'panels' || partsPage();
  const stepLabel = (n, count) => partsPage() ? plusLabels().part(n, count) : focusLabel(n, count);
  // Where the reader is: the panel (counted once with its close views) and, in a close view, which one.
  function stepText(rects) {
    const step = rects[panel];
    if (step?.part) {
      const close = readableLabels().close(step.part, step.parts);
      if (partsPage()) return close;
      const place = stepPosition(rects, panel);
      return `${focusLabel(place.panel, place.panels)} · ${close}`;
    }
    if (!partsPage() && rects.some(item => item?.family !== undefined)) { const place = stepPosition(rects, panel); return focusLabel(place.panel, place.panels); }
    return stepLabel(panel + 1, rects.length);
  }
  const showImage = visible => { image.hidden = !visible; image.style.display = visible ? 'block' : 'none'; };
  const activity = (busy, open = Boolean(comic)) => { onActivity?.({ busy, open }); };
  const fullscreenTarget = document.documentElement;
  const fitMode = () => ['whole', 'fill', 'width', 'screen'].includes(store.state.settings.readerFitMode) ? store.state.settings.readerFitMode : 'whole';
  const modeLabels = () => language() === 'pt-BR'
    ? { title: 'Enquadramento da página', whole: 'Página inteira', fill: 'Preencher tela', screen: 'Tela toda (abaixo do relógio)', width: 'Ajustar à largura', note: 'Página inteira mostra todas as bordas. Ajustar à largura permite rolar na vertical. Preencher tela deixa algumas bordas fora da área visível; use Mover página para explorá-las. Deslize para os lados para trocar de página.', cancel: 'Cancelar' }
    : language() === 'es'
      ? { title: 'Ajuste de página', whole: 'Página completa', fill: 'Llenar pantalla', screen: 'Pantalla completa (bajo el reloj)', width: 'Ajustar al ancho', note: 'Página completa muestra todos los bordes. Ajustar al ancho permite desplazarse verticalmente. Llenar pantalla deja algunos bordes fuera de la vista; usa Mover página para explorarlos. Desliza a los lados para pasar páginas.', cancel: 'Cancelar' }
      : { title: 'Page fit', whole: 'Whole page', fill: 'Fill screen', screen: 'Full screen (below the clock)', width: 'Fit width', note: 'Whole page shows every edge. Fit width lets you scroll vertically. Fill screen leaves some edges outside the view; use Move page to explore them. Swipe sideways to turn pages.', cancel: 'Cancel' };
  const basePanLabels = () => language() === 'pt-BR' ? { move: 'Mover página', resume: 'Voltar à leitura', hint: 'Deslize para trocar de página · Mover página permite explorar as bordas', panHint: 'Arraste para explorar as bordas · Toque em Voltar à leitura para trocar páginas' }
    : language() === 'es' ? { move: 'Mover página', resume: 'Volver a leer', hint: 'Desliza para pasar páginas · Mover página permite explorar los bordes', panHint: 'Arrastra para explorar los bordes · Toca Volver a leer para pasar páginas' }
      : { move: 'Move page', resume: 'Resume reading', hint: 'Swipe to turn pages · Use Move page to explore the edges', panHint: 'Drag to explore the edges · Tap Resume reading to turn pages' };
  const baseGuidedLabels = () => language() === 'pt-BR'
    ? { button: 'Leitura guiada', analyzing: 'Analisando os quadros desta página no aparelho…', fallback: 'Não foi possível identificar os quadros com segurança. Página inteira exibida; a leitura guiada será tentada novamente na próxima página.', options: 'Opções dos quadros', edit: 'Editar quadros', detect: 'Detectar novamente', detectNote: 'Detectar novamente substitui a disposição salva desta página somente se encontrar quadros com confiança.', retry: 'Tentar novamente', whole: 'Ver página inteira', cancel: 'Cancelar', detected: n => `${n} quadros encontrados · Deslize para avançar` }
    : language() === 'es'
      ? { button: 'Lectura guiada', analyzing: 'Analizando las viñetas de esta página en el dispositivo…', fallback: 'No se identificaron las viñetas con seguridad. Se muestra la página completa; la lectura guiada se intentará en la siguiente página.', options: 'Opciones de viñetas', edit: 'Editar viñetas', detect: 'Detectar de nuevo', detectNote: 'Detectar de nuevo reemplaza la disposición guardada de esta página solo si encuentra viñetas con confianza.', retry: 'Reintentar', whole: 'Ver página completa', cancel: 'Cancelar', detected: n => `${n} viñetas encontradas · Desliza para avanzar` }
      : { button: 'Guided reading', analyzing: 'Analyzing this page’s panels on your device…', fallback: 'Panels could not be identified confidently. Showing the whole page; guided reading will try again on the next page.', options: 'Panel options', edit: 'Edit panels', detect: 'Detect again', detectNote: 'Detect again replaces this page’s saved layout only when panels are identified confidently.', retry: 'Try again', whole: 'Show whole page', cancel: 'Cancel', detected: n => `${n} panels found · Swipe to advance` };
  // Enhanced guided view (optional, off unless switched on in Panel options).
  const plusLabels = () => language() === 'pt-BR'
    ? { title: 'Leitura guiada aprimorada', on: 'Ligada', off: 'Desligada', note: 'Escurece o resto da página em vez de cobrir, desliza com calma entre os quadros e lê em partes as páginas em que nenhum quadro é encontrado. Desligada, tudo fica como antes.', part: (p, n) => `Parte ${p} de ${n}`, partsHint: 'Nenhum quadro encontrado · Lendo esta página em partes' }
    : language() === 'es'
      ? { title: 'Lectura guiada mejorada', on: 'Activada', off: 'Desactivada', note: 'Oscurece el resto de la página en vez de cubrirlo, se desliza con calma entre viñetas y lee por partes las páginas donde no se encuentran viñetas. Desactivada, todo queda como antes.', part: (p, n) => `Parte ${p} de ${n}`, partsHint: 'No se encontraron viñetas · Leyendo esta página por partes' }
      : { title: 'Enhanced guided view', on: 'On', off: 'Off', note: 'Dims the rest of the page instead of covering it, glides calmly between panels, and reads pages where no panels are found in parts. Off, everything stays as before.', part: (p, n) => `Part ${p} of ${n}`, partsHint: 'No panels found · Reading this page in parts' };
  const guidedPlus = () => store.state.settings.readerGuidedPlus === true;
  // Readable balloons (optional, off unless chosen in Panel options).
  const readableLabels = () => language() === 'pt-BR'
    ? { title: 'Balões legíveis', off: 'Desligado', normal: 'Normal', large: 'Grande', xlarge: 'Extra grande', note: 'Na leitura guiada, quando as letras de um quadro ficariam pequenas nesta tela, o quadro aparece inteiro e depois os balões chegam mais perto, em ordem de leitura, no tamanho escolhido. Nada da página é pulado. Desligado, tudo fica como antes.', close: (p, n) => `Balões ${p} de ${n}` }
    : language() === 'es'
      ? { title: 'Globos legibles', off: 'Desactivado', normal: 'Normal', large: 'Grande', xlarge: 'Extra grande', note: 'En la lectura guiada, cuando las letras de una viñeta quedarían pequeñas en esta pantalla, la viñeta se muestra entera y luego los globos se acercan, en orden de lectura, al tamaño elegido. No se salta nada de la página. Desactivado, todo queda como antes.', close: (p, n) => `Globos ${p} de ${n}` }
      : { title: 'Readable balloons', off: 'Off', normal: 'Normal', large: 'Large', xlarge: 'Extra large', note: 'In Panel view, when a panel’s lettering would be small on this screen, the panel shows whole first, then its balloons come closer, in reading order, at the size chosen. Nothing on the page is skipped. Off, everything stays as before.', close: (p, n) => `Balloons ${p} of ${n}` };
  const readableTarget = () => letterTarget(store.state.settings.readerReadableBalloons);
  // The steps of the page with its balloons brought close where needed (see
  // readable-steps.js), once its balloons are found; until then, as they were.
  let readableMemo = { key: '', found: null, steps: [] };
  function readableFor(base, fallback) {
    const found = balloonsOf(currentPage);
    if (!found?.balloons.length || !imageWidth || !imageHeight) return base;
    const available = availableSize(), target = readableTarget(), direction = rtl() ? 'rtl' : 'ltr';
    const key = `${Math.round(available.width)}x${Math.round(available.height)}|${target}|${direction}|${fallback}|${imageWidth}x${imageHeight}|${stepsKey(base)}`;
    if (readableMemo.found === found && readableMemo.key === key) return readableMemo.steps;
    // Never closer than the page's own pixels allow (about three screen pixels for each).
    const plan = { balloons: found.balloons, imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height, margin: guidedPanelMargin(available.width, available.height), target, direction, maxWidth: imageWidth * 3.2 / (window.devicePixelRatio || 1) };
    let steps;
    // A page without panels was just shown whole: only its close views follow (or its parts, as before).
    if (fallback) { const views = readableSteps({ ...plan, steps: [{ x: 0, y: 0, width: 1, height: 1 }], lead: false }); steps = views.length ? views : base; }
    else steps = readableSteps({ ...plan, steps: base });
    readableMemo = { key, found, steps };
    return steps;
  }
  // The balloons of each page, found on this device (in a worker), kept for the pages around.
  const balloonFinds = new Map(), balloonJobs = [];
  let balloonRunning = false, stepsVersion = 0;
  const balloonKey = index => comic ? `${comic.id}|${index}|${cropBordersOn() ? 'crop' : ''}` : '';
  const balloonsOf = index => balloonFinds.get(balloonKey(index))?.result || null;
  // One page at a time: the page being read goes first, the pages around after it.
  function nextBalloonJob() {
    if (balloonRunning) return;
    const job = balloonJobs.shift(); if (!job) return;
    balloonRunning = true;
    void job.run().finally(() => { balloonRunning = false; nextBalloonJob(); });
  }
  function findBalloonsOn(index, drawable, { ahead = false, key: chosenKey = '' } = {}) {
    const key = chosenKey || balloonKey(index);
    if (!key || !drawable || !sessionController || (!chosenKey && spreadPages.length > 1)) return Promise.resolve(null);
    const known = balloonFinds.get(key);
    if (known) {
      // Wanted now: it goes to the front of the line.
      if (!ahead && known.job && balloonJobs.includes(known.job)) { balloonJobs.splice(balloonJobs.indexOf(known.job), 1); balloonJobs.unshift(known.job); nextBalloonJob(); }
      return known.promise;
    }
    const mySession = serial, signal = sessionController.signal, entry = {};
    entry.promise = new Promise(resolve => {
      entry.job = { run: async () => {
        entry.job = null;
        // Gone by its turn (the reader moved far on, the page was let go): looked at again when needed.
        const page = drawable.naturalWidth || drawable.width;
        if (mySession !== serial || signal.aborted || !(page > 0) || Math.abs(index - currentPage) > 2) { if (balloonFinds.get(key) === entry) balloonFinds.delete(key); resolve(null); return; }
        let result = null;
        try { result = await analyzePageBalloons(drawable, { signal }); } catch { result = null; }
        if (mySession !== serial || balloonFinds.get(key) !== entry) { resolve(null); return; }
        if (!result) { balloonFinds.delete(key); resolve(null); return; }
        settleBalloons(index, entry, result, mySession); resolve(result);
      } };
    });
    balloonFinds.set(key, entry);
    if (ahead) balloonJobs.push(entry.job); else balloonJobs.unshift(entry.job);
    nextBalloonJob();
    return entry.promise;
  }
  // A page's balloons are kept; for the page being read, its steps change only with the reader at
  // rest (never under a finger, a page turn or a camera move), and the same panel stays in view.
  function settleBalloons(index, entry, result, mySession) {
    const busy = () => gesture || pinch || pager || motion || turning || cameraFrame || activePointers.size;
    const reading = () => index === currentPage && guided && !editing && readableTarget();
    if (reading() && positionCommitted && !loading && busy()) { setTimeout(() => { if (mySession === serial && balloonFinds.get(balloonKey(index)) === entry && !entry.result) settleBalloons(index, entry, result, mySession); }, 250); return; }
    const before = reading() && !overview ? panels()[panel] : null, beforeSteps = reading() ? stepsKey(panels()) : null;
    entry.result = result;
    while (balloonFinds.size > 40) balloonFinds.delete(balloonFinds.keys().next().value);
    if (reading()) balloonsArrived(before, beforeSteps);
  }
  // Found while the page is already being read: its steps change, the same panel stays in view.
  function balloonsArrived(before, beforeSteps) {
    if (!guided || editing || loading || !positionCommitted || currentPage < 0 || !readableTarget()) return;
    if (stepsKey(panels()) === beforeSteps) return;
    // (Read aloud starts this step again, with its lines as the new steps share them.)
    stepsVersion++; dotsAt = '';
    if (keepPlace(before, beforeSteps)) { layoutPage({ smooth: true }); persist(); } else { laidSteps = stepsKey(panels()); showStepDots(); }
    normalStatus();
  }
  // After the steps change: the step that was shown if it is still there, else the panel it showed
  // (or was part of); a page without panels starts again from the whole page.
  function keepPlace(before, beforeSteps) {
    const steps = panels(), last = Math.max(0, steps.length - 1);
    if (overview || !before) {
      if (!overview && !before && guidedFallbackPage === currentPage && steps.length && beforeSteps !== stepsKey(steps)) { overview = true; panel = 0; return true; }
      if (panel > last) panel = last;
      return false;
    }
    const same = (a, b) => ['x', 'y', 'width', 'height'].every(name => Math.abs(a[name] - b[name]) < 1e-6);
    // Still there, as it was: it stays.
    const kept = steps.findIndex(step => step === before || (Boolean(step.part) === Boolean(before.part) && same(step, before) && same(stepFrame(step), stepFrame(before))));
    if (kept >= 0) { const moved = kept !== panel; panel = kept; return moved; }
    if (guidedFallbackPage === currentPage) { overview = Boolean(steps.length); panel = 0; return true; }
    const was = stepFrame(before).source || stepFrame(before);
    const found = steps.findIndex(step => !step.part && same(step.source || step, was));
    const next = found >= 0 ? found : Math.min(panel, last);
    const moved = next !== panel || !steps[next] || !same(steps[next], before); panel = next;
    return moved;
  }
  // The pages next to the one being read are looked at too, so turning to them never waits.
  const balloonsWanted = () => (guided && readableTarget()) || enlargeOn();
  function balloonsAhead(entry, index) {
    if (!entry || !balloonsWanted() || balloonFinds.has(balloonKey(index))) return;
    const mySession = serial;
    void entry.promise.then(candidate => { if (mySession === serial && balloonsWanted() && candidate?.decodedImage) return findBalloonsOn(index, candidate.decodedImage, { ahead: true }); }).catch(() => {});
  }
  // ---- Enlarge balloons: a tapped balloon comes out bigger (see balloon-zoom.js) ----
  const balloonZoom = createBalloonZoom({ parent: dialog, onTap: event => balloonLayerTap(event) });
  let shownDrawable = null;
  // The balloons of what is shown: the page, or two pages side by side (looked at together).
  const enlargeKey = () => !comic ? '' : spreadPages.length > 1 ? `${comic.id}|${spreadPages.join('+')}|${cropBordersOn() ? 'crop' : ''}` : balloonKey(currentPage);
  const shownBalloons = () => balloonFinds.get(enlargeKey())?.result || null;
  function findShownBalloons() {
    if (!enlargeOn() || !comic || currentPage < 0 || !shownDrawable) return null;
    return findBalloonsOn(currentPage, shownDrawable, spreadPages.length > 1 ? { key: enlargeKey() } : {});
  }
  // The balloon under a finger: within its box (and a little around it), the nearest one.
  function balloonAtPoint(clientX, clientY) {
    const found = shownBalloons();
    if (!found?.balloons?.length || !image.complete || !(image.naturalWidth > 0)) return null;
    const box = image.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return null;
    const x = (clientX - box.left) / box.width, y = (clientY - box.top) / box.height;
    let best = null, nearest = Infinity;
    for (const balloon of found.balloons) {
      const padY = balloon.letter * .7, padX = padY * box.height / box.width;
      if (x < balloon.x - padX || x > balloon.x + balloon.width + padX || y < balloon.y - padY || y > balloon.y + balloon.height + padY) continue;
      const distance = Math.hypot((x - balloon.text.x - balloon.text.width / 2) * box.width, (y - balloon.text.y - balloon.text.height / 2) * box.height);
      if (distance < nearest) { nearest = distance; best = balloon; }
    }
    return best;
  }
  // true: shown; 'busy': not now (the page is still turning or loading); false: it cannot be.
  function openEnlarged(balloon, { timer = 0, quiet = false } = {}) {
    if (!enlargeOn() || !book || currentPage < 0 || editing || popup) return false;
    if (loading || turning || pager || !image.complete || !(image.naturalWidth > 0)) return 'busy';
    hideTranslation();
    const style = getComputedStyle(stage), inset = edge => Math.max(0, parseFloat(style.getPropertyValue(`--reader-safe-${edge}`)) || 0);
    const viewport = { width: window.visualViewport?.width || window.innerWidth, height: window.visualViewport?.height || window.innerHeight, top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') };
    const calm = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    try {
      const shown = balloonZoom.open({ image, balloon, imageRect: image.getBoundingClientRect(), viewport, calm, timer, prepared: cutoutFor(balloon) });
      if (shown && !quiet) { try { navigator.vibrate?.(8); } catch { /* No vibration here. */ } }
      return shown;
    } catch (error) {
      try { window.dispatchEvent(new CustomEvent('cloudpanels-error', { detail: { where: 'enlarge-balloon', error } })); } catch { /* Nothing more to do. */ }
      return false;
    }
  }
  // A balloon's enlarged shape, worked out once on the page shown (the steps ask before it comes out).
  const cutouts = new WeakMap();
  function cutoutFor(balloon) {
    if (!balloon || !image.complete || !(image.naturalWidth > 0)) return null;
    const known = cutouts.get(balloon);
    if (known && known.src === image.currentSrc) return known.prepared;
    let prepared = null;
    try { prepared = prepareCutout(image, balloon); } catch { prepared = null; }
    cutouts.set(balloon, { src: image.currentSrc, prepared });
    return prepared;
  }
  // Whether the enlarged `shown` already holds `other` (joined balloons come out as one shape).
  function balloonCovers(shown, other) {
    const prepared = cutoutFor(shown), text = other?.text;
    if (!prepared?.cut?.mask || !text || shown === other) return false;
    const { cut, window: area, width, height } = prepared, pageWidth = image.naturalWidth, pageHeight = image.naturalHeight;
    // Its lettering's middle and corners (a little inside) all lie in the shape.
    return [[.5, .5], [.15, .2], [.85, .2], [.15, .8], [.85, .8]].every(([fx, fy]) => {
      const x = Math.floor(((text.x + text.width * fx) * pageWidth - area.x) * width / area.width), y = Math.floor(((text.y + text.height * fy) * pageHeight - area.y) * height / area.height);
      return x >= 0 && y >= 0 && x < width && y < height && cut.mask[y * width + x] > 128;
    });
  }
  // Switching it takes effect on the page being read.
  function applyEnlarge() { if (enlargeOn()) findShownBalloons(); else { balloonStepper.reset(); balloonZoom.close({ instant: true }); } }
  // ---- Quick menu (optional, off at first; see quick-menu.js) ----
  // A tap with two fingers at once on the page opens a menu of big buttons for the features
  // chosen in Reading appearance; each does just what its own button or switch does.
  const quickMenuOn = () => store.state.settings.readerQuickMenu === true;
  const quickLabels = () => language() === 'pt-BR'
    ? { title: 'Menu rápido', close: 'Fechar', on: 'Ligado', off: 'Desligado', empty: 'Nenhum botão escolhido. Escolha em Aparência de leitura.', setting: 'Toque com dois dedos', none: 'Desligado', opens: 'Abre o menu rápido',
      note: 'Um toque com dois dedos ao mesmo tempo, em qualquer lugar da página, abre um menu com botões grandes das funções que você mais usa. Desligado, dois dedos só dão zoom, como sempre.', choose: `Botões do menu rápido (até ${QUICK_MAX})`, immersive: 'Leitura sem distrações', fullscreen: 'Tela cheia' }
    : language() === 'es'
      ? { title: 'Menú rápido', close: 'Cerrar', on: 'Activado', off: 'Desactivado', empty: 'Ningún botón elegido. Elígelos en Apariencia de lectura.', setting: 'Toque con dos dedos', none: 'Desactivado', opens: 'Abre el menú rápido',
        note: 'Un toque con dos dedos a la vez, en cualquier parte de la página, abre un menú con botones grandes de las funciones que más usas. Desactivado, dos dedos solo hacen zoom, como siempre.', choose: `Botones del menú rápido (hasta ${QUICK_MAX})`, immersive: 'Lectura sin distracciones', fullscreen: 'Pantalla completa' }
      : { title: 'Quick menu', close: 'Close', on: 'On', off: 'Off', empty: 'No buttons chosen. Choose them in Reading appearance.', setting: 'Two-finger tap', none: 'Off', opens: 'Opens the quick menu',
        note: 'A tap with two fingers at once, anywhere on the page, opens a menu with big buttons for the features you use most. Off, two fingers only zoom, as always.', choose: `Buttons in the quick menu (up to ${QUICK_MAX})`, immersive: 'Immersive reading', fullscreen: 'Full screen' };
  // The name of each button (as its feature is called elsewhere in the reader).
  function quickNames() {
    const quick = quickLabels(), features = featureText(), guidedText = guidedLabels();
    return { guided: guidedText.button, enlarge: enlargeLabels().title, steps: stepLabels().title, listen: aloudLabels().title, navigator: features.navigate, options: guidedText.options,
      bookmarks: features.bookmarks, appearance: features.appearance, translate: translateLabels().title, immersive: quick.immersive, fullscreen: quick.fullscreen };
  }
  // A switch from the quick menu: as in Panel options, with a word of what changed.
  function quickSwitch(setting, value, apply, title) {
    try { store.setSettings({ [setting]: value }); checkSaved(); observePersistence(); }
    catch (error) { statusMessage(error?.message || text().storage, true); return; }
    apply(); showHint(`${title}: ${value ? quickLabels().on : quickLabels().off}`, 2400);
  }
  // Balloon by balloon from the quick menu: off, by tapping the corners, by itself, and off again
  // (it switches Enlarge balloons on with it).
  function quickSteps() {
    const steps = stepLabels(), next = { off: 'tap', tap: 'auto', auto: 'off' }[stepsMode()];
    try { store.setSettings({ readerBalloonSteps: next, ...(next !== 'off' && !enlargeOn() ? { readerEnlargeBalloons: true } : {}) }); checkSaved(); observePersistence(); }
    catch (error) { statusMessage(error?.message || text().storage, true); return; }
    balloonStepper.reset(); applyEnlarge();
    showHint(`${steps.title}: ${steps[stepsMode()]}`, 2400);
  }
  // What each button shows and does now (null: not available now, as Listen without Read aloud).
  function quickItems() {
    const names = quickNames(), quick = quickLabels(), steps = stepLabels(), state = on => on ? quick.on : quick.off;
    return {
      guided: { label: names.guided, state: state(guided), pressed: guided, run: () => buttons.guided.click() },
      enlarge: { label: names.enlarge, state: state(enlargeOn()), pressed: enlargeOn(), run: () => quickSwitch('readerEnlargeBalloons', !enlargeOn(), applyEnlarge, names.enlarge) },
      steps: { label: names.steps, state: steps[stepsMode()], pressed: stepsOn(), run: quickSteps },
      listen: readAloudEnabled() ? { label: listenButton.textContent.trim() || names.listen, run: () => listenButton.click() } : null,
      navigator: { label: names.navigator, run: () => featureButtons.navigate.click() },
      options: { label: names.options, run: () => choosePanelOptions() },
      bookmarks: { label: names.bookmarks, run: () => featureButtons.bookmarks.click() },
      appearance: { label: names.appearance, run: () => featureButtons.appearance.click() },
      translate: { label: names.translate, state: state(translateOn()), pressed: translateOn(), run: () => quickSwitch('readerTranslate', !translateOn(), applyTranslate, names.translate) },
      immersive: { label: names.immersive, state: state(immersive), pressed: immersive, run: () => immersiveButton.click() },
      fullscreen: fullscreenButton.hidden ? null : { label: names.fullscreen, run: () => fullscreenButton.click() },
    };
  }
  function openQuickMenu() {
    if (!book || currentPage < 0 || loading || editing || popup) return;
    // (Balloon by balloon going on by itself stops, as with a tap in the middle.)
    balloonStepper.stop();
    const quick = quickLabels(), items = quickItems(), chosen = quickActions(store.state.settings.readerQuickActions).filter(action => items[action]);
    const menu = makePopup(quick.title); menu.classList.add('reader-quick-menu'); menu._quick = true;
    popupHeading(menu, quick.title, chosen.length ? '' : quick.empty);
    const grid = document.createElement('div'); grid.className = 'reader-quick-grid'; menu.append(grid);
    for (const action of chosen) {
      const item = items[action], button = document.createElement('button');
      button.type = 'button'; button.className = 'button secondary reader-quick-action'; button.id = `reader-quick-action-${action}`;
      const name = document.createElement('span'); name.className = 'reader-quick-name'; name.textContent = item.label; button.append(name);
      if (item.state) { const now = document.createElement('span'); now.className = 'reader-quick-state'; now.textContent = item.state; button.append(now); }
      if (item.pressed !== undefined) button.setAttribute('aria-pressed', String(Boolean(item.pressed)));
      button.addEventListener('click', () => { hidePopup(); item.run(); });
      grid.append(button);
    }
    const footer = document.createElement('div'); footer.className = 'row reader-popup-footer'; menu.append(footer);
    popupButton(footer, quick.close, hidePopup).id = 'reader-quick-close';
    (grid.querySelector('button') || footer.querySelector('button'))?.focus({ preventScroll: true });
  }
  // ---- Balloon by balloon (optional, with Enlarge balloons; see balloon-steps.js) ----
  // The corners go from balloon to balloon in reading order, the page seen in between; or it goes on by itself.
  const stepsMode = () => { const mode = store.state.settings.readerBalloonSteps; return enlargeOn() && (mode === 'tap' || mode === 'auto') ? mode : 'off'; };
  const stepsOn = () => stepsMode() !== 'off';
  const stepLabels = () => language() === 'pt-BR'
    ? { title: 'Balão por balão', off: 'Desligado', tap: 'Tocando nos cantos', auto: 'Sozinho', pause: 'Pausa entre os balões', short: 'Curta', medium: 'Média', long: 'Longa', speed: 'Velocidade (sozinho)', slow: 'Devagar', normal: 'Normal', fast: 'Rápida',
      note: 'Balão por balão: o canto direito traz o próximo balão e o esquerdo, o anterior; a página aparece por um instante entre eles e, depois do último balão, a página vira. Sozinho: toque uma vez no canto direito e ele segue sem você, cada balão pelo tempo de leitura; toque no meio para parar.',
      running: 'Seguindo sozinho · toque no meio para parar', end: 'Fim do quadrinho', swipe: 'Deslize para virar a página' }
    : language() === 'es'
      ? { title: 'Globo a globo', off: 'Desactivado', tap: 'Tocando las esquinas', auto: 'Solo', pause: 'Pausa entre globos', short: 'Corta', medium: 'Media', long: 'Larga', speed: 'Velocidad (solo)', slow: 'Lenta', normal: 'Normal', fast: 'Rápida',
        note: 'Globo a globo: la esquina derecha trae el siguiente globo y la izquierda, el anterior; la página se ve un momento entre ellos y, tras el último globo, la página pasa. Solo: toca una vez la esquina derecha y sigue sin ti, cada globo por su tiempo de lectura; toca el centro para parar.',
        running: 'Siguiendo solo · toca el centro para parar', end: 'Fin del cómic', swipe: 'Desliza para pasar la página' }
      : { title: 'Balloon by balloon', off: 'Off', tap: 'Tap the corners', auto: 'By itself', pause: 'Pause between balloons', short: 'Short', medium: 'Medium', long: 'Long', speed: 'Speed (by itself)', slow: 'Slow', normal: 'Normal', fast: 'Fast',
        note: 'Balloon by balloon: the right corner brings out the next balloon, the left one the one before; the page shows for a moment in between, and after the last balloon the page turns. By itself: tap the right corner once and it goes on alone, each balloon for about its reading time; tap the middle to stop.',
        running: 'Going on by itself · tap the middle to stop', end: 'End of the comic', swipe: 'Swipe to turn the page' };
  let balloonTurning = false;
  // The panels a page's balloons are put in order by (page view): its saved ones, or found now (kept here, not saved).
  const orderPanelFinds = new Map();
  function orderPanelsSoon(wait = 1800) {
    if (!comic || currentPage < 0) return Promise.resolve([]);
    const saved = storedPanels();
    if (saved.length) return Promise.resolve(saved);
    const key = enlargeKey();
    if (!orderPanelFinds.has(key)) {
      const drawable = shownDrawable;
      if (!drawable) return Promise.resolve([]);
      orderPanelFinds.set(key, analyzePagePanels(drawable, { direction: rtl() ? 'rtl' : 'ltr', signal: sessionController?.signal })
        .then(result => result?.confidence === 'high' && result.panels?.length ? result.panels : []).catch(() => []));
      while (orderPanelFinds.size > 12) orderPanelFinds.delete(orderPanelFinds.keys().next().value);
    }
    return Promise.race([orderPanelFinds.get(key), new Promise(resolve => setTimeout(() => resolve([]), wait))]);
  }
  // The shown page's balloons, waiting a little for them when they are still being found.
  function shownBalloonsSoon(wait = 2500) {
    const known = shownBalloons();
    if (known) return Promise.resolve(known);
    const pending = findShownBalloons();
    if (!pending) return Promise.resolve(null);
    return Promise.race([pending.then(result => result || shownBalloons()), new Promise(resolve => setTimeout(() => resolve(shownBalloons()), wait))]);
  }
  // The balloons to go through: in Panel view those of the panel shown; two pages side by side one page after
  // the other; a page, panel by panel.
  // The shown page's brightness, at the size its balloons are looked for (to see panel borders and
  // gutters between balloons, see balloon-walls.js); kept for the last pages shown.
  const wallPictures = new Map();
  function shownPicture() {
    const key = enlargeKey(), known = wallPictures.get(key);
    if (known !== undefined) return known;
    let picture = null, canvas;
    try {
      const drawable = shownDrawable;
      if (drawable) {
        const size = balloonAnalysisSize(drawable.naturalWidth || drawable.width, drawable.naturalHeight || drawable.height);
        canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context) { context.imageSmoothingQuality = 'high'; context.drawImage(drawable, 0, 0, size.width, size.height); picture = lumaPicture({ ...size, data: context.getImageData(0, 0, size.width, size.height).data }); }
      }
    } catch { picture = null; } finally { if (canvas) canvas.width = canvas.height = 0; }
    wallPictures.set(key, picture);
    while (wallPictures.size > 2) wallPictures.delete(wallPictures.keys().next().value);
    return picture;
  }
  async function stepSequence() {
    const found = await shownBalloonsSoon();
    if (!found?.balloons?.length) return [];
    const direction = rtl() ? 'rtl' : 'ltr';
    if (guided) return overview || editing ? [] : balloonSequence(found.balloons, { panels: panels(), panel, direction });
    // Panels not known: a panel's border or gutter seen between two balloons keeps its balloons
    // together (the page is looked at for it only when it is needed).
    let picture;
    const apart = (a, b) => { if (picture === undefined) picture = shownPicture(); return Boolean(picture) && wallBetween(picture, a, b, { balloons: found.balloons }); };
    if (spreadPages.length > 1) return balloonSequence(found.balloons, { spread: true, direction, apart });
    return balloonSequence(found.balloons, { panels: await orderPanelsSoon(), direction, apart });
  }
  // After the last balloon: the next page (or panel), as a tap on the corner always did.
  async function stepTurn(delta, auto) {
    if (!book || currentPage < 0) return false;
    if (!auto && !turnBy().tap) return false;
    if (delta > 0 && auto && aloudAtEnd()) return false;
    if (delta < 0 && currentPage <= 0 && (!guided || (panel <= 0 && !overview))) return false;
    balloonTurning = true;
    try { await move(delta); } finally { balloonTurning = false; }
    return true;
  }
  const balloonStepper = createBalloonStepper({
    place: () => !comic || currentPage < 0 ? '' : `${enlargeKey()}|${guided ? (overview ? 'whole' : `panel ${panel}`) : 'page'}`,
    sequence: stepSequence,
    open: (balloon, { timer }) => { if (timer) keepAwake.activity(); return openEnlarged(balloon, { timer, quiet: Boolean(timer) }); },
    close: () => balloonZoom.close(),
    isOpen: () => balloonZoom.isOpen,
    turn: stepTurn,
    pause: () => stepPause(store.state.settings.readerBalloonPause),
    readFor: balloon => readingTime(balloon, store.state.settings.readerBalloonSpeed),
    covers: balloonCovers,
    onState: state => {
      const words = stepLabels();
      if (state === 'running') showHint(words.running, 2800);
      else if (state === 'end') showHint(words.end, 2600);
      else if (state === 'edge' && !turnBy().tap) showHint(words.swipe, 2200);
    },
  });
  // A corner: the next balloon (by itself: starts it going), or the one before.
  function stepBy(side) {
    if (side > 0 && stepsMode() === 'auto' && !balloonStepper.running) void balloonStepper.start();
    else void balloonStepper.step(side);
  }
  // A touch on the enlarged balloon: a corner goes on; the middle puts it back (and stops it going by itself).
  function balloonLayerTap(event) {
    if (!stepsOn()) return false;
    const box = stage.getBoundingClientRect(), x = box.width > 0 ? (event.clientX - box.left) / box.width : .5;
    if (x < .25 || x > .75) { stepBy(x > .75 ? 1 : -1); return true; }
    balloonStepper.stop(); return false;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) balloonStepper.stop(); });
  // A short wait for the shown page's balloons, so its steps are right from its first panel.
  async function balloonsSoon(index, drawable, wait = 700) {
    if (!readableTarget() || balloonsOf(index)) return;
    const finding = findBalloonsOn(index, drawable);
    await Promise.race([finding, new Promise(resolve => setTimeout(resolve, wait))]);
  }
  // Choosing a size (or Off) takes effect on the page being read.
  function applyReadable(before, beforeSteps) {
    if (!book || currentPage < 0 || loading || editing || !guided) { updateControls(); return; }
    if (readableTarget()) void findBalloonsOn(currentPage, image);
    stepsVersion++; keepPlace(before, beforeSteps); laidSteps = stepsKey(panels()); dotsAt = ''; layoutPage({ smooth: true }); persist(); updateControls(); normalStatus();
  }
  // Read aloud (optional, off unless switched on in Panel options).
  const aloudLabels = () => language() === 'pt-BR'
    ? { title: 'Leitura em voz alta', on: 'Ligada', off: 'Desligada', note: 'Lê os balões em voz alta com a voz deste aparelho e passa sozinha para o próximo quadro. A IA do assistente lê cada página uma vez (alguns centavos por página, na sua chave) e guarda neste aparelho. Desligada, nada muda.', listen: 'Ouvir', pause: 'Pausar', ready: 'Toque em Ouvir para começar', preparing: 'Lendo os balões desta página…', noKey: 'A leitura em voz alta usa a chave da IA do assistente. Adicione sua chave no Assistente primeiro.', noVoice: 'Este aparelho não consegue ler em voz alta.', finished: 'Leitura em voz alta terminada.', waiting: 'Sem conexão. Esperando a internet voltar para continuar…', connectionLost: 'A leitura parou: a internet não voltou. Toque em Ouvir para tentar de novo.' }
    : language() === 'es'
      ? { title: 'Lectura en voz alta', on: 'Activada', off: 'Desactivada', note: 'Lee los globos en voz alta con la voz de este dispositivo y pasa sola a la siguiente viñeta. La IA del asistente lee cada página una vez (unos céntimos por página, con tu clave) y la guarda en este dispositivo. Desactivada, nada cambia.', listen: 'Escuchar', pause: 'Pausa', ready: 'Toca Escuchar para empezar', preparing: 'Leyendo los globos de esta página…', noKey: 'La lectura en voz alta usa la clave de IA del asistente. Añade tu clave en el Asistente primero.', noVoice: 'Este dispositivo no puede leer en voz alta.', finished: 'Lectura en voz alta terminada.', waiting: 'Sin conexión. Esperando a que vuelva internet para seguir…', connectionLost: 'La lectura se detuvo: internet no volvió. Toca Escuchar para intentarlo de nuevo.' }
      : { title: 'Read aloud', on: 'On', off: 'Off', note: 'Reads the balloons out loud with this device’s voice and moves on to the next panel by itself. The assistant’s AI reads each page once (a few cents per page, with your key) and keeps it on this device. Off, nothing changes.', listen: 'Listen', pause: 'Pause', ready: 'Tap Listen to start', preparing: 'Reading this page’s balloons…', noKey: 'Read aloud uses the assistant’s AI key. Add your key in Assistant first.', noVoice: 'This device can’t read aloud.', finished: 'Read aloud finished.', waiting: 'No connection. Waiting for the internet to come back to go on…', connectionLost: 'Read aloud stopped: the internet did not come back. Tap Listen to try again.' };
  const readAloudEnabled = () => store.state.settings.readerReadAloud === true;
  // Read aloud extras (optional, each off unless switched on in Panel options).
  const naturalOn = () => store.state.settings.readerNaturalVoice === true;
  const musicOn = () => store.state.settings.readerMusic === true;
  const effectsOn = () => store.state.settings.readerSoundEffects === true;
  const voiceSpeed = () => { const value = Number(store.state.settings.readerVoiceSpeed); return value >= .75 && value <= 1.5 ? value : 1; };
  // Listening without looking (optional, off at first): reading goes on with
  // the screen off (Android), and the narrator says what each panel shows then
  // (or always, with "Describe scenes with the screen on").
  const screenOffOn = () => store.state.settings.readerScreenOff === true;
  const describeOn = () => store.state.settings.readerDescribe === true;
  const screenOffActive = () => readAloudEnabled() && screenOffOn() && backgroundListeningSupported();
  const wantScenes = () => readAloudEnabled() && (describeOn() || screenOffActive());
  const screenHidden = () => document.visibilityState === 'hidden';
  const describingNow = () => describeOn() || (screenOffActive() && screenHidden());
  // Enlarge balloons (optional, off at first): tap a balloon to see it bigger.
  const enlargeOn = () => store.state.settings.readerEnlargeBalloons === true;
  const enlargeLabels = () => language() === 'pt-BR'
    ? { title: 'Ampliar balões', on: 'Ligado', off: 'Desligado', note: 'Toque num balão para vê-lo maior, recortado da página; toque de novo para devolvê-lo. Funciona no aparelho, sem internet. Desligado, nada muda.' }
    : language() === 'es'
      ? { title: 'Ampliar globos', on: 'Activado', off: 'Desactivado', note: 'Toca un globo para verlo más grande, recortado de la página; toca de nuevo para devolverlo. Funciona en el dispositivo, sin internet. Desactivado, nada cambia.' }
      : { title: 'Enlarge balloons', on: 'On', off: 'Off', note: 'Tap a balloon to see it bigger, cut out of the page; tap again to put it back. Works on this device, without internet. Off, nothing changes.' };
  // Balloon translator (optional, off at first): press and hold a balloon.
  const translateOn = () => store.state.settings.readerTranslate === true;
  // Who is this? (optional, off at first): the same press and hold also shows the names in the balloon.
  const whoOn = () => store.state.settings.readerWho === true, holdOn = () => translateOn() || whoOn();
  const whoWords = () => WHO_WORDS[language()] || WHO_WORDS.en;
  const translateTo = () => {
    const chosen = store.state.settings.readerTranslateTo;
    if (TRANSLATE_NAMES[chosen]) return chosen;
    const device = String(navigator.language || '').toLowerCase();
    return device.startsWith('pt') ? 'pt-BR' : device.startsWith('es') ? 'es' : 'en';
  };
  // The language of a name's card: the app's, unless another is chosen for it (the translator's is apart).
  const whoInto = () => { const chosen = store.state.settings.readerWhoLanguage; return TRANSLATE_NAMES[chosen] ? chosen : TRANSLATE_NAMES[language()] ? language() : 'en'; };
  const translateLabels = () => language() === 'pt-BR'
    ? { title: 'Traduzir balões', note: 'Segure o dedo em um balão para ver a tradução (com o texto original). Usa a IA do assistente, com a sua chave: quase nada se a página já foi lida em voz alta; senão, cerca de 1 centavo de dólar por página, uma vez só (fica guardado neste aparelho).', into: 'Traduzir para', working: 'Traduzindo…', none: 'Nenhum balão aqui. Segure o dedo em cima de um balão.', failed: why => `Não deu para traduzir agora.${why ? ' ' + why : ''}`, noKey: 'O tradutor usa a chave da IA do assistente. Adicione sua chave no Assistente primeiro.' }
    : language() === 'es'
      ? { title: 'Traducir globos', note: 'Mantén el dedo sobre un globo para ver la traducción (con el texto original). Usa la IA del asistente, con tu clave: casi nada si la página ya se leyó en voz alta; si no, cerca de 1 centavo de dólar por página, una sola vez (se guarda en este dispositivo).', into: 'Traducir a', working: 'Traduciendo…', none: 'No hay un globo aquí. Mantén el dedo sobre un globo.', failed: why => `No se pudo traducir ahora.${why ? ' ' + why : ''}`, noKey: 'El traductor usa la clave de IA del asistente. Añade tu clave en el Asistente primero.' }
      : { title: 'Translate balloons', note: 'Press and hold a balloon to see it translated (with the original). Uses the assistant’s AI with your key: almost nothing if the page was read aloud; otherwise about 1 cent per page, once (kept on this device).', into: 'Translate into', working: 'Translating…', none: 'No balloon here. Press and hold on a balloon.', failed: why => `Could not translate right now.${why ? ' ' + why : ''}`, noKey: 'The translator uses the assistant’s AI key. Add your key in Assistant first.' };
  const TRANSLATE_CHOICES = [['pt-BR', 'Português (Brasil)'], ['es', 'Español'], ['en', 'English']];
  // Lock screen while listening (the padlock next to Listen).
  const lockLabels = () => language() === 'pt-BR'
    ? { lock: 'Bloquear', aria: 'Bloquear a tela e continuar ouvindo', hint: 'Segure o dedo na tela por 2 segundos para desbloquear', listening: 'Lendo em voz alta', paused: 'Pausado', note: 'O cadeado ao lado de Ouvir bloqueia a tela: a leitura continua com a tela ligada, mas preta, e os toques não fazem nada (dá para pôr o celular no bolso). Segure o dedo na tela por 2 segundos para desbloquear. Não aperte o botão de ligar.' }
    : language() === 'es'
      ? { lock: 'Bloquear', aria: 'Bloquear la pantalla y seguir escuchando', hint: 'Mantén el dedo en la pantalla 2 segundos para desbloquear', listening: 'Leyendo en voz alta', paused: 'En pausa', note: 'El candado junto a Escuchar bloquea la pantalla: la lectura sigue con la pantalla encendida pero negra, y los toques no hacen nada (el teléfono puede ir en el bolsillo). Mantén el dedo 2 segundos para desbloquear. No pulses el botón de encendido.' }
      : { lock: 'Lock', aria: 'Lock the screen and keep listening', hint: 'Hold a finger on the screen for 2 seconds to unlock', listening: 'Reading aloud', paused: 'Paused', note: 'The padlock next to Listen locks the screen: reading goes on with the screen on but black, and touches do nothing (the phone can go in a pocket). Hold a finger on the screen for 2 seconds to unlock. Do not press the power button.' };
  const speedText = value => `${String(Math.round(value * 100) / 100).replace('.', language() === 'en' ? '.' : ',')}×`;
  const extrasLabels = () => {
    const mb = Math.round(TTS_BYTES / 1e6);
    return language() === 'pt-BR'
      ? { voices: 'Vozes naturais (inglês)', voicesNote: `Vozes de IA grátis, feitas neste aparelho, para quadrinhos em inglês: homens, mulheres e o narrador têm cada um a sua voz. Baixa cerca de ${mb} MB uma vez só (melhor no Wi‑Fi). Outros idiomas continuam com a voz do aparelho.`, music: 'Música de fundo', musicNote: 'Música que acompanha o clima de cada página (calma, tensa, ação…), feita neste aparelho. Grátis.', effects: 'Efeitos sonoros', effectsNote: 'Toca os sons escritos na página (BOOM, socos, tiros…) e o som do lugar (chuva, vento, cidade). Grátis.', downloading: n => `Preparando as vozes naturais… ${n}%`, preparingVoices: 'Preparando as vozes naturais…', voicesReady: 'Vozes naturais prontas.', voicesFailed: why => `As vozes naturais não iniciaram neste aparelho.${why ? ' ' + why : ''} Usando a voz do aparelho.`, onlyEnglish: 'As vozes naturais são para quadrinhos em inglês. Esta página usa a voz do aparelho.', statusIdle: 'Situação: ainda não baixadas.', statusLoading: n => `Situação: baixando… ${n}%`, statusPreparing: 'Situação: preparando…', statusReady: 'Situação: prontas.', statusFailed: why => `Situação: não iniciaram. ${why}`, test: 'Testar voz', speed: 'Velocidade da voz', speedNote: 'Vale para todas as vozes que leem os balões. 1× é a velocidade normal.', screenOff: 'Continuar lendo com a tela apagada', screenOffNote: 'Bloqueie o celular e a leitura continua página após página, como um podcast, e o narrador conta o que aparece em cada quadro. Pause ou mude de página pela tela de bloqueio. Melhor com as vozes naturais (a voz do aparelho pode parar quando a tela apaga). A IA escreve as descrições: cerca de 25% a mais por página, e as páginas que ela já leu são lidas mais uma vez.', describe: 'Descrever as cenas com a tela acesa', describeNote: 'O narrador também conta o que aparece em cada quadro enquanto você olha. A IA escreve as descrições: cerca de 25% a mais por página.', mediaPage: (n, total) => `Página ${n} de ${total}` }
      : language() === 'es'
        ? { voices: 'Voces naturales (inglés)', voicesNote: `Voces de IA gratis, hechas en este dispositivo, para cómics en inglés: hombres, mujeres y el narrador tienen cada uno su voz. Descarga unos ${mb} MB una sola vez (mejor con Wi‑Fi). Otros idiomas siguen con la voz del dispositivo.`, music: 'Música de fondo', musicNote: 'Música que sigue el ambiente de cada página (calma, tensión, acción…), hecha en este dispositivo. Gratis.', effects: 'Efectos de sonido', effectsNote: 'Reproduce los sonidos escritos en la página (BOOM, golpes, disparos…) y el sonido del lugar (lluvia, viento, ciudad). Gratis.', downloading: n => `Preparando las voces naturales… ${n}%`, preparingVoices: 'Preparando las voces naturales…', voicesReady: 'Voces naturales listas.', voicesFailed: why => `Las voces naturales no iniciaron en este dispositivo.${why ? ' ' + why : ''} Usando la voz del dispositivo.`, onlyEnglish: 'Las voces naturales son para cómics en inglés. Esta página usa la voz del dispositivo.', statusIdle: 'Estado: aún no descargadas.', statusLoading: n => `Estado: descargando… ${n}%`, statusPreparing: 'Estado: preparando…', statusReady: 'Estado: listas.', statusFailed: why => `Estado: no iniciaron. ${why}`, test: 'Probar voz', speed: 'Velocidad de la voz', speedNote: 'Vale para todas las voces que leen los globos. 1× es la velocidad normal.', screenOff: 'Seguir leyendo con la pantalla apagada', screenOffNote: 'Bloquea el teléfono y la lectura sigue página tras página, como un pódcast, y el narrador cuenta lo que muestra cada viñeta. Pausa o cambia de página desde la pantalla de bloqueo. Mejor con las voces naturales (la voz del dispositivo puede detenerse al apagarse la pantalla). La IA escribe las descripciones: cerca de un 25% más por página, y las páginas que ya leyó se leen una vez más.', describe: 'Describir las escenas con la pantalla encendida', describeNote: 'El narrador también cuenta lo que muestra cada viñeta mientras la miras. La IA escribe las descripciones: cerca de un 25% más por página.', mediaPage: (n, total) => `Página ${n} de ${total}` }
        : { voices: 'Natural voices (English)', voicesNote: `Free AI voices made on this device for English comics: men, women and the narrator each get their own voice. Downloads about ${mb} MB once (Wi‑Fi is best). Other languages keep the device voice.`, music: 'Background music', musicNote: 'Music that follows the mood of each page (calm, tense, action…), made on this device. Free.', effects: 'Sound effects', effectsNote: 'Plays the sounds written on the page (BOOM, punches, shots…) and the sound of the place (rain, wind, city). Free.', downloading: n => `Getting the natural voices ready… ${n}%`, preparingVoices: 'Getting the natural voices ready…', voicesReady: 'Natural voices ready.', voicesFailed: why => `The natural voices could not start on this device.${why ? ' ' + why : ''} Using the device voice.`, onlyEnglish: 'Natural voices are for English comics. This page uses the device voice.', statusIdle: 'Status: not downloaded yet.', statusLoading: n => `Status: downloading… ${n}%`, statusPreparing: 'Status: getting ready…', statusReady: 'Status: ready.', statusFailed: why => `Status: could not start. ${why}`, test: 'Test voice', speed: 'Voice speed', speedNote: 'For every voice that reads the balloons. 1× is the normal speed.', screenOff: 'Keep reading with the screen off', screenOffNote: 'Lock the phone and the reading goes on page after page, like a podcast, and the narrator says what each panel shows. Pause or change page from the lock screen. Best with the natural voices (the device voice may stop when the screen turns off). The AI writes the descriptions: about 25% more per page, and pages it already read are read once more.', describe: 'Describe scenes with the screen on', describeNote: 'The narrator also says what each panel shows while you look at it. The AI writes the descriptions: about 25% more per page.', mediaPage: (n, total) => `Page ${n} of ${total}` };
  };
  const fullscreenSupported = () => (document.fullscreenEnabled !== false && typeof fullscreenTarget.requestFullscreen === 'function') || (document.webkitFullscreenEnabled !== false && typeof fullscreenTarget.webkitRequestFullscreen === 'function');

  function translatedControl(button, label) {
    const span = button.querySelector('span');
    if (span) span.textContent = label; else if (!button.querySelector('svg')) button.textContent = label;
  }
  function localize() {
    const t = text();
    buttons.close.setAttribute('aria-label', t.close); translatedControl(buttons.close, t.library);
    dialog.querySelector('.reader-eyebrow').textContent = t.now;
    buttons.prev.setAttribute('aria-label', t.previous); buttons.next.setAttribute('aria-label', t.next);
    input.setAttribute('aria-label', t.page);
    translatedControl(buttons.fit, t.fit); buttons['zoom-in'].setAttribute('aria-label', t.zoomIn); buttons['zoom-out'].setAttribute('aria-label', t.zoomOut);
    translatedControl(buttons.guided, guidedLabels().button); buttons['edit-panels'].setAttribute('aria-label', guidedLabels().options);
    for (const name of ['prev', 'next']) buttons[name].querySelector('svg')?.style.setProperty('transform', rtl() ? 'rotate(180deg)' : 'none');
    const labels = language() === 'pt-BR' ? ['Leitura sem distrações', 'Tela cheia', 'Mostrar controles'] : language() === 'es' ? ['Lectura sin distracciones', 'Pantalla completa', 'Mostrar controles'] : ['Immersive reading', 'Full screen', 'Show controls'];
    immersiveButton.textContent = labels[0]; fullscreenButton.textContent = labels[1]; restoreButton.textContent = `☰ ${labels[2]}`;
    restoreButton.setAttribute('aria-label', labels[2]); fullscreenButton.hidden = !fullscreenSupported();
    translatedControl(buttons.fit, modeLabels().title); fillButton.textContent = modeLabels().fill; fillButton.title = modeLabels().note;
    panButton.textContent = panLabels().move; resumeButton.textContent = panLabels().resume;
    for (const [name, button] of Object.entries(featureButtons)) button.textContent = featureText()[name];
    applyAppearance(); syncQuickNavigation(); syncListenButtons();
  }
  const ERROR_PT = {
    'The cloud returned an incomplete page. Please try again.': 'A nuvem enviou uma página incompleta. Tente novamente.',
    'This comic archive could not be opened. It may be damaged or use an unsupported format.': 'Não foi possível abrir este quadrinho. O arquivo pode estar danificado ou usar um formato não suportado.',
    'This comic is over 300 MB and packed in a way that can only be opened whole, which is too big for this device. Saving it as CBZ (or a normal, non-solid CBR) lets it open page by page.': 'Este quadrinho tem mais de 300 MB e foi compactado de um jeito que só abre inteiro, grande demais para este aparelho. Em CBZ (ou CBR normal, não sólido) ele abre página por página.',
    'No JPEG, PNG or WebP comic pages were found in this archive.': 'Nenhuma página JPEG, PNG ou WebP foi encontrada neste arquivo.',
    'Password-protected comics are not supported.': 'Quadrinhos protegidos por senha não são suportados.',
    'Password-protected ZIP comics are not supported.': 'Quadrinhos protegidos por senha não são suportados.',
    'This file is not a recognizable comic archive.': 'Este arquivo não parece ser um quadrinho válido.',
    'This page image exceeds the 24-megapixel browser reading limit.': 'Esta página é grande demais para abrir neste aparelho (limite de 24 megapixels).',
    'This page exceeds the 48 MB reading limit.': 'Esta página passa do limite de 48 MB.',
    'This comic file is empty.': 'Este arquivo está vazio.',
    'This PDF could not be opened. It may be damaged or unsupported.': 'Não foi possível abrir este PDF. Ele pode estar danificado.',
    'PDFs larger than 128 MB are not supported on this device. CBZ comics can be read page by page from the cloud.': 'PDFs com mais de 128 MB não abrem neste aparelho. Quadrinhos CBZ podem ser lidos página por página da nuvem.',
    'Animated image pages are not supported.': 'Páginas animadas não são suportadas.',
  };
  const localError = message => language() === 'pt-BR' && ERROR_PT[message] ? ERROR_PT[message] : message;
  function statusMessage(message = '', isError = false, retry) {
    if (isError) message = localError(message);
    lastStatus = message; errorStatus = isError; retryPage = retry;
    status.replaceChildren(document.createTextNode([message, storageWarning].filter(Boolean).join('\n')));
    status.style.color = isError || storageWarning ? 'var(--red, #ff919d)' : '';
    dialog.classList.toggle('reader-error', Boolean(isError || storageWarning));
    if (retry) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'text-button'; button.textContent = text().retry;
      button.style.marginLeft = '10px'; button.addEventListener('click', retry); status.append(button);
    }
  }
  function normalStatus() {
    if (!book || currentPage < 0) return;
    const rects = panels(), t = text();
    const fallback = guided && guidedFallbackPage === currentPage;
    statusMessage(`${t.pageOf(currentPage + 1, book.pageCount)}${guided && rects.length ? ` · ${overview ? turnLabels().overview : stepText(rects)}` : ''}${fallback ? ` · ${rects.length ? plusLabels().partsHint : guidedLabels().fallback}` : storageWarning ? '' : ` · ${t.readHint}`}`);
    if (fallback) {
      const identity = `${serial}:${currentPage}`;
      for (const [label, action] of [[guidedLabels().edit, startEditing], [guidedLabels().retry, () => enableGuided({ force: true })]]) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'text-button'; button.textContent = label; button.style.marginLeft = '10px';
        button.addEventListener('click', () => { if (`${serial}:${currentPage}` === identity) action(); }); status.append(button);
      }
    }
  }
  function checkSaved() {
    storageWarning = store.lastError ? text().storage : '';
    return !storageWarning;
  }
  // Saving the reading position writes the whole library, which takes a
  // moment on an iPad with a big library. It waits until the reader is at rest
  // (a little after the last touch or page turn, never during a swipe, scroll
  // or animation), so it never interrupts the finger. Closing the comic or
  // leaving the app still saves at once.
  const SAVE_AT_REST_MS = 1500;
  let persistencePending;
  function postponePersistence() {
    if (!persistenceTimer || !persistencePending) return;
    clearTimeout(persistenceTimer); persistenceTimer = setTimeout(persistencePending, SAVE_AT_REST_MS);
  }
  function observePersistence({ immediate = false } = {}) {
    clearTimeout(persistenceTimer); persistenceTimer = undefined; persistencePending = undefined;
    if (typeof store.flush !== 'function') return;
    const mySession = serial, generation = ++persistenceGeneration;
    const flush = () => {
      persistenceTimer = undefined;
      let saving;
      try { saving = store.flush(); } catch (error) { saving = Promise.reject(error); }
      void Promise.resolve(saving).then(saved => {
        if (serial !== mySession || generation !== persistenceGeneration || !comic) return;
        const hadWarning = storageWarning;
        checkSaved();
        if (!saved) storageWarning = text().storage;
        if (storageWarning) statusMessage(lastStatus.replace(` · ${text().readHint}`, ''), errorStatus, retryPage);
        else if (hadWarning) { if (editing) statusMessage(text().drawHint); else normalStatus(); }
      }).catch(() => {
        if (serial !== mySession || generation !== persistenceGeneration || !comic) return;
        storageWarning = text().storage;
        statusMessage(lastStatus.replace(` · ${text().readHint}`, ''), true, retryPage);
      });
    };
    // A later save replaces this trailing observation.
    const flushAtRest = () => {
      persistenceTimer = undefined;
      if (serial !== mySession || generation !== persistenceGeneration) return;
      if (gesture || pinch || pager || motion || turning || loading || cameraFrame || activePointers.size) { persistenceTimer = setTimeout(flushAtRest, SAVE_AT_REST_MS); return; }
      persistencePending = undefined; flush();
    };
    if (immediate || document.hidden) flush(); else { persistencePending = flushAtRest; persistenceTimer = setTimeout(flushAtRest, SAVE_AT_REST_MS); }
  }
  function persist(finished = false, { observe = true } = {}) {
    // Decoded image presentation can precede local panel analysis. Preserve the
    // last committed page/panel if closing or hiding the app during that gap.
    if (!comic || !book || currentPage < 0 || loading || analysisPending || !positionCommitted) return true;
    try {
      const previous = store.state.progress[comic.id];
      store.setProgress(comic.id, { page: currentPage, panel: guided ? basePanel() : 0, overview: Boolean(guided && overview), pageCount: book.pageCount,
        status: finished || previous?.status === 'finished' ? 'finished' : 'reading' });
      checkSaved(); if (observe) observePersistence(); notify();
      return !storageWarning;
    } catch { storageWarning = text().storage; return false; }
  }
  function syncQuickNavigation() {
    navigationTimer.update({ available: Boolean(immersive && book && currentPage >= 0 && !editing && !popup && !panMode), seconds: navigationSeconds() });
    const t = text(); quickNavigation.setAttribute('aria-label', t.navigation);
    quickNavigation.classList.toggle('reader-quick-rtl', rtl());
    for (const [name, label] of [['prev', t.previousShort], ['next', t.nextShort]]) {
      quickButtons[name].disabled = buttons[name].disabled;
      quickButtons[name].querySelector('.reader-quick-label').textContent = label;
      quickButtons[name].setAttribute('aria-label', name === 'prev' ? t.previous : t.next);
      quickButtons[name].querySelector('svg')?.style.setProperty('transform', rtl() ? 'rotate(180deg)' : 'none');
    }
    quickPage.textContent = `${t.page} ${Math.max(0, currentPage) + 1} / ${book?.pageCount || '—'}`;
    const rects = guided && !analysisPending && positionCommitted ? panels() : [];
    quickPanel.hidden = !rects.length;
    quickPanel.textContent = rects.length ? overview ? turnLabels().overview : stepText(rects) : '';
  }
  function updateControls() {
    dialog.classList.toggle('reader-overlay-controls', !editing);
    dialog.classList.toggle('reader-guided', guided && !editing);
    dialog.classList.toggle('reader-guided-plus', guided && !editing && guidedPlus());
    const ready = Boolean(book && currentPage >= 0), blocked = loading || turning || editing || !ready;
    // At the very start: the first panel, or (a page read in parts) its whole page.
    const atStart = partsPage() ? overview : panel === 0 && !overview;
    buttons.prev.disabled = blocked || (currentPage === 0 && (!guided || atStart));
    // Keep Next enabled on the last page: it offers an explicit finish action.
    buttons.next.disabled = blocked;
    buttons.finish.disabled = blocked || analysisPending || !positionCommitted;
    for (const name of ['zoom-out', 'fit', 'zoom-in', 'guided', 'edit-panels']) buttons[name].disabled = blocked;
    input.disabled = blocked; input.max = String(book?.pageCount || 1);
    input.value = String(Math.max(0, currentPage) + 1); total.textContent = String(book?.pageCount || '—');
    buttons.guided.setAttribute('aria-pressed', String(guided));
    buttons['edit-panels'].setAttribute('aria-pressed', String(editing));
    const finished = comic && store.state.progress[comic.id]?.status === 'finished';
    translatedControl(buttons.finish, finished ? text().marked : text().markRead);
    buttons.finish.setAttribute('aria-pressed', String(Boolean(finished)));
    dialog.classList.toggle('reader-loading', loading);
    immersiveButton.disabled = !ready || loading; immersiveButton.setAttribute('aria-pressed', String(immersive));
    fillButton.disabled = blocked; fillButton.setAttribute('aria-pressed', String(fitMode() === 'fill'));
    for (const [name, button] of Object.entries(featureButtons)) button.disabled = name === 'appearance' ? !ready || editing || loading || turning : blocked || analysisPending || !positionCommitted;
    panButton.disabled = blocked || guided; panButton.setAttribute('aria-pressed', String(panMode));
    panButton.textContent = panMode ? panLabels().resume : panLabels().move; resumeButton.textContent = panLabels().resume; resumeButton.hidden = !panMode;
    dialog.classList.toggle('reader-panning', panMode);
    dialog.classList.toggle('reader-fit-fill', fitMode() === 'fill' && !editing && !guided);
    dialog.classList.toggle('reader-fit-screen', fitMode() === 'screen' && !editing && !guided);
    syncGestureMode(); syncQuickNavigation(); syncListenButtons(); syncTip();
    if (!navigationSessionShown && ready && !loading && !analysisPending && positionCommitted) {
      navigationSessionShown = true; navigationTimer.reveal();
    }
  }
  function availableSize() {
    const style = getComputedStyle(stage);
    return { width: Math.max(1, stage.clientWidth - parseFloat(style.paddingLeft || 0) - parseFloat(style.paddingRight || 0)),
      height: Math.max(1, stage.clientHeight - parseFloat(style.paddingTop || 0) - parseFloat(style.paddingBottom || 0)) };
  }
  function fitWidth() {
    const available = availableSize();
    return imageWidth && imageHeight ? wholePageFit({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height }).width : available.width;
  }
  function setPageWidth(width, { availableHeight, syncGestures = true } = {}) {
    if (!imageWidth || !imageHeight) return;
    // Never round a fractional fit upwards: one extra pixel on a tall portrait
    // page can crop the bottom or introduce an unnecessary scroll bar.
    pageWidth = Math.max(1, width); wrap.style.width = `${pageWidth}px`;
    wrap.style.minHeight = `${pageWidth * imageHeight / imageWidth}px`;
    const remaining = (availableHeight ?? availableSize().height) - pageWidth * imageHeight / imageWidth;
    wrap.style.marginTop = `${Math.max(0, remaining / 2)}px`;
    if (syncGestures) syncGestureMode();
  }
  // A page the device takes longer to get on screen: a double page (wider than tall, shown at the
  // screen's height), many pixels drawn, or a high-resolution image.
  function largeShown() {
    if (!imageWidth || !imageHeight) return false;
    const ratio = window.devicePixelRatio || 1, drawn = pageWidth * (pageWidth * imageHeight / imageWidth) * ratio * ratio;
    return imageWidth > imageHeight * 1.15 || drawn > 6_000_000 || imageWidth * imageHeight > 8_000_000;
  }
  // In Panel view, a whole page (no recognised panels, or the overview after
  // the last panel) fills the screen width when the iPad is in landscape,
  // instead of leaving wide empty bars at the sides. The page then scrolls.
  function guidedWholeFills() {
    if (!guided || editing || !imageWidth || !imageHeight) return false;
    if (panelMode() && !overview && panels()[panel]) return false;
    const available = availableSize();
    if (available.width <= available.height) return false;
    return wholePageFit({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height }).width < available.width * .92;
  }
  function guidedFitMode() { return guidedWholeFills() ? 'width' : 'whole'; }
  // A double page with the iPad upright fills the screen's height and slides
  // sideways (see slideFitMode), unless turned off in Page fit.
  const slideWideEnabled = () => store.state.settings.readerSlideWide !== false;
  function layoutMode(width = imageWidth, height = imageHeight) {
    if (editing) return 'whole';
    if (guided) return guidedFitMode();
    const available = availableSize();
    return slideFitMode({ mode: fitMode(), imageWidth: width, imageHeight: height, availableWidth: available.width, availableHeight: available.height, slideWide: slideWideEnabled() });
  }
  // The page reaches past the sides of the screen at its normal size (a double
  // page upright, or Fill screen on a phone): sideways drags slide across it,
  // and past its edge the same drag pulls the neighbouring page in.
  function slideable() {
    if (!book || currentPage < 0 || guided || editing || panMode || !imageWidth || !imageHeight || isZoomed()) return false;
    return scrollLimits().maxLeft > slideThreshold(availableSize().width);
  }
  // Two-page spread: in landscape, with Whole page fit and outside Panel view,
  // facing pages are shown side by side like an open comic. The cover is alone.
  const spreadEnabled = () => store.state.settings.readerSpread !== false;
  function spreadActive() {
    if (!spreadEnabled() || guided || editing || !book || book.pageCount < 3 || fitMode() !== 'whole') return false;
    const width = stage.clientWidth || window.innerWidth, height = stage.clientHeight || window.innerHeight;
    return width > height * 1.1;
  }
  async function composeSpread(first, second, signal) {
    const left = rtl() ? second : first, right = rtl() ? first : second;
    const height = Math.min(Math.max(left.height, right.height), 3000);
    const lw = Math.round(left.width * height / left.height), rw = Math.round(right.width * height / right.height);
    const scale = Math.min(1, Math.sqrt(14_000_000 / ((lw + rw) * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((lw + rw) * scale)); canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error(text().pageFailed);
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(left.decodedImage, 0, 0, Math.round(lw * scale), canvas.height);
    context.drawImage(right.decodedImage, Math.round(lw * scale), 0, canvas.width - Math.round(lw * scale), canvas.height);
    signal.throwIfAborted();
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error(text().pageFailed)), 'image/jpeg', .92));
    canvas.width = 0; canvas.height = 0;
    return blob;
  }
  function baselineWidth() {
    const available = availableSize(), rect = guided && panelMode() && !editing && !overview ? panels()[panel] : undefined;
    if (rect) return guidedPanelFit({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height, panel: rect, margin: guidedPanelMargin(available.width, available.height) })?.width || fitWidth();
    return pageFit({ mode: layoutMode(), imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height }).width;
  }
  function swipeAllowed() { return canSwipePages({ pageWidth, baselineWidth: baselineWidth(), browserScale: window.visualViewport?.scale || 1, panning: panMode, guided, guidedReady: guided && !analysisPending, editing, popup: Boolean(popup), loading: loading || turning }); }
  function isZoomed() { const baseline = baselineWidth(); return !baseline || Math.abs(pageWidth - baseline) > Math.max(1, baseline * .035) || (window.visualViewport?.scale || 1) > 1.035; }
  function syncGestureMode() {
    // The reader owns every touch on the page: scrolling, page turns and pinch.
    // Browser scrolling fought the page-turn gesture on iPad and felt stuck, and
    // one engine behaves the same on iPad Safari and Android Chrome.
    stage.style.touchAction = 'none';
  }
  function showHint(message, duration = 4500) { clearTimeout(hintTimer); fitHint.textContent = message; fitHint.hidden = false; hintTimer = setTimeout(() => { fitHint.hidden = true; }, duration); }
  function setPanMode(value, { hint = true } = {}) {
    panMode = Boolean(value); resetGesture(); if (!immersive) setImmersive(true); updateControls();
    if (hint) showHint(panMode ? panLabels().panHint : panLabels().hint);
  }
  const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  function exitFullscreen() {
    try {
      const result = document.webkitFullscreenElement && !document.fullscreenElement && document.webkitExitFullscreen
        ? document.webkitExitFullscreen() : document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen?.();
      if (result?.catch) void result.catch(() => {});
    } catch { /* The user agent retains control of fullscreen. */ }
  }
  // The iPad app (TestFlight) hides the clock and battery itself; never ask the
  // web view for full screen there.
  const nativeApp = () => Boolean(window.Capacitor?.isNativePlatform?.());
  const installedApp = () => nativeApp() || window.navigator.standalone === true || Boolean(window.matchMedia?.('(display-mode: standalone)').matches);
  function fullscreenFallback() {
    // The installed app already hides Safari; stay quiet if the system keeps the clock.
    if (installedApp()) return;
    showHint(language() === 'pt-BR' ? 'O navegador não permitiu ocultar suas barras. Abra no Chrome/Safari ou use o atalho na tela inicial.' : language() === 'es' ? 'El navegador no permitió ocultar sus barras. Abre en Chrome/Safari o desde la pantalla de inicio.' : 'The browser did not allow its bars to hide. Open in Chrome/Safari or use a home-screen shortcut.', 6500);
  }
  function finishFullscreenRequest(state, failed = false) {
    if (fullscreenRequest !== state) return;
    clearTimeout(state.timer); fullscreenRequest = undefined;
    const acquired = fullscreenElement() === fullscreenTarget;
    if (acquired) {
      if (!comic || serial !== state.serial) { exitFullscreen(); return; }
      fullscreenOwned = true; syncViewport();
    } else if (failed && comic && serial === state.serial) fullscreenFallback();
  }
  // Called synchronously from a tap handler. Fill requests entry only; it never
  // toggles an already active fullscreen session off or takes ownership of it.
  function ensureFullscreen() {
    if (installedApp()) return;
    if (fullscreenElement()) return;
    if (fullscreenRequest) {
      // A native promise can still acquire fullscreen after a slow permission
      // prompt. Keep its original session guard alive until it actually settles.
      if (!fullscreenRequest.timedOut || fullscreenRequest.waitsForPromise) return;
      fullscreenRequest = undefined;
    }
    if (!fullscreenSupported()) { fullscreenFallback(); return; }
    const state = { serial, timer: undefined, timedOut: false, waitsForPromise: false }; fullscreenRequest = state;
    state.timer = setTimeout(() => {
      if (fullscreenRequest !== state) return;
      if (fullscreenElement() === fullscreenTarget) return finishFullscreenRequest(state);
      state.timedOut = true;
      if (comic && serial === state.serial) fullscreenFallback();
      // Prefixed void-returning requests are also retained for their eventual
      // event, so closing the reader before acquisition still releases our entry.
    }, 2000);
    try {
      const request = document.fullscreenEnabled !== false && typeof fullscreenTarget.requestFullscreen === 'function'
        ? fullscreenTarget.requestFullscreen({ navigationUI: 'hide' }) : fullscreenTarget.webkitRequestFullscreen();
      state.waitsForPromise = Boolean(request?.then);
      if (request?.then) void request.then(() => {
        if (fullscreenElement() === fullscreenTarget) finishFullscreenRequest(state);
        else finishFullscreenRequest(state, true);
      }).catch(() => finishFullscreenRequest(state, true));
      // Prefixed implementations can return void; their state is observed via
      // webkitfullscreenchange, never assumed from a resolved undefined value.
    } catch { finishFullscreenRequest(state, true); }
  }
  function wakeRestore() {
    clearTimeout(restoreTimer); dialog.classList.remove('reader-controls-sleeping');
    if (!immersive) return;
    restoreTimer = setTimeout(() => {
      if (!immersive || document.activeElement === restoreButton || restoreButton.matches(':hover')) return;
      dialog.classList.add('reader-controls-sleeping');
    }, 2500);
  }
  function setImmersive(value, { requestScreen = false } = {}) {
    if (value && requestScreen) ensureFullscreen();
    if (editing) finishEditing({ wholePage: true });
    if (immersive === Boolean(value)) { wakeRestore(); syncQuickNavigation(); if (immersive) navigationTimer.reveal(); return; }
    immersive = Boolean(value); dialog.classList.toggle('reader-immersive', immersive);
    immersiveButton.setAttribute('aria-pressed', String(immersive)); restoreButton.hidden = !immersive;
    wakeRestore(); syncQuickNavigation(); if (immersive) navigationTimer.reveal();
    if (currentPage >= 0 && !dialog.classList.contains('reader-overlay-controls')) layoutPage({ preserveWidthPosition: true });
  }
  function syncViewport() {
    if ((window.visualViewport?.scale || 1) > 1.035) return;
    balloonZoom.close({ instant: true });
    if (viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = undefined;
      if ((window.visualViewport?.scale || 1) > 1.035) return;
      const height = window.visualViewport?.height || window.innerHeight, width = window.visualViewport?.width || window.innerWidth;
      if (Math.abs(height - viewportHeight) < 1 && Math.abs(width - viewportWidth) < 1) return;
      viewportHeight = height; viewportWidth = width;
      dialog.style.setProperty('--reader-viewport-height', `${height}px`);
      pagerAbort(); stopMotion();
      if (dialog.open && !loading && book && currentPage >= 0 && !editing && spreadActive() !== (spreadPages.length > 1) && (spreadActive() ? currentPage > 0 : true)) { void showPage(currentPage, basePanel()); return; }
      if (dialog.open && !loading) { pageTransition.cancel(); layoutPage({ preserveWidthPosition: true }); if (editing) editToolbar(); }
    });
  }
  function scrollToPosition(left, top, smooth = false) {
    const reduce = document.visibilityState === 'hidden' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The browser's own smooth scrolling could keep running after a page turn
    // and drag the new page down to its bottom. Our animation stops with any
    // touch or page change; a direct position also cancels a running one.
    stopMotion();
    const limits = scrollLimits(), x = clamp(left, 0, limits.maxLeft), y = clamp(top, 0, limits.maxTop);
    if (!smooth || reduce) { stage.scrollLeft = x; stage.scrollTop = y; return; }
    const fromX = stage.scrollLeft, fromY = stage.scrollTop, began = performance.now(), token = {};
    const step = now => {
      if (motion !== token) return;
      const progress = Math.min(1, (now - began) / 300), eased = 1 - (1 - progress) ** 3;
      stage.scrollLeft = fromX + (x - fromX) * eased; stage.scrollTop = fromY + (y - fromY) * eased;
      if (progress < 1) token.frame = requestAnimationFrame(step); else motion = undefined;
    };
    motion = token; token.frame = requestAnimationFrame(step);
  }
  function positionRect(node, rect) {
    Object.assign(node.style, { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%` });
  }
  function drawRect(rect, index, focus = false) {
    const node = document.createElement('div'); node.className = focus ? 'panel-focus' : 'panel-rect';
    positionRect(node, rect);
    if (!focus) { const label = document.createElement('span'); label.className = 'panel-label'; label.textContent = String(index + 1); node.append(label); }
    return node;
  }
  // The part of the page lit in Panel view (fractions of the page), so the
  // enhanced guided view can glide it to the next panel with the camera.
  let focusRect = null, laidStep = null, laidSteps = null, laidPage = -1, dotsAt = '', dotsTimer;
  function showStepDots() {
    clearTimeout(dotsTimer);
    const steps = guided && !editing && !overview && readableTarget() ? panels() : [], step = steps[panel], family = step?.family;
    const members = family === undefined ? [] : steps.filter(item => item?.family === family);
    if (members.length < 2 || !members.some(item => item.part)) { stepDots.classList.remove('is-visible'); return; }
    stepDots.replaceChildren(...members.map(item => { const dot = document.createElement('span'); if (!item.part) dot.className = 'is-whole'; if (item === step) dot.classList.add('is-here'); return dot; }));
    stepDots.classList.add('is-visible');
    dotsTimer = setTimeout(() => stepDots.classList.remove('is-visible'), 1600);
  }
  const wholePage = () => ({ x: 0, y: 0, width: 1, height: 1 });
  const mixRect = (from, to, t) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, width: from.width + (to.width - from.width) * t, height: from.height + (to.height - from.height) * t });
  // Calmer than the quick panel jump, and slower or faster with Animation speed.
  const glideDuration = () => ({ 240: 360, 650: 760 })[pageDuration()] || 520;
  function paintPanels() {
    overlay.replaceChildren(); overlay.classList.toggle('editing', editing); focusRect = null;
    if (editing) draft.forEach((rect, index) => overlay.append(drawRect(rect, index)));
    else if (guided && panelMode() && !overview && panels()[panel]) { focusRect = stepFrame(panels()[panel]); overlay.append(drawRect(focusRect, panel, true)); }
  }
  function cancelCamera() { cameraGeneration++; if (cameraFrame) cancelAnimationFrame(cameraFrame); cameraFrame = undefined; cameraFinish = undefined; cameraLand = undefined; dialog.classList.remove('reader-guided-moving'); }
  function layoutPage({ smooth = false, keepZoom = false, preserveWidthPosition = false, fromBottom = false, enter = 1, keepCenter = false } = {}) {
    if (!imageWidth || !imageHeight || currentPage < 0) return;
    stopMotion();
    const widthViewY = preserveWidthPosition && !guided && !editing && layoutMode() === 'width' && pageWidth > 0
      ? Math.max(0, (stage.scrollTop - wrap.offsetTop) / (pageWidth * imageHeight / imageWidth)) : null;
    // What sits in the middle of the screen stays there when the screen turns
    // or a zoom ends (fraction of the page's width), for pages that slide.
    const centerX = (preserveWidthPosition || keepCenter) && !guided && !editing && pageWidth > 0
      ? (stage.scrollLeft + stage.clientWidth / 2 - wrap.offsetLeft) / pageWidth : null;
    cancelCamera();
    dialog.classList.toggle('reader-overlay-controls', !editing);
    dialog.classList.toggle('reader-guided', guided && !editing);
    dialog.classList.toggle('reader-guided-plus', guided && !editing && guidedPlus());
    // Readable balloons: the steps changed under the reader (the screen turned or was resized):
    // the same panel stays in view, and the place is always one of the steps.
    if (readableActive()) {
      const steps = panels(), key = stepsKey(steps);
      if (laidSteps !== null && laidSteps !== key && laidPage === currentPage) {
        if (laidStep) keepPlace(laidStep, laidSteps); stepsVersion++; laidSteps = key;
        queueMicrotask(() => { if (!loading && positionCommitted && guided) normalStatus(); });
      }
      if (panel > steps.length - 1) panel = Math.max(0, steps.length - 1);
    }
    dialog.classList.toggle('reader-fit-fill', fitMode() === 'fill' && !editing && !guided);
    dialog.classList.toggle('reader-fit-screen', fitMode() === 'screen' && !editing && !guided);
    const rect = guided && panelMode() && !editing ? overview ? (guidedWholeFills() ? undefined : wholePage()) : panels()[panel] : undefined;
    if (rect) {
      const available = availableSize(), aspect = imageWidth / imageHeight;
      // The whole-page overview keeps using the full screen; single panels get a little room.
      const target = guidedPanelFit({ imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height, panel: rect, margin: overview ? 0 : guidedPanelMargin(available.width, available.height) });
      if (!target) return;
      const style = getComputedStyle(stage), centerX = parseFloat(style.paddingLeft || 0) + available.width / 2, centerY = parseFloat(style.paddingTop || 0) + available.height / 2;
      const startWidth = pageWidth || fitWidth();
      const startX = (stage.scrollLeft + centerX - wrap.offsetLeft) / startWidth;
      const startY = (stage.scrollTop + centerY - wrap.offsetTop) / (startWidth / aspect);
      const targetX = rect.x + rect.width / 2, targetY = rect.y + rect.height / 2;
      const plus = guidedPlus(), litFrom = focusRect || wholePage(), lit = stepFrame(rect);
      // Readable balloons: going into, between or out of close views is a calm camera move (zoom evening out).
      const calm = plus || Boolean(readableTarget() && !overview && (rect.part || laidStep?.part)); laidStep = overview ? null : rect; laidSteps = readableActive() ? stepsKey(panels()) : null; laidPage = currentPage;
      const here = `${currentPage}:${panel}:${overview}`; if (here !== dotsAt) { dotsAt = here; showStepDots(); }
      paintPanels();
      const generation = cameraGeneration, identity = `${serial}:${pageSerial}:${currentPage}:${panel}:${overview}`, reduce = document.visibilityState === 'hidden' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      // Enhanced guided view: the lit part glides along with the camera
      // (zooming evenly) instead of vanishing while it moves.
      const glide = plus && smooth && !reduce ? overlay.querySelector('.panel-focus') || overlay.appendChild(drawRect(lit, panel, true)) : null;
      if (glide) positionRect(glide, litFrom);
      const apply = progress => {
        const eased = calm ? (progress < .5 ? 4 * progress ** 3 : 1 - (2 - 2 * progress) ** 3 / 2) : 1 - (1 - progress) ** 3;
        setPageWidth(calm ? startWidth * (target.width / startWidth) ** eased : startWidth + (target.width - startWidth) * eased, { availableHeight: available.height, syncGestures: false });
        scrollToPosition(wrap.offsetLeft + (startX + (targetX - startX) * eased) * pageWidth - centerX,
          wrap.offsetTop + (startY + (targetY - startY) * eased) * pageWidth / aspect - centerY);
        if (glide) { focusRect = mixRect(litFrom, lit, eased); positionRect(glide, focusRect); }
      };
      if (!smooth || reduce) { apply(1); syncGestureMode(); }
      else {
        const began = performance.now(), duration = plus ? glideDuration() : overview ? pageDuration() : calm ? Math.round(glideDuration() * .8) : 240; dialog.classList.add('reader-guided-moving');
        const settle = () => { cameraFrame = undefined; cameraFinish = undefined; cameraLand = undefined; dialog.classList.remove('reader-guided-moving'); if (glide) paintPanels(); syncGestureMode(); };
        const frame = now => {
          if (generation !== cameraGeneration || identity !== `${serial}:${pageSerial}:${currentPage}:${panel}:${overview}` || !dialog.open) return;
          const progress = Math.min(1, (now - began) / duration); apply(progress);
          if (progress < 1) cameraFrame = requestAnimationFrame(frame); else settle();
        };
        cameraFrame = requestAnimationFrame(frame);
        // Enhanced guided view: touching the page while it glides lands the
        // camera at once, so the tap or swipe that follows works as usual.
        if (glide) cameraFinish = () => { if (generation !== cameraGeneration) return; cancelAnimationFrame(cameraFrame); apply(1); settle(); };
        // The screen turned off mid-move: no more frames come, so it lands now.
        cameraLand = () => { if (generation !== cameraGeneration) return; cancelAnimationFrame(cameraFrame); apply(1); settle(); };
      }
    } else {
      laidStep = null; laidSteps = readableActive() ? stepsKey(panels()) : null; laidPage = currentPage; if (dotsAt) { dotsAt = ''; showStepDots(); }
      if (!keepZoom) {
        const available = availableSize();
        const guidedFill = guidedWholeFills();
        const fit = pageFit({ mode: layoutMode(), imageWidth, imageHeight, availableWidth: available.width, availableHeight: available.height });
        setPageWidth(fit.width);
        // A new page always starts at its top. Only reading backwards through a
        // filled page with the keyboard or in Panel view starts at its bottom.
        const topY = fromBottom && (guidedFill || ['width', 'fill', 'screen'].includes(fitMode())) && widthViewY === null ? wrap.offsetTop + fit.height : guidedFill ? 0 : widthViewY !== null ? wrap.offsetTop + widthViewY * fit.height : !guided && !editing && ['width', 'fill', 'screen'].includes(fitMode()) ? 0 : Math.max(0, (fit.height - available.height) / 2);
        // A page wider than the screen starts at the edge it is entered from
        // (its left edge when reading forward); others stay centred.
        const overflowX = fit.width - available.width;
        let left = Math.max(0, overflowX / 2);
        if (!guided && !editing && overflowX > slideThreshold(available.width)) {
          left = centerX !== null ? clamp(centerX * fit.width - available.width / 2, 0, overflowX)
            : entryEdge({ direction: enter, rtl: rtl() }) === 'left' ? 0 : overflowX;
        }
        scrollToPosition(left, topY, smooth && guidedFill);
      }
      paintPanels();
    }
  }
  function selectFitMode(mode) {
    if (!book || currentPage < 0) return;
    if (editing) finishEditing({ wholePage: true });
    cancelAnalysis(); panMode = false; guided = false; overview = false; guidedFallbackPage = -1; panel = 0; hidePopup(); store.setSettings({ readerFitMode: mode, readerGuided: false }); checkSaved(); observePersistence();
    positionCommitted = true; updateControls(); setImmersive(true); layoutPage(); persist(); updateControls(); normalStatus();
    clearTimeout(hintTimer); fitHint.hidden = mode !== 'fill' && mode !== 'screen';
    if (mode === 'fill' || mode === 'screen') {
      fitHint.textContent = panLabels().hint;
      hintTimer = setTimeout(() => { fitHint.hidden = true; }, 4500);
      // Still in the original click task, before any awaited work. A rejected
      // request's explanation takes precedence over the generic reading hint.
      ensureFullscreen();
    } else if (mode === 'width') showHint(featureText().widthHint);
  }
  function chooseFitMode() {
    if (!book || loading || currentPage < 0) return;
    const labels = modeLabels(), menu = makePopup(labels.title);
    const heading = document.createElement('h3'); heading.textContent = labels.title;
    const note = document.createElement('p'); note.textContent = labels.note; note.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;';
    const controls = document.createElement('div'); controls.className = 'row'; menu.append(heading, note, controls);
    for (const mode of ['whole', 'width', 'fill', 'screen']) {
      const button = popupButton(controls, labels[mode], () => selectFitMode(mode), fitMode() === mode);
      button.setAttribute('aria-pressed', String(fitMode() === mode));
    }
    popupButton(controls, labels.cancel, hidePopup); controls.querySelector('button')?.focus({ preventScroll: true });
    const spreadLabel = language() === 'pt-BR' ? 'Página dupla na horizontal' : language() === 'es' ? 'Página doble en horizontal' : 'Two pages in landscape';
    const spreadNote = document.createElement('p'); spreadNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    spreadNote.textContent = language() === 'pt-BR' ? 'Com o iPad deitado e "Página inteira", mostra duas páginas lado a lado, como uma revista aberta.' : language() === 'es' ? 'Con el iPad en horizontal y "Página completa", muestra dos páginas lado a lado.' : 'With the iPad in landscape and Whole page fit, shows facing pages side by side.';
    const spreadRow = document.createElement('div'); spreadRow.className = 'row'; menu.append(spreadNote, spreadRow);
    const toggle = popupButton(spreadRow, `${spreadLabel}: ${spreadEnabled() ? (language() === 'en' ? 'On' : 'Ligada'.replace('Ligada', language() === 'es' ? 'Activada' : 'Ligada')) : (language() === 'en' ? 'Off' : language() === 'es' ? 'Desactivada' : 'Desligada')}`, () => {
      store.setSettings({ readerSpread: !spreadEnabled() }); checkSaved(); hidePopup(); void showPage(currentPage, basePanel());
    }, spreadEnabled());
    toggle.setAttribute('aria-pressed', String(spreadEnabled()));
    const slide = slideLabels(), slideNote = document.createElement('p'); slideNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    slideNote.textContent = slide.note;
    const slideRow = document.createElement('div'); slideRow.className = 'row'; menu.append(slideNote, slideRow);
    const slideToggle = popupButton(slideRow, `${slide.toggle}: ${slideWideEnabled() ? slide.on : slide.off}`, () => {
      store.setSettings({ readerSlideWide: !slideWideEnabled() }); checkSaved(); observePersistence(); hidePopup(); layoutPage(); updateControls();
    }, slideWideEnabled());
    slideToggle.id = 'reader-slide-wide'; slideToggle.setAttribute('aria-pressed', String(slideWideEnabled()));
  }
  function hidePopup() {
    const previous = popup; popup = undefined; previous?.remove();
    try { previous?._cleanup?.(); } catch { /* Already released. */ }
    if (previous?._returnFocus?.isConnected && dialog.open) previous._returnFocus.focus({ preventScroll: true });
    applyAppearance(); syncGestureMode(); syncQuickNavigation();
  }
  function makePopup(title) {
    hidePopup();
    const node = document.createElement('div'); node.className = 'reader-popup'; node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', title); node._returnFocus = document.activeElement;
    Object.assign(node.style, { position: 'absolute', zIndex: '10', left: '50%', transform: 'translateX(-50%)', width: 'min(500px, calc(100% - 24px))',
      bottom: `${dialog.querySelector('.reader-toolbar').offsetHeight + status.offsetHeight + 10}px`, padding: '18px', border: '1px solid #40516a',
      borderRadius: '12px', background: '#152131', color: '#edf3fb', boxShadow: '0 12px 40px #0009', lineHeight: '1.5', maxHeight: '60dvh', overflowY: 'auto' });
    shell.style.position = 'relative'; shell.append(node); popup = node; syncGestureMode(); syncQuickNavigation();
    return node;
  }
  function popupButton(container, label, action, primary = false) {
    const button = document.createElement('button'); button.type = 'button'; button.className = `button ${primary ? 'primary' : 'secondary'} compact`;
    button.textContent = label; button.addEventListener('click', action); container.append(button); return button;
  }
  function popupHeading(menu, title, note) {
    const heading = document.createElement('h3'); heading.textContent = title; menu.append(heading);
    if (note) { const paragraph = document.createElement('p'); paragraph.className = 'reader-popup-note'; paragraph.textContent = note; menu.append(paragraph); }
  }
  function chooseNavigator() {
    if (!book || loading || editing || analysisPending || !positionCommitted || currentPage < 0) return;
    setImmersive(false);
    const labels = featureText(), menu = makePopup(labels.navigate), mySession = serial;
    popupHeading(menu, labels.navigate, labels.preview);
    const output = document.createElement('output'); output.className = 'reader-navigator-position'; output.setAttribute('aria-live', 'polite');
    const slider = document.createElement('input'); slider.id = 'reader-page-scrubber'; slider.type = 'range'; slider.min = '1'; slider.max = String(book.pageCount); slider.step = '1'; slider.value = String(currentPage + 1); slider.setAttribute('aria-label', labels.navigate);
    const row = document.createElement('div'); row.className = 'row';
    const numberLabel = document.createElement('label'); numberLabel.className = 'reader-navigator-number'; numberLabel.textContent = text().page;
    const number = document.createElement('input'); number.type = 'number'; number.min = '1'; number.max = String(book.pageCount); number.inputMode = 'numeric'; number.value = slider.value; number.setAttribute('aria-label', text().page); numberLabel.append(number);
    // A strip of page thumbnails, like the Panels app. Thumbnails already made
    // on this device show at once; the others are made one at a time, only for
    // the pages scrolled into view (each needs that page from the comic).
    menu.classList.add('reader-navigator'); menu.style.width = 'min(880px, calc(100% - 24px))';
    const strip = document.createElement('div'); strip.className = 'reader-thumb-strip'; strip.id = 'reader-thumb-strip';
    const comicKey = pageThumbnailComicKey(comic), activeBook = book, cells = [], urls = new Set(), wanted = new Set(), visible = new Set();
    const thumbs = new AbortController(), shown = new Set(spreadPages.length > 1 ? spreadPages : [currentPage]);
    for (let index = 0; index < book.pageCount; index++) {
      const cell = document.createElement('button'); cell.type = 'button'; cell.className = 'reader-thumb'; cell.dataset.page = String(index);
      cell.setAttribute('aria-label', text().pageOf(index + 1, book.pageCount));
      const frame = document.createElement('span'); frame.className = 'reader-thumb-frame';
      const placeholder = document.createElement('span'); placeholder.className = 'reader-thumb-placeholder'; placeholder.textContent = String(index + 1);
      const picture = document.createElement('img'); picture.alt = ''; picture.draggable = false; picture.decoding = 'async';
      const caption = document.createElement('span'); caption.className = 'reader-thumb-number'; caption.textContent = String(index + 1);
      frame.append(placeholder, picture); cell.append(frame, caption);
      if (shown.has(index)) { cell.classList.add('current'); cell.setAttribute('aria-current', 'page'); }
      cell.addEventListener('click', () => {
        if (mySession !== serial || book !== activeBook || loading || editing) return;
        hidePopup(); void showPage(index);
      });
      cells.push(cell);
    }
    // A collection's reading tip: its pages framed in green, joined by a line, the first of
    // each part named; with every part's end known, the other pages are faded.
    const parts = tip?.stretches || [], ends = parts.length > 0 && parts.every(part => part.endPage);
    cells.forEach((cell, index) => {
      const page = index + 1, part = parts.find(other => page >= other.page && page <= (other.endPage || other.page));
      if (!part) { if (ends) { cell.classList.add('tip-other'); cell.dataset.tip = 'out'; } return; }
      cell.classList.add('tip-page'); cell.dataset.tip = page === part.page ? 'start' : 'in';
      if (page === part.page) { cell.classList.add('tip-first'); const mark = document.createElement('span'); mark.className = 'reader-thumb-tip'; mark.textContent = shortChapter(part.chapter) || '✦'; cell.querySelector('.reader-thumb-frame').append(mark); }
      if (page === (part.endPage || part.page)) cell.classList.add('tip-last');
    });
    // Right-to-left comics run from the right, like their pages.
    strip.append(...(rtl() ? [...cells].reverse() : cells));
    const centre = (index, smooth = false) => {
      const cell = cells[index]; if (!cell || !strip.clientWidth) return;
      strip.scrollTo({ left: Math.max(0, cell.offsetLeft - (strip.clientWidth - cell.offsetWidth) / 2), behavior: smooth ? 'smooth' : 'auto' });
    };
    const display = (index, blob) => {
      const cell = cells[index], picture = cell?.querySelector('img');
      if (!picture || picture.getAttribute('src') || thumbs.signal.aborted) return;
      const url = URL.createObjectURL(blob); urls.add(url);
      picture.onload = () => cell.classList.add('loaded'); picture.onerror = () => cell.classList.add('failed');
      picture.src = url;
    };
    const thumbnailFor = async index => {
      const cached = await pageThumbs.get(comicKey, index); if (cached) return cached;
      thumbs.signal.throwIfAborted();
      const ready = decodedPages.get(index)?.candidate;
      const blob = ready?.blob || await activeBook.page(index, { signal: thumbs.signal });
      thumbs.signal.throwIfAborted();
      // In the background worker first; on this thread only if it cannot.
      const made = await thumbWorker.make(blob, { signal: thumbs.signal, resize: thumbnailSize(ready, blob) });
      thumbs.signal.throwIfAborted();
      if (made?.blob) { await pageThumbs.save(comicKey, index, made.blob); return made.blob; }
      return pageThumbs.from(comicKey, index, blob, { signal: thumbs.signal });
    };
    let pumping = false;
    const pump = async () => {
      if (pumping || !comicKey) return;
      pumping = true;
      try {
        while (!thumbs.signal.aborted && wanted.size) {
          // Nearest to the middle of the visible pages first.
          const seen = [...visible].sort((a, b) => a - b), middle = seen.length ? seen[Math.floor(seen.length / 2)] : currentPage;
          const index = [...wanted].reduce((best, value) => Math.abs(value - middle) < Math.abs(best - middle) ? value : best);
          wanted.delete(index);
          const cell = cells[index];
          if (!cell || cell.classList.contains('loaded') || cell.classList.contains('failed') || cell.querySelector('img').getAttribute('src')) continue;
          cell.classList.add('loading');
          try { const blob = await thumbnailFor(index); if (blob) display(index, blob); else cell.classList.add('failed'); }
          catch (error) { if (thumbs.signal.aborted || error?.name === 'AbortError') return; cell.classList.add('failed'); }
          finally { cell.classList.remove('loading'); }
        }
      } finally { pumping = false; }
    };
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        const index = Number(entry.target.dataset.page);
        if (entry.isIntersecting) { visible.add(index); wanted.add(index); } else { visible.delete(index); wanted.delete(index); }
      }
      void pump();
    }, { root: strip, rootMargin: '0px 120px' }) : null;
    if (observer) for (const cell of cells) observer.observe(cell);
    else { for (let index = Math.max(0, currentPage - 3); index <= Math.min(book.pageCount - 1, currentPage + 3); index++) wanted.add(index); void pump(); }
    menu._cleanup = () => { thumbs.abort(); observer?.disconnect(); for (const url of urls) URL.revokeObjectURL(url); urls.clear(); };
    const preview = (value, { follow = false } = {}) => {
      const page = clamp(Math.floor(Number(value)) || 1, 1, book.pageCount);
      slider.value = String(page); number.value = String(page); output.textContent = text().pageOf(page, book.pageCount); slider.setAttribute('aria-valuetext', output.textContent);
      cells.forEach((cell, index) => cell.classList.toggle('previewed', index === page - 1 && !shown.has(index)));
      if (follow) centre(page - 1);
    };
    const go = () => {
      if (mySession !== serial || !book || loading || editing) return;
      const page = clamp(Math.floor(Number(number.value)) || 1, 1, book.pageCount) - 1;
      hidePopup(); void showPage(page);
    };
    // The slider shows where it points in the strip; letting go opens that page.
    if (rtl()) slider.style.direction = 'rtl';
    slider.addEventListener('input', () => preview(slider.value, { follow: true })); slider.addEventListener('change', go);
    number.addEventListener('input', () => { if (number.value) preview(number.value, { follow: true }); });
    number.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); go(); } });
    row.append(numberLabel); popupButton(row, labels.go, go, true); popupButton(row, labels.cancel, hidePopup);
    // Under the slider, the tip's parts in green (where to drag to).
    const track = document.createElement('div'); track.className = 'reader-tip-track'; track.id = 'reader-tip-track'; track.setAttribute('aria-hidden', 'true');
    for (const part of parts) {
      const count = book.pageCount, start = (part.page - 1) / count, end = Math.min(count, part.endPage || part.page) / count, span = document.createElement('span');
      span.style.left = `${(rtl() ? 1 - end : start) * 100}%`; span.style.width = `${Math.max(0.8, (end - start) * 100)}%`; track.append(span);
    }
    menu.append(output, strip, slider, ...(parts.length ? [track] : []), row); preview(slider.value);
    centre(currentPage); requestAnimationFrame(() => { if (popup === menu) centre(currentPage); });
    slider.focus({ preventScroll: true });
  }
  // The library cover is made from the first page once per opened comic, in
  // the background worker (the library makes it itself if the worker cannot).
  let coverSeeded;
  async function coverFromFirstPage(value, blob) {
    if (!value || coverSeeded === value) return;
    coverSeeded = value;
    try {
      const made = await thumbWorker.make(blob, { maxWidth: 360, maxHeight: 540, quality: .68, signal: sessionController?.signal, resize: thumbnailSize(decodedPages.get(0)?.candidate, blob, 360, 540) });
      if (comic !== value) return;
      await onCoverFirstPage(value, blob, made?.blob || null);
    } catch { /* The library makes the cover later. */ }
  }
  // Keep a thumbnail of the page being read (made from that page's file in the
  // background worker, once the reader has settled on it), for the page
  // navigator. Nothing is drawn on the reader's thread: if the worker is not
  // available, the navigator makes the thumbnail when it is opened.
  function scheduleThumbnailSeed(attempt = 0) {
    clearTimeout(thumbSeedTimer); thumbSeedTimer = undefined;
    const comicKey = pageThumbnailComicKey(comic);
    if (!comicKey || currentPage < 0 || spreadPages.length > 1 || attempt > 3 || thumbWorker.unsupported) return;
    const mySession = serial, page = currentPage, url = currentURL, signal = sessionController?.signal;
    thumbSeedTimer = setTimeout(async () => {
      thumbSeedTimer = undefined;
      if (mySession !== serial || currentPage !== page || currentURL !== url || spreadPages.length > 1) return;
      if (loading || turning || gesture || pinch || pager || motion || popup) { scheduleThumbnailSeed(attempt + 1); return; }
      try {
        if (await pageThumbs.get(comicKey, page)) return;
        const candidate = decodedPages.get(page)?.candidate;
        if (mySession !== serial || currentPage !== page || currentURL !== url || candidate?.url !== url || !candidate.blob) return;
        const made = await thumbWorker.make(candidate.blob, { signal, resize: thumbnailSize(candidate, candidate.blob) });
        if (made?.blob && mySession === serial) await pageThumbs.save(comicKey, page, made.blob);
      } catch { /* Made again when the navigator needs it. */ }
    }, 1200);
  }
  function bookmarkLocation(value) {
    const pageLabel = text().pageOf(value.page + 1, book?.pageCount || value.pageCount);
    const panelLabel = language() === 'pt-BR' ? 'Quadro' : language() === 'es' ? 'Viñeta' : 'Panel';
    return `${pageLabel}${value.guided ? ` · ${panelLabel} ${value.panel + 1}` : ''}`;
  }
  function chooseBookmarks() {
    if (!book || loading || editing || analysisPending || !positionCommitted || currentPage < 0) return;
    setImmersive(false);
    const labels = featureText(), menu = makePopup(labels.bookmarks), mySession = serial;
    popupHeading(menu, labels.bookmarks, labels.local);
    const actions = document.createElement('div'); actions.className = 'row'; menu.append(actions);
    popupButton(actions, labels.addBookmark, () => editBookmark({ page: currentPage, panel: guided ? basePanel() : 0, overview: Boolean(guided && overview), pageCount: book.pageCount, guided, label: '', note: '' }), true);
    popupButton(actions, labels.close, hidePopup);
    const entries = store.getBookmarks(comic.id), list = document.createElement('div'); list.className = 'reader-bookmark-list'; menu.append(list);
    if (!entries.length) { const empty = document.createElement('p'); empty.className = 'reader-popup-note'; empty.textContent = labels.noBookmarks; list.append(empty); }
    for (const entry of entries) {
      const item = document.createElement('article'); item.className = 'reader-bookmark-item';
      const jump = document.createElement('button'); jump.type = 'button'; jump.className = 'reader-bookmark-jump';
      const title = document.createElement('strong'); title.textContent = entry.label || bookmarkLocation(entry);
      const location = document.createElement('span'); location.textContent = `${bookmarkLocation(entry)}${entry.guided ? ` · ${labels.guided}` : ''}`;
      jump.append(title, location);
      if (entry.note) { const note = document.createElement('span'); note.className = 'reader-bookmark-note'; note.textContent = entry.note; jump.append(note); }
      jump.addEventListener('click', () => {
        if (mySession !== serial || !book || loading || editing || analysisPending) return;
        hidePopup(); overview = false; guided = Boolean(entry.guided); guidedFallbackPage = -1;
        store.setSettings({ readerGuided: guided }); checkSaved(); observePersistence();
        void showPage(clamp(entry.page, 0, book.pageCount - 1), entry.panel);
      });
      const controls = document.createElement('div'); controls.className = 'row';
      popupButton(controls, labels.edit, () => editBookmark(entry));
      popupButton(controls, labels.remove, () => {
        if (mySession !== serial || !comic) return;
        try { store.removeBookmark(entry.id); checkSaved(); observePersistence(); notify(); chooseBookmarks(); showHint(labels.bookmarkDeleted, 2500); }
        catch (error) { statusMessage(error?.message || text().storage, true); }
      });
      item.append(jump, controls); list.append(item);
    }
    actions.querySelector('button')?.focus({ preventScroll: true });
  }
  function editBookmark(value) {
    if (!book || loading || editing || analysisPending || !positionCommitted) return;
    const labels = featureText(), menu = makePopup(labels.bookmarks), mySession = serial, id = comic.id;
    const target = { page: value.page, panel: value.panel, pageCount: book.pageCount, guided: Boolean(value.guided) };
    popupHeading(menu, value.id ? labels.edit : labels.addBookmark, bookmarkLocation(target));
    const form = document.createElement('form'); form.className = 'reader-bookmark-form';
    const labelField = document.createElement('label'); labelField.textContent = labels.label;
    const label = document.createElement('input'); label.type = 'text'; label.maxLength = 120; label.value = value.label || ''; label.placeholder = bookmarkLocation(target); labelField.append(label);
    const noteField = document.createElement('label'); noteField.textContent = labels.note;
    const note = document.createElement('textarea'); note.maxLength = 2000; note.rows = 4; note.value = value.note || ''; noteField.append(note);
    const error = document.createElement('p'); error.className = 'reader-popup-error'; error.setAttribute('role', 'alert'); error.hidden = true;
    const actions = document.createElement('div'); actions.className = 'row';
    const save = popupButton(actions, labels.save, () => {}, true); save.type = 'submit';
    popupButton(actions, labels.cancel, chooseBookmarks);
    form.append(labelField, noteField, error, actions); menu.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault(); if (mySession !== serial || comic?.id !== id || loading || analysisPending || !positionCommitted) return;
      try {
        store.setBookmark(id, { ...target, label: label.value, note: note.value }); checkSaved(); observePersistence(); notify(); chooseBookmarks(); showHint(labels.bookmarkSaved, 2500);
      } catch (failure) { error.textContent = failure?.message || text().storage; error.hidden = false; }
    });
    label.focus({ preventScroll: true });
  }
  function applyAppearance(preview = store.state.settings) {
    const backgrounds = { black: '#000000', paper: '#ece8df', sepia: '#d8c8a5' };
    const background = backgrounds[preview.readerBackground] || backgrounds.black;
    const brightness = clamp(Number(preview.readerBrightness) || 1, .4, 1.2), contrast = clamp(Number(preview.readerContrast) || 1, .6, 1.6);
    dialog.style.setProperty('--reader-reading-background', background); stage.style.backgroundColor = background;
    image.style.filter = brightness === 1 && contrast === 1 ? '' : `brightness(${brightness}) contrast(${contrast})`;
  }
  function saveAppearance(patch) {
    try { store.setSettings(patch); checkSaved(); observePersistence(); notify(); applyAppearance(); }
    catch (error) { statusMessage(error?.message || text().storage, true); }
  }
  // `scroll` and `focus` (an id): where the menu was, when it opens again after a choice in it.
  function chooseAppearance({ scroll = 0, focus = '' } = {}) {
    if (!book || currentPage < 0 || editing) return;
    setImmersive(false);
    const labels = featureText(), menu = makePopup(labels.appearance);
    popupHeading(menu, labels.appearance);
    const values = { readerBackground: store.state.settings.readerBackground || 'black', readerBrightness: store.state.settings.readerBrightness ?? 1, readerContrast: store.state.settings.readerContrast ?? 1 };
    for (const [key, title, min, max] of [['readerBrightness', labels.brightness, .4, 1.2], ['readerContrast', labels.contrast, .6, 1.6]]) {
      const field = document.createElement('label'); field.className = 'reader-appearance-field';
      const caption = document.createElement('span'); caption.textContent = title;
      const output = document.createElement('output'); output.textContent = `${Math.round(values[key] * 100)}%`;
      const slider = document.createElement('input'); slider.type = 'range'; slider.min = String(min); slider.max = String(max); slider.step = '.05'; slider.value = String(values[key]); slider.setAttribute('aria-label', title);
      slider.addEventListener('input', () => { values[key] = Number(slider.value); output.textContent = `${Math.round(values[key] * 100)}%`; applyAppearance(values); });
      slider.addEventListener('change', () => saveAppearance({ [key]: values[key] }));
      field.append(caption, output, slider); menu.append(field);
    }
    const backgrounds = document.createElement('div'); backgrounds.className = 'reader-background-options row'; backgrounds.setAttribute('role', 'group'); backgrounds.setAttribute('aria-label', labels.background);
    for (const background of ['black', 'paper', 'sepia']) {
      const button = popupButton(backgrounds, labels[background], () => {
        values.readerBackground = background; saveAppearance({ readerBackground: background });
        for (const sibling of backgrounds.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === button));
      });
      button.setAttribute('aria-pressed', String(values.readerBackground === background));
    }
    const resistanceField = document.createElement('label'); resistanceField.className = 'reader-appearance-field reader-swipe-resistance';
    const resistanceCaption = document.createElement('span'); resistanceCaption.textContent = text().swipeResistance;
    const resistanceOutput = document.createElement('output');
    const resistanceSlider = document.createElement('input'); resistanceSlider.id = 'reader-swipe-resistance'; resistanceSlider.type = 'range'; resistanceSlider.min = '1'; resistanceSlider.max = '5'; resistanceSlider.step = '1'; resistanceSlider.value = String(swipeResistance()); resistanceSlider.setAttribute('aria-label', text().swipeResistance);
    const describeResistance = () => { const label = text().swipeLevels[Number(resistanceSlider.value) - 1]; resistanceOutput.textContent = `${resistanceSlider.value} · ${label}`; resistanceSlider.setAttribute('aria-valuetext', label); };
    describeResistance(); resistanceSlider.addEventListener('input', describeResistance);
    resistanceSlider.addEventListener('change', () => {
      try { store.setSettings({ readerSwipeResistance: Number(resistanceSlider.value) }); checkSaved(); observePersistence(); notify(); }
      catch (error) { statusMessage(error?.message || text().storage, true); }
    });
    resistanceField.append(resistanceCaption, resistanceOutput, resistanceSlider);
    const navigationField = document.createElement('label'); navigationField.className = 'reader-navigation-setting'; navigationField.textContent = text().navigationButtons;
    const navigationSelect = document.createElement('select'); navigationSelect.id = 'reader-navigation-seconds';
    for (const seconds of [0, 3, 5, 8]) {
      const option = document.createElement('option'); option.value = String(seconds); option.textContent = seconds ? text().navigationDelay(seconds) : text().navigationOff; navigationSelect.append(option);
    }
    navigationSelect.value = String(navigationSeconds());
    navigationSelect.addEventListener('change', () => {
      try { store.setSettings({ readerNavigationSeconds: Number(navigationSelect.value) }); checkSaved(); observePersistence(); notify(); syncQuickNavigation(); }
      catch (error) { statusMessage(error?.message || text().storage, true); }
    });
    navigationField.append(navigationSelect);
    const actions = document.createElement('div'); actions.className = 'row reader-popup-footer';
    popupButton(actions, labels.reset, () => { saveAppearance({ readerBackground: 'black', readerBrightness: 1, readerContrast: 1 }); chooseAppearance(); });
    popupButton(actions, labels.close, () => { saveAppearance(values); hidePopup(); });
    const turns = turnLabels();
    const animationField = document.createElement('label'); animationField.className = 'reader-navigation-setting'; animationField.textContent = turns.animation;
    const animationSelect = document.createElement('select'); animationSelect.id = 'reader-page-animation';
    for (const value of ['slide', 'fade', 'none']) { const option = document.createElement('option'); option.value = value; option.textContent = turns[value]; animationSelect.append(option); }
    animationSelect.value = pageAnimation(); animationField.append(animationSelect);
    const durationField = document.createElement('label'); durationField.className = 'reader-navigation-setting'; durationField.textContent = turns.speed;
    const durationSelect = document.createElement('select'); durationSelect.id = 'reader-page-duration';
    [240, 420, 650].forEach((value, index) => { const option = document.createElement('option'); option.value = String(value); option.textContent = turns.speeds[index]; durationSelect.append(option); });
    durationSelect.value = String(pageDuration()); durationSelect.disabled = pageAnimation() === 'none'; durationField.append(durationSelect);
    animationSelect.addEventListener('change', () => { saveAppearance({ readerPageAnimation: animationSelect.value }); durationSelect.disabled = animationSelect.value === 'none'; });
    durationSelect.addEventListener('change', () => saveAppearance({ readerPageDuration: Number(durationSelect.value) }));
    const overviewField = document.createElement('label'); overviewField.className = 'reader-navigation-setting';
    overviewField.textContent = language() === 'pt-BR' ? 'Panel view: mostrar a página inteira depois do último quadro' : language() === 'es' ? 'Por viñeta: mostrar la página completa tras la última viñeta' : 'Panel view: show the whole page after the last panel';
    const overviewSelect = document.createElement('select'); overviewSelect.id = 'reader-overview';
    for (const [value, label] of [['on', language() === 'pt-BR' ? 'Sim' : language() === 'es' ? 'Sí' : 'On'], ['off', language() === 'pt-BR' ? 'Não' : 'Off']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; overviewSelect.append(option); }
    overviewSelect.value = store.state.settings.readerOverview === false ? 'off' : 'on'; overviewField.append(overviewSelect);
    overviewSelect.addEventListener('change', () => saveAppearance({ readerOverview: overviewSelect.value === 'on' }));
    const awakeField = document.createElement('label'); awakeField.className = 'reader-navigation-setting';
    awakeField.textContent = language() === 'pt-BR' ? 'Manter a tela acesa durante a leitura' : language() === 'es' ? 'Mantener la pantalla encendida al leer' : 'Keep the screen on while reading';
    const awakeSelect = document.createElement('select'); awakeSelect.id = 'reader-keep-awake';
    for (const [value, label] of [['on', language() === 'pt-BR' ? 'Sim (apaga após 15 min sem toque)' : language() === 'es' ? 'Sí (se apaga tras 15 min sin tocar)' : 'On (sleeps after 15 min without a touch)'], ['off', language() === 'pt-BR' ? 'Não' : 'Off']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; awakeSelect.append(option); }
    awakeSelect.value = keepAwakeEnabled() ? 'on' : 'off'; awakeField.append(awakeSelect);
    awakeSelect.addEventListener('change', () => { saveAppearance({ readerKeepAwake: awakeSelect.value === 'on' }); if (keepAwakeEnabled() && comic) keepAwake.start(); else keepAwake.stop(); });
    const tipField = document.createElement('label'); tipField.className = 'reader-navigation-setting'; tipField.textContent = tipWords().notices;
    const tipSelect = document.createElement('select'); tipSelect.id = 'reader-tip-notices';
    for (const [value, label] of [['on', tipWords().on], ['off', tipWords().off]]) { const option = document.createElement('option'); option.value = value; option.textContent = label; tipSelect.append(option); }
    tipSelect.value = tipNotices() ? 'on' : 'off'; tipField.append(tipSelect);
    tipSelect.addEventListener('change', () => { saveAppearance({ readerTipNotices: tipSelect.value === 'on' }); if (!tipNotices()) { clearTimeout(tipNoteTimer); tipNote.hidden = true; } });
    const turnField = document.createElement('label'); turnField.className = 'reader-navigation-setting'; turnField.textContent = turnModeLabels().title;
    const turnSelect = document.createElement('select'); turnSelect.id = 'reader-turn-mode';
    for (const value of ['both', 'swipe', 'tap']) { const option = document.createElement('option'); option.value = value; option.textContent = turnModeLabels()[value]; turnSelect.append(option); }
    turnSelect.value = turnBy().mode; turnField.append(turnSelect);
    turnSelect.addEventListener('change', () => {
      try { store.setSettings({ readerTurnMode: turnSelect.value }); checkSaved(); observePersistence(); notify(); }
      catch (error) { statusMessage(error?.message || text().storage, true); }
    });
    // Quick menu (optional): a two-finger tap opens it; and the buttons in it (shown when it is on).
    const quick = quickLabels(), again = id => chooseAppearance({ scroll: menu.scrollTop, focus: id });
    const quickField = document.createElement('label'); quickField.className = 'reader-navigation-setting'; quickField.textContent = quick.setting;
    const quickSelect = document.createElement('select'); quickSelect.id = 'reader-quick-menu';
    for (const [value, label] of [['off', quick.none], ['on', quick.opens]]) { const option = document.createElement('option'); option.value = value; option.textContent = label; quickSelect.append(option); }
    quickSelect.value = quickMenuOn() ? 'on' : 'off'; quickField.append(quickSelect);
    const quickNote = document.createElement('p'); quickNote.className = 'reader-popup-note reader-quick-note'; quickNote.textContent = quick.note;
    quickSelect.addEventListener('change', () => {
      try { store.setSettings({ readerQuickMenu: quickSelect.value === 'on' }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      again('reader-quick-menu');
    });
    const quickChoices = document.createElement('div'); quickChoices.className = 'reader-quick-choices';
    if (quickMenuOn()) {
      const chosen = quickActions(store.state.settings.readerQuickActions), names = quickNames();
      const caption = document.createElement('p'); caption.className = 'reader-quick-choices-title'; caption.textContent = quick.choose;
      const group = document.createElement('div'); group.className = 'row'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', quick.choose);
      for (const action of QUICK_ACTIONS) {
        const on = chosen.includes(action), button = popupButton(group, names[action], () => {
          try { store.setSettings({ readerQuickActions: toggleQuickAction(chosen, action) }); checkSaved(); observePersistence(); }
          catch (error) { statusMessage(error?.message || text().storage, true); return; }
          again(`reader-quick-choice-${action}`);
        });
        button.id = `reader-quick-choice-${action}`; button.setAttribute('aria-pressed', String(on)); button.disabled = !on && chosen.length >= QUICK_MAX;
      }
      quickChoices.append(caption, group);
    }
    // Crop borders: off unless chosen here; the page is shown again at once.
    const cropField = document.createElement('label'); cropField.className = 'reader-navigation-setting';
    cropField.textContent = language() === 'pt-BR' ? 'Cortar bordas: tira as margens pretas ou brancas em volta da página, para o desenho ficar maior' : language() === 'es' ? 'Recortar bordes: quita los márgenes negros o blancos alrededor de la página, para ver el dibujo más grande' : 'Crop borders: cuts off plain black or white margins around the page, so the art is bigger';
    const cropSelect = document.createElement('select'); cropSelect.id = 'reader-crop-borders';
    for (const [value, label] of [['off', language() === 'pt-BR' ? 'Não' : 'Off'], ['on', language() === 'pt-BR' ? 'Sim' : language() === 'es' ? 'Sí' : 'On']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; cropSelect.append(option); }
    cropSelect.value = cropBordersOn() ? 'on' : 'off'; cropField.append(cropSelect);
    cropSelect.addEventListener('change', () => {
      saveAppearance({ readerCropBorders: cropSelect.value === 'on' });
      if (!book || currentPage < 0) return;
      clearDecoded(); void showPage(currentPage, basePanel(), { targetOverview: overview });
    });
    menu.append(backgrounds, cropField, turnField, quickField, quickNote, quickChoices, resistanceField, navigationField, animationField, durationField, overviewField, awakeField, tipField, actions);
    if (scroll > 0) menu.scrollTop = scroll;
    if (focus) menu.querySelector(`#${CSS.escape(focus)}`)?.focus({ preventScroll: true }); else menu.querySelector('input')?.focus({ preventScroll: true });
  }
  function savePanelLayout(rects) {
    try { store.setPanels(comic.id, currentPage, wholePanels(rects, currentCrop)); checkSaved(); observePersistence(); notify(); if (storageWarning) statusMessage('', true); return !storageWarning; }
    catch (error) { statusMessage(error?.message || text().storage, true); return false; }
  }
  function cancelAnalysis() {
    analysisGeneration++; analysisController?.abort(); analysisController = undefined; analysisPending = false;
    dialog.classList.remove('reader-analyzing');
  }
  async function obtainPagePanels({ force = false, signal, imageElement = image } = {}) {
    if (!force && storedPanels().length) { guidedMode = 'panels'; guidedFallbackPage = -1; return storedPanels(); }
    cancelAnalysis();
    const controller = new AbortController(); analysisController = controller; analysisPending = true;
    const generation = analysisGeneration, mySession = serial, myPage = pageSerial, page = currentPage, id = comic.id;
    const valid = () => !controller.signal.aborted && generation === analysisGeneration && serial === mySession && pageSerial === myPage && currentPage === page && comic?.id === id && guided;
    const parents = [signal, sessionController?.signal].filter(Boolean), cancel = () => controller.abort();
    for (const parent of parents) { if (parent.aborted) controller.abort(); else parent.addEventListener('abort', cancel, { once: true }); }
    dialog.classList.add('reader-analyzing'); statusMessage(guidedLabels().analyzing);
    try {
      const result = await analyzePagePanels(imageElement, { signal: controller.signal, direction: rtl() ? 'rtl' : 'ltr' });
      if (!valid()) throw abortError();
      // A manually saved layout that appeared during analysis takes precedence.
      if (!force && storedPanels().length) { guidedMode = 'panels'; guidedFallbackPage = -1; return storedPanels(); }
      if (result.confidence === 'high' && result.panels?.length) {
        store.setPanels(id, page, wholePanels(result.panels, currentCrop)); checkSaved(); observePersistence(); notify();
        guidedMode = 'panels'; guidedFallbackPage = -1; return storedPanels();
      }
      // Never replace manual corrections with an uncertain result or a made-up
      // grid. Existing layouts remain stored even after an uncertain recheck.
      guidedMode = 'whole'; guidedFallbackPage = page; return [];
    } catch (error) {
      if (!valid() || controller.signal.aborted || error?.name === 'AbortError') throw abortError();
      guidedMode = 'whole'; guidedFallbackPage = page; return [];
    } finally {
      for (const parent of parents) parent.removeEventListener('abort', cancel);
      if (analysisController === controller) { analysisController = undefined; analysisPending = false; dialog.classList.remove('reader-analyzing'); }
    }
  }
  async function enableGuided({ force = false } = {}) {
    if (!book || currentPage < 0 || editing || loading) return;
    hidePopup(); panMode = false; overview = false; guided = true; store.setSettings({ readerGuided: true }); checkSaved(); observePersistence();
    setImmersive(true, { requestScreen: true });
    const mySession = serial, myPage = pageSerial, selectedPanel = basePanel();
    loading = true; positionCommitted = false; activity(true); updateControls();
    try {
      const balloonsReady = balloonsSoon(currentPage, image);
      const rects = await obtainPagePanels({ force });
      if (serial !== mySession || pageSerial !== myPage || !guided) return;
      await balloonsReady;
      if (serial !== mySession || pageSerial !== myPage || !guided) return;
      const count = panels().length;
      panel = readableTarget() ? stepIndex(selectedPanel) : resolvePanelIndex(selectedPanel, count); if (partsPage()) overview = panel === 0; laidSteps = null; loading = false; positionCommitted = true; updateControls(); layoutPage({ smooth: true }); persist(); normalStatus(); activity(false); wakeRestore();
      if (rects.length) showHint(guidedLabels().detected(stepPosition(panels(), 0).panels), 3500);
      else if (count) showHint(plusLabels().partsHint, 3500);
      else showHint(guidedLabels().fallback, 6500);
      schedulePrefetch();
    } catch (error) {
      if (serial !== mySession || pageSerial !== myPage || error?.name === 'AbortError') return;
      loading = false; guidedMode = 'whole'; guidedFallbackPage = currentPage; panel = 0; overview = partsPage(); positionCommitted = true; laidSteps = null;
      activity(false); updateControls(); layoutPage(); persist(); normalStatus();
      if (partsPage()) showHint(plusLabels().partsHint, 3500); else showHint(guidedLabels().fallback, 6500);
      schedulePrefetch();
    }
  }
  function disableGuided() {
    cancelAnalysis(); cancelCamera(); guided = false; overview = false; guidedFallbackPage = -1; panel = 0;
    store.setSettings({ readerGuided: false }); checkSaved(); observePersistence();
    positionCommitted = true; updateControls(); layoutPage(); persist(); normalStatus();
  }
  // `scroll` and `focus` (an id): where the menu was, when it opens again after a switch in it.
  function choosePanelOptions({ scroll = 0, focus = '' } = {}) {
    if (!book || loading || currentPage < 0) return;
    setImmersive(false); const labels = guidedLabels(), menu = makePopup(labels.options);
    // A switch here takes effect at once and the menu stays open where it was (Done closes it);
    // actions (Edit panels, Detect again, Show whole page, a voice test) still close it.
    const reopen = (place, id) => { if (!popup && dialog.open && book && !loading && !editing && currentPage >= 0) choosePanelOptions({ scroll: place, focus: id }); };
    const switched = (id, apply) => { const place = menu.scrollTop; hidePopup(); apply(); reopen(place, id); };
    const heading = document.createElement('h3'); heading.textContent = labels.options;
    const note = document.createElement('p'); note.textContent = labels.detectNote; note.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;';
    const controls = document.createElement('div'); controls.className = 'row'; menu.append(heading, note, controls);
    popupButton(controls, labels.edit, startEditing, true);
    popupButton(controls, labels.detect, () => enableGuided({ force: true }));
    popupButton(controls, labels.whole, () => { hidePopup(); disableGuided(); });
    popupButton(controls, labels.cancel, hidePopup); controls.querySelector('button')?.focus({ preventScroll: true });
    const spreadLabel = language() === 'pt-BR' ? 'Página dupla na horizontal' : language() === 'es' ? 'Página doble en horizontal' : 'Two pages in landscape';
    const spreadNote = document.createElement('p'); spreadNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    spreadNote.textContent = language() === 'pt-BR' ? 'Com o iPad deitado e "Página inteira", mostra duas páginas lado a lado, como uma revista aberta.' : language() === 'es' ? 'Con el iPad en horizontal y "Página completa", muestra dos páginas lado a lado.' : 'With the iPad in landscape and Whole page fit, shows facing pages side by side.';
    const spreadRow = document.createElement('div'); spreadRow.className = 'row'; menu.append(spreadNote, spreadRow);
    const toggle = popupButton(spreadRow, `${spreadLabel}: ${spreadEnabled() ? (language() === 'en' ? 'On' : 'Ligada'.replace('Ligada', language() === 'es' ? 'Activada' : 'Ligada')) : (language() === 'en' ? 'Off' : language() === 'es' ? 'Desactivada' : 'Desligada')}`, () => {
      store.setSettings({ readerSpread: !spreadEnabled() }); checkSaved();
      const place = menu.scrollTop; hidePopup(); void showPage(currentPage, basePanel()).then(() => reopen(place, 'reader-spread-toggle'));
    }, spreadEnabled());
    toggle.id = 'reader-spread-toggle'; toggle.setAttribute('aria-pressed', String(spreadEnabled()));
    // Enhanced guided view: off unless chosen here, kept on this device.
    const plus = plusLabels(), plusNote = document.createElement('p'); plusNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    plusNote.textContent = plus.note;
    const plusRow = document.createElement('div'); plusRow.className = 'row'; menu.append(plusNote, plusRow);
    const plusToggle = popupButton(plusRow, `${plus.title}: ${guidedPlus() ? plus.on : plus.off}`, () => {
      try { store.setSettings({ readerGuidedPlus: !guidedPlus() }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      switched('reader-guided-plus-toggle', applyGuidedPlus);
    }, guidedPlus());
    plusToggle.id = 'reader-guided-plus-toggle'; plusToggle.setAttribute('aria-pressed', String(guidedPlus()));
    // Readable balloons: off unless chosen here, kept on this device.
    const readable = readableLabels(), readableNote = document.createElement('p'); readableNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    readableNote.textContent = readable.note;
    const readableField = document.createElement('label'); readableField.className = 'reader-navigation-setting'; readableField.textContent = readable.title;
    const readableSelect = document.createElement('select'); readableSelect.id = 'reader-readable-balloons';
    for (const value of ['off', 'normal', 'large', 'xlarge']) { const option = document.createElement('option'); option.value = value; option.textContent = readable[value]; readableSelect.append(option); }
    readableSelect.value = store.state.settings.readerReadableBalloons || 'off'; readableField.append(readableSelect); menu.append(readableNote, readableField);
    readableSelect.addEventListener('change', () => {
      const before = guided && !editing && !overview ? panels()[panel] : null, beforeSteps = guided && !editing ? stepsKey(panels()) : null;
      try { store.setSettings({ readerReadableBalloons: readableSelect.value }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      applyReadable(before, beforeSteps);
    });
    // Read aloud: off unless chosen here, kept on this device.
    const aloudText = aloudLabels(), aloudNote = document.createElement('p'); aloudNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    aloudNote.textContent = aloudText.note;
    const aloudRow = document.createElement('div'); aloudRow.className = 'row'; menu.append(aloudNote, aloudRow);
    const aloudToggle = popupButton(aloudRow, `${aloudText.title}: ${readAloudEnabled() ? aloudText.on : aloudText.off}`, () => {
      try { store.setSettings({ readerReadAloud: !readAloudEnabled() }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      switched('reader-read-aloud-toggle', () => {
        if (!readAloudEnabled()) { stopAloud({ why: 'read aloud switched off' }); backgroundStop(); natural?.dispose(); natural = null; } updateControls();
        if (readAloudEnabled()) showVoiceNote(aloudText.ready, 5000);
      });
    }, readAloudEnabled());
    aloudToggle.id = 'reader-read-aloud-toggle'; aloudToggle.setAttribute('aria-pressed', String(readAloudEnabled()));
    // Its extras: natural voices, music and sound effects (each off at first).
    if (readAloudEnabled()) {
      const extras = extrasLabels();
      for (const [id, setting, title, note, isOn] of [['reader-natural-voice-toggle', 'readerNaturalVoice', extras.voices, extras.voicesNote, naturalOn], ['reader-music-toggle', 'readerMusic', extras.music, extras.musicNote, musicOn], ['reader-sound-effects-toggle', 'readerSoundEffects', extras.effects, extras.effectsNote, effectsOn]]) {
        const extraNote = document.createElement('p'); extraNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:12px;'; extraNote.textContent = note;
        const extraRow = document.createElement('div'); extraRow.className = 'row'; menu.append(extraNote, extraRow);
        const extraToggle = popupButton(extraRow, `${title}: ${isOn() ? aloudText.on : aloudText.off}`, () => {
          try { store.setSettings({ [setting]: !isOn() }); checkSaved(); observePersistence(); }
          catch (error) { statusMessage(error?.message || text().storage, true); return; }
          switched(id, () => applyExtras(setting));
        }, isOn());
        extraToggle.id = id; extraToggle.setAttribute('aria-pressed', String(isOn()));
        // Natural voices: how they are doing, and a quick way to hear them.
        if (setting === 'readerNaturalVoice' && isOn()) {
          const test = popupButton(extraRow, extras.test, () => { hidePopup(); void testVoices(); });
          test.id = 'reader-natural-voice-test';
          const status = document.createElement('p'); status.id = 'reader-natural-voice-status'; status.style.cssText = 'font-size:12px;color:#e3ecf5;line-height:1.5;margin:8px 0 0;';
          status.textContent = voiceStatus(); menu.append(status);
        }
      }
      // Voice speed: for every voice (natural or the device's own).
      const speedNote = document.createElement('p'); speedNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;'; speedNote.textContent = extras.speedNote;
      const speedField = document.createElement('label'); speedField.className = 'reader-appearance-field reader-voice-speed';
      const speedCaption = document.createElement('span'); speedCaption.textContent = extras.speed;
      const speedOutput = document.createElement('output'); speedOutput.id = 'reader-voice-speed-value'; speedOutput.textContent = speedText(voiceSpeed());
      const speedSlider = document.createElement('input'); speedSlider.id = 'reader-voice-speed'; speedSlider.type = 'range'; speedSlider.min = '.75'; speedSlider.max = '1.5'; speedSlider.step = '.05'; speedSlider.value = String(voiceSpeed()); speedSlider.setAttribute('aria-label', extras.speed);
      speedSlider.addEventListener('input', () => { speedOutput.textContent = speedText(Number(speedSlider.value)); });
      speedSlider.addEventListener('change', () => {
        try { store.setSettings({ readerVoiceSpeed: Number(speedSlider.value) }); checkSaved(); observePersistence(); }
        catch (error) { statusMessage(error?.message || text().storage, true); }
      });
      speedField.append(speedCaption, speedOutput, speedSlider); menu.append(speedNote, speedField);
      // Listening without looking: with the screen off (phones), or always.
      const listening = [['reader-describe-toggle', 'readerDescribe', extras.describe, extras.describeNote, describeOn]];
      if (backgroundListeningSupported()) listening.unshift(['reader-screen-off-toggle', 'readerScreenOff', extras.screenOff, extras.screenOffNote, screenOffOn]);
      for (const [id, setting, title, note, isOn] of listening) {
        const listenNote = document.createElement('p'); listenNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;'; listenNote.textContent = note;
        const listenRow = document.createElement('div'); listenRow.className = 'row'; menu.append(listenNote, listenRow);
        const listenToggle = popupButton(listenRow, `${title}: ${isOn() ? aloudText.on : aloudText.off}`, () => {
          try { store.setSettings({ [setting]: !isOn() }); checkSaved(); observePersistence(); }
          catch (error) { statusMessage(error?.message || text().storage, true); return; }
          switched(id, () => applyExtras(setting));
        }, isOn());
        listenToggle.id = id; listenToggle.setAttribute('aria-pressed', String(isOn()));
      }
      // The lock screen (padlock next to Listen): how it works.
      const lockNote = document.createElement('p'); lockNote.id = 'reader-lock-note'; lockNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;'; lockNote.textContent = lockLabels().note; menu.append(lockNote);
    }
    // Balloon translator: off unless chosen here, kept on this device.
    const words = translateLabels(), translateNote = document.createElement('p'); translateNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    translateNote.textContent = words.note;
    const translateRow = document.createElement('div'); translateRow.className = 'row'; menu.append(translateNote, translateRow);
    const translateToggle = popupButton(translateRow, `${words.title}: ${translateOn() ? aloudText.on : aloudText.off}`, () => {
      try { store.setSettings({ readerTranslate: !translateOn() }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      switched('reader-translate-toggle', applyTranslate);
    }, translateOn());
    translateToggle.id = 'reader-translate-toggle'; translateToggle.setAttribute('aria-pressed', String(translateOn()));
    // Enlarge balloons: off unless chosen here, kept on this device.
    const enlarge = enlargeLabels(), enlargeNote = document.createElement('p'); enlargeNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;';
    enlargeNote.textContent = enlarge.note;
    const enlargeRow = document.createElement('div'); enlargeRow.className = 'row';
    const enlargeToggle = popupButton(enlargeRow, `${enlarge.title}: ${enlargeOn() ? enlarge.on : enlarge.off}`, () => {
      try { store.setSettings({ readerEnlargeBalloons: !enlargeOn() }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      switched('reader-enlarge-toggle', applyEnlarge);
    }, enlargeOn());
    enlargeToggle.id = 'reader-enlarge-toggle'; enlargeToggle.setAttribute('aria-pressed', String(enlargeOn()));
    const languageField = (id, title, value, setting) => {
      const field = document.createElement('label'); field.className = 'reader-navigation-setting'; field.textContent = title;
      const select = document.createElement('select'); select.id = id;
      for (const [choice, label] of TRANSLATE_CHOICES) { const option = document.createElement('option'); option.value = choice; option.textContent = label; select.append(option); }
      select.value = value; field.append(select); menu.append(field);
      select.addEventListener('change', () => {
        try { store.setSettings({ [setting]: select.value }); checkSaved(); observePersistence(); }
        catch (error) { statusMessage(error?.message || text().storage, true); }
      });
    };
    if (translateOn()) languageField('reader-translate-to', words.into, translateTo(), 'readerTranslateTo');
    // Who is this?: off unless chosen here, kept on this device.
    const who = whoWords(), whoNote = document.createElement('p'); whoNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;'; whoNote.textContent = who.note;
    const whoRow = document.createElement('div'); whoRow.className = 'row'; menu.append(whoNote, whoRow);
    const whoToggle = popupButton(whoRow, `${who.title} ${whoOn() ? who.on : who.off}`, () => {
      try { store.setSettings({ readerWho: !whoOn() }); checkSaved(); observePersistence(); }
      catch (error) { statusMessage(error?.message || text().storage, true); return; }
      switched('reader-who-toggle', applyTranslate);
    }, whoOn());
    whoToggle.id = 'reader-who-toggle'; whoToggle.setAttribute('aria-pressed', String(whoOn()));
    if (whoOn()) languageField('reader-who-language', who.into, whoInto(), 'readerWhoLanguage');
    menu.append(enlargeNote, enlargeRow);
    // Balloon by balloon (with Enlarge balloons on): off, by tapping the corners, or by itself.
    if (enlargeOn()) {
      const steps = stepLabels();
      const stepsNote = document.createElement('p'); stepsNote.style.cssText = 'font-size:12px;color:#bac8d7;line-height:1.6;margin-top:14px;'; stepsNote.textContent = steps.note;
      const choiceField = (id, title, choices, value, setting) => {
        const field = document.createElement('label'); field.className = 'reader-navigation-setting'; field.textContent = title;
        const select = document.createElement('select'); select.id = id;
        for (const [option, label] of choices) { const item = document.createElement('option'); item.value = option; item.textContent = label; select.append(item); }
        select.value = value; field.append(select);
        select.addEventListener('change', () => {
          try { store.setSettings({ [setting]: select.value }); checkSaved(); observePersistence(); }
          catch (error) { statusMessage(error?.message || text().storage, true); return; }
          if (setting === 'readerBalloonSteps') balloonStepper.reset();
        });
        return field;
      };
      menu.append(stepsNote,
        choiceField('reader-balloon-steps', steps.title, [['off', steps.off], ['tap', steps.tap], ['auto', steps.auto]], stepsMode(), 'readerBalloonSteps'),
        choiceField('reader-balloon-pause', steps.pause, [['short', steps.short], ['medium', steps.medium], ['long', steps.long]], store.state.settings.readerBalloonPause || 'medium', 'readerBalloonPause'),
        choiceField('reader-balloon-speed', steps.speed, [['slow', steps.slow], ['normal', steps.normal], ['fast', steps.fast]], store.state.settings.readerBalloonSpeed || 'normal', 'readerBalloonSpeed'));
    }
    // Done: always in view at the bottom of the menu, however far down it is scrolled.
    const footer = document.createElement('div'); footer.className = 'row reader-popup-footer'; menu.append(footer);
    popupButton(footer, featureText().close, hidePopup).id = 'reader-panel-options-done';
    if (scroll > 0) menu.scrollTop = scroll;
    if (focus) menu.querySelector(`#${CSS.escape(focus)}`)?.focus({ preventScroll: true });
  }
  // Switching the enhanced guided view takes effect on the page being read:
  // a page without panels changes between parts and the whole page at once.
  function applyGuidedPlus() {
    // Outside Panel view the page is left exactly where it is.
    if (!book || currentPage < 0 || loading || editing || !guided) { updateControls(); return; }
    if (guidedFallbackPage === currentPage) { panel = 0; overview = partsPage(); }
    layoutPage(); persist(); updateControls(); normalStatus();
    if (partsPage()) showHint(plusLabels().partsHint, 3500);
  }
  // ---- Read aloud: the balloons of each step are read, then the reader moves on ----
  const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
  const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';
  const LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h.5A1.5 1.5 0 0 1 19 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.5 10zm2.2 0h5.6V7.5a2.8 2.8 0 0 0-5.6 0z" fill="currentColor"/></svg>';
  const speaker = createSpeaker(), scriptDisk = new ScriptDisk();
  const aloud = { on: false, key: '', token: 0, poll: undefined, scripts: new Map(), prefetching: new Map(), scene: null, noted: false, nextVoices: [], nextScript: null, current: null, language: '', beat: 0, heardPage: -1 };
  // Extras: music and sounds made on the device, and natural (AI) voices.
  const soundscape = createSoundscape(), cast = createCast();
  let natural = null, castComic = '', voiceNotice = false;
  function naturalEngine() {
    if (!naturalOn() || !naturalVoiceSupported()) return null;
    if (!natural) {
      const engine = createNaturalVoice();
      engine.onChange(({ state, loaded, total, preparing }) => {
        if (engine !== natural || !dialog.open) return;
        const extras = extrasLabels();
        if (state === 'loading') { voiceNotice = true; showVoiceNote(preparing || !total ? extras.preparingVoices : extras.downloading(Math.min(99, Math.floor(loaded / total * 100))), 120000); }
        else if (state === 'ready' && voiceNotice) { voiceNotice = false; showVoiceNote(extras.voicesReady, 3000); }
        else if (state === 'failed') { voiceNotice = false; showVoiceNote(extras.voicesFailed(engine.failure), 12000); noteAloud('voices failed', { why: engine.failure, hidden: screenHidden() }); }
      });
      natural = engine;
    }
    return natural;
  }
  function startVoices() {
    const engine = naturalEngine();
    if (!engine) return null;
    if (engine.state === 'idle') { try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch {} }
    engine.load().catch(() => {});
    return engine;
  }
  function voiceStatus() {
    const extras = extrasLabels(), engine = natural;
    if (!naturalVoiceSupported()) return extras.statusFailed('');
    if (!engine || engine.state === 'idle') return extras.statusIdle;
    if (engine.state === 'failed') return extras.statusFailed(engine.failure);
    if (engine.state === 'ready') return extras.statusReady;
    const { loaded, total, preparing } = engine.progress;
    return preparing ? extras.statusPreparing : extras.statusLoading(Math.min(99, Math.floor(loaded / (total || 1) * 100)));
  }
  // "Test voice": two short lines (a man, then a woman) in the natural voices.
  async function testVoices() {
    const extras = extrasLabels();
    if (aloud.on) stopAloud();
    soundscape.resume();
    const engine = startVoices();
    if (!engine) { showVoiceNote(extras.voicesFailed(''), 8000); return; }
    try {
      await engine.load();
      const lines = [{ voice: 'man', speaker: 'test man', text: 'Hi! This is how the natural voices sound in your comics.' }, { voice: 'woman', speaker: 'test woman', text: 'And this is another voice, for the women in your stories.' }];
      for (const [index, line] of lines.entries()) {
        const plan = voicePlan({ kind: 'speech', tone: 'normal', ...line }, index ? CAST.woman[0] : CAST.man[0], { speed: voiceSpeed() });
        if (!index) showVoiceNote(extras.preparingVoices, 8000);
        const audio = await engine.synth(line.text, plan);
        if (aloud.on || !dialog.open) return;
        if (!index) voiceNote.hidden = true;
        await soundscape.playVoice(audio.samples, audio.sampleRate, plan);
      }
    } catch (error) { if (error?.name !== 'AbortError') showVoiceNote(extras.voicesFailed(engine.failure || error?.message || ''), 12000); }
  }
  // A switch changed in Panel options: takes effect at once.
  function applyExtras(setting) {
    soundscape.music = musicOn(); soundscape.effects = effectsOn();
    if (setting === 'readerNaturalVoice') {
      if (naturalOn()) { if (!startVoices()) showVoiceNote(extrasLabels().voicesFailed(''), 8000); }
      else { natural?.dispose(); natural = null; voiceNotice = false; }
    }
    if (aloud.on && aloud.scene) { soundscape.resume(); soundscape.setScene(aloud.scene); }
    if (setting === 'readerScreenOff') { if (aloud.on && screenOffActive()) backgroundStart(); else backgroundStop(); }
  }
  // Listening with the screen off: the lock screen shows the comic and its page,
  // with play, pause and page buttons.
  const background = createBackgroundListening();
  function mediaInfo() {
    const count = book?.pageCount || 0, page = (spreadPages.length > 1 ? spreadPages[0] : currentPage) + 1;
    let artwork = [];
    try { artwork = [{ src: new URL('icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }]; } catch { /* No picture. */ }
    return { title: comic?.metadata?.title || comic?.name || 'CloudPanels', subtitle: count && page > 0 ? extrasLabels().mediaPage(page, count) : '', artwork };
  }
  const mediaActions = {
    play: () => { if (!aloud.on) startAloud(); },
    pause: () => { if (aloud.on) stopAloud({ why: 'paused from the lock screen or another app' }); },
    stop: () => { if (aloud.on) stopAloud({ why: 'stopped from the lock screen' }); },
    nexttrack: () => turnWhileListening(1),
    previoustrack: () => turnWhileListening(-1),
  };
  function backgroundStart() {
    if (!screenOffActive()) return;
    soundscape.resume(); soundscape.keepAlive(true);
    background.start({ ...mediaInfo(), actions: mediaActions });
    // The whole comic comes to this device's memory now (up to 300 MB), so the
    // pages no longer need the internet while the screen is off.
    try { void rangeBuffer?.loadWhole?.().catch?.(() => {}); } catch { /* Pages are read as before. */ }
  }
  function backgroundStop() { soundscape.keepAlive(false); background.stop(); }
  // Lock-screen page buttons: the page changes and reading goes on from its start.
  function turnWhileListening(delta) {
    if (!book || !comic || currentPage < 0 || loading || editing) return;
    const last = spreadPages.length > 1 ? spreadPages[spreadPages.length - 1] : currentPage, target = delta > 0 ? last + 1 : currentPage - 1;
    if (target < 0 || target >= book.pageCount) return;
    hidePopup(); aloud.token++; aloud.key = ''; speaker.cancel(); soundscape.stopVoices();
    void showPage(target, 0);
  }
  const aloudPosition = () => `${serial}:${shownSerial}:${currentPage}:${panel}:${overview}:${guided}:${stepsVersion}`;
  const aloudWait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let listenState = '';
  function syncListenButtons() {
    const ready = readAloudEnabled() && Boolean(comic) && !editing, labels = aloudLabels(), state = `${ready}:${aloud.on}:${language()}`;
    if (state === listenState) return;
    listenState = state;
    for (const button of [listenButton, listenFloat]) {
      button.hidden = !ready;
      button.innerHTML = `${aloud.on ? PAUSE_ICON : PLAY_ICON}<span>${aloud.on ? labels.pause : labels.listen}</span>`;
      button.setAttribute('aria-pressed', String(aloud.on)); button.setAttribute('aria-label', aloud.on ? labels.pause : labels.listen);
    }
    const lock = lockLabels();
    lockButton.hidden = !ready; lockButton.innerHTML = `${LOCK_ICON}<span>${lock.lock}</span>`; lockButton.setAttribute('aria-label', lock.aria);
    lockFloat.hidden = !ready; lockFloat.innerHTML = LOCK_ICON; lockFloat.setAttribute('aria-label', lock.aria); lockFloat.title = lock.aria;
  }
  function startAloud() {
    if (!readAloudEnabled() || !book || !comic) return;
    const labels = aloudLabels();
    if (!speaker.available() && !(naturalOn() && naturalVoiceSupported())) { showVoiceNote(labels.noVoice, 6000); return; }
    if (!assistantStore.key) { showVoiceNote(labels.noKey, 8000); return; }
    speaker.unlock();
    // The tap that starts reading is what lets the device play music and voices.
    if (musicOn() || effectsOn() || naturalOn()) { soundscape.music = musicOn(); soundscape.effects = effectsOn(); soundscape.resume(); }
    if (comic.id !== castComic) { cast.reset(); castComic = comic.id; aloud.language = ''; }
    startVoices(); aloud.noted = false; aloud.toldWaiting = false;
    aloud.on = true; aloud.key = ''; aloud.token++; aloud.beat = 0; aloud.heardPage = -1;
    clearInterval(aloud.poll); aloud.poll = setInterval(aloudTick, 200);
    backgroundStart();
    noteAloud('listen', { page: currentPage + 1, of: book.pageCount, format: comic.format, screenOff: screenOffActive(), natural: naturalOn(), describe: describeOn() });
    syncListenButtons(); aloudTick();
  }
  function stopAloud({ hint = '', why = 'paused' } = {}) {
    const playing = aloud.on;
    aloud.on = false; aloud.key = ''; aloud.token++; clearInterval(aloud.poll); aloud.poll = undefined;
    speaker.cancel(); soundscape.keepAlive(false); if (background.active) background.pause(); soundscape.stop(); natural?.only([]); aloud.scene = null; aloud.nextVoices = []; aloud.nextScript = null; aloud.current = null; syncListenButtons();
    if (playing) { listeningBeat(null); noteAloud('stop', { why, page: currentPage + 1, hidden: screenHidden() }); }
    if (playing && hint) showVoiceNote(hint, 4000);
    if (lockScreen.locked) lockScreen.update({ status: hint || lockWords().status });
  }
  function aloudReady() {
    return Boolean(dialog.open && book && comic && currentPage >= 0) && !loading && !turning && !analysisPending && positionCommitted && !editing && !popup && !pager && !cameraFrame && !gesture && !pinch;
  }
  function aloudTick() {
    if (!aloud.on) return;
    if (!dialog.open || !comic) { stopAloud({ why: 'reader closed' }); return; }
    // Every few seconds: where the reading is. If the phone closes the app,
    // its next start knows (Diagnostics) and can open this page again.
    if (Date.now() - aloud.beat > 15000) { aloud.beat = Date.now(); listeningBeat({ id: comic.id, page: currentPage + 1, hidden: screenHidden(), screenOff: screenOffActive() }); }
    if (!aloudReady()) return;
    const key = aloudPosition();
    if (key === aloud.key) return;
    aloud.key = key; void aloudPlay(key);
  }
  // A page's script: from memory, from this device, or read once by the AI.
  const scriptMemo = key => wantScenes() ? `${key}|scenes` : key;
  function aloudScript(page, { drawable, rects }) {
    const key = scriptKey(comic, page);
    if (!key) return Promise.reject(new Error(text().pageFailed));
    const describe = wantScenes(), memo = scriptMemo(key);
    const known = aloud.scripts.get(memo);
    if (known) return known;
    const promise = (async () => {
      const saved = await scriptDisk.get(key).catch(() => null);
      // A page read before the descriptions were wanted is read once more for them.
      if (saved && (saved.described || !describe)) { cast.learn(saved.lines); return saved; }
      if (!drawable?.complete || !(drawable.naturalWidth > 0)) throw new Error(text().pageFailed);
      const picture = pageImageForScript(drawable, rects), controller = new AbortController(), timer = setTimeout(() => controller.abort(), 90000);
      try {
        // The characters met so far go along, so names and voices stay the same from page to page.
        const script = await requestPageScript({ key: assistantStore.key, image: picture, panelCount: rects.length, panelsKey: panelsKeyOf(rects), direction: rtl() ? 'rtl' : 'ltr', describe, characters: cast.known(30), signal: controller.signal });
        cast.learn(script.lines);
        void scriptDisk.put(key, script).catch(() => {});
        return script;
      } finally { clearTimeout(timer); }
    })();
    aloud.scripts.set(memo, promise);
    promise.catch(() => { if (aloud.scripts.get(memo) === promise) aloud.scripts.delete(memo); });
    if (aloud.scripts.size > 300) aloud.scripts.delete(aloud.scripts.keys().next().value);
    return promise;
  }
  // The next page is read by the AI while this one is being listened to.
  // The next pages are read by the AI while this one is being listened to
  // (each once, however often it is asked for).
  function aloudPrefetch(page, { voices: makeVoices = true } = {}) {
    if (!book || !comic || page < 0 || page >= book.pageCount || spreadActive()) return null;
    const key = scriptKey(comic, page);
    if (!key) return null;
    const memo = scriptMemo(key), mine = serial, id = comic.id;
    let pending = aloud.scripts.get(memo) || aloud.prefetching.get(memo);
    if (!pending) {
      const entry = decodedEntry(page);
      if (!entry) return null;
      pending = entry.promise.then(async candidate => {
        if (mine !== serial || !aloud.on || comic?.id !== id) throw abortError();
        // In Panel view its panels are found first, on the device, exactly as
        // when the page is shown, so the AI sees them numbered.
        if (guided && !store.getPanels(id, page).length) {
          try {
            const result = await analyzePagePanels(candidate.decodedImage, { direction: rtl() ? 'rtl' : 'ltr' });
            if (mine === serial && comic?.id === id && result.confidence === 'high' && result.panels?.length && !store.getPanels(id, page).length) { store.setPanels(id, page, wholePanels(result.panels, candidate.crop)); checkSaved(); observePersistence(); }
          } catch { /* The page is shown without them, as before. */ }
        }
        if (mine !== serial || !aloud.on || comic?.id !== id) throw abortError();
        return aloudScript(page, { drawable: candidate.decodedImage, rects: shownPanels(store.getPanels(id, page), candidate.crop) });
      });
      aloud.prefetching.set(memo, pending);
      const done = () => { if (aloud.prefetching.get(memo) === pending) aloud.prefetching.delete(memo); };
      pending.then(done, done);
    }
    // Natural voices: the next page's first lines are made while this one plays.
    if (makeVoices) pending.then(script => { if (mine === serial && aloud.on && comic?.id === id) prepareNextVoices(script); }, () => {});
    return pending;
  }
  // With the screen off allowed, two more pages are made ready ahead, one
  // after the other: their pictures stay here and the AI reads them, so a
  // while without internet (the phone often cuts it with the screen off) does
  // not stop the reading. Pages the AI read before cost nothing again.
  const aheadBlobs = new Map();
  let readingAhead = null;
  function readAhead(from, count) {
    if (readingAhead || !screenOffActive() || !book || !comic || spreadActive()) return;
    const mine = serial, id = comic.id, activeBook = book, last = Math.min(book.pageCount, from + count);
    readingAhead = (async () => {
      for (let page = from; page < last; page++) {
        const alive = () => mine === serial && aloud.on && comic?.id === id && book === activeBook;
        if (!alive()) return;
        try { if (!aheadBlobs.has(page)) keepAhead(page, await activeBook.page(page)); } catch { return; }
        const key = scriptKey(comic, page), saved = key ? await scriptDisk.get(key).catch(() => null) : null;
        if (!alive()) return;
        if (saved && (saved.described || !wantScenes())) { cast.learn(saved.lines); continue; }
        const pending = aloudPrefetch(page, { voices: false });
        if (!pending) return;
        try { await pending; } catch { return; }
        // Read: its big picture is let go (the small copy above stays).
        if (Math.abs(page - currentPage) > 1 && decodedPages.has(page)) { const entry = decodedPages.get(page); decodedPages.delete(page); releaseDecoded(entry); }
      }
    })().finally(() => { readingAhead = null; });
  }
  function keepAhead(page, blob) {
    if (!(blob instanceof Blob)) return;
    aheadBlobs.set(page, blob);
    for (const index of [...aheadBlobs.keys()]) if (index < currentPage - 1 || index > currentPage + 5) aheadBlobs.delete(index);
  }
  // The language a page is read in: its own, or the comic's when nothing is written on it.
  function languageOf(script) {
    const own = String(script?.language || '');
    if (own) { aloud.language = own; return own; }
    return aloud.language || 'en-US';
  }
  // How often to try again without internet: a few minutes; with the screen
  // off (when allowed) about a quarter of an hour, as the phone may give the
  // internet back only now and then.
  const patience = () => (screenOffActive() && screenHidden() ? 30 : 6);
  function prepareNextVoices(script) {
    const voices = naturalOn() && /^en\b/i.test(languageOf(script)) ? natural : null;
    if (!voices || voices.state === 'failed') return;
    const scenes = describingNow() && Boolean(script.described);
    aloud.nextScript = script;
    aloud.nextVoices = script.lines.filter(line => line.kind !== 'sfx' && (scenes || line.kind !== 'scene')).slice(0, 8).map(line => ({ text: line.text, plan: cast.plan(line, { speed: voiceSpeed() }) }));
    voices.prepare(aloud.nextVoices);
  }
  // The screen just turned off: the descriptions of the panels still to come
  // (and of the next page) are made now, so they are ready when their turn comes.
  function listenAhead() {
    const voices = natural, now = aloud.current;
    if (!voices || voices.state === 'failed' || !now || !naturalOn() || !/^en\b/i.test(languageOf(now.script))) return;
    const scenes = describingNow() && Boolean(now.script.described), wanted = now.lines.map(line => ({ text: line.text, plan: cast.plan(line, { speed: voiceSpeed() }) }));
    if (now.rects.length) for (let index = now.step.panel + 1; index < now.rects.length; index++) {
      for (const line of linesForStep(now.script, { rects: now.rects, panel: index, overview: false, panelsKey: now.panelsKey, numberedRects: now.real, scenes })) wanted.push({ text: line.text, plan: cast.plan(line, { speed: voiceSpeed() }) });
    }
    voices.prepare(wanted, { first: true });
    if (aloud.nextScript) prepareNextVoices(aloud.nextScript);
  }
  async function aloudPlay(key) {
    // With the screen off allowed, listening does not keep the screen on.
    const mine = ++aloud.token; speaker.cancel(); soundscape.stopVoices(); if (!screenOffActive() || lockScreen.locked) keepAwake.activity();
    const labels = aloudLabels(), spread = spreadPages.length > 1, page = currentPage, pageId = spread ? spreadPages.join('+') : page;
    const real = spread ? [] : storedPanels(), rects = guided ? panels() : [], partsStep = partsPage(), step = { panel, overview };
    const waiting = setTimeout(() => { if (mine === aloud.token) showVoiceNote(labels.preparing, 60000); }, 350);
    // The next page goes to the AI at once (and the one after, once this page is
    // in), so turning a page does not wait for it.
    const next = (spread ? spreadPages[spreadPages.length - 1] : page) + 1;
    aloudPrefetch(next);
    let script;
    try {
      for (let attempt = 0; ; attempt++) {
        try { script = await aloudScript(pageId, { drawable: image, rects: real }); break; }
        catch (error) {
          if (mine !== aloud.token || !aloud.on) return;
          // No connection (or the AI busy for a moment): wait and try again for a
          // few minutes instead of stopping. A reply it could not use: once more.
          if (retryable(error) && attempt < (error?.type === 'empty_answer' ? 1 : patience() + 1)) {
            if (attempt % 5 === 0) noteAloud('waiting for the AI', { page: page + 1, attempt: attempt + 1, status: error?.status, type: error?.type, why: error?.message, hidden: screenHidden() });
            waitingForConnection(error?.type !== 'empty_answer');
            await aloudWait(Math.min(30000, 4000 * 2 ** attempt));
            if (mine !== aloud.token || !aloud.on) return;
            continue;
          }
          const why = error?.type === 'no_key' ? labels.noKey : retryable(error) && error?.type !== 'empty_answer' ? labels.connectionLost : friendlyError(error, language()) || labels.noVoice;
          stopAloud({ why: `the AI could not read page ${page + 1}: ${error?.type || error?.status || error?.message || 'error'}` }); showVoiceNote(why, 9000); tellListener(why); return;
        }
      }
    } finally { clearTimeout(waiting); }
    if (mine !== aloud.token || key !== aloud.key || !aloud.on) return;
    connectionBack();
    if (!voiceNote.hidden && voiceNote.textContent === labels.preparing) voiceNote.hidden = true;
    // This page starts: who says each of its lines is settled now (pages read ahead change nothing on it).
    cast.learn(script.lines, { now: true });
    if (screenHidden() && aloud.heardPage !== page) { aloud.heardPage = page; noteAloud('page', { page: page + 1, hidden: true }); }
    if (lockScreen.locked) lockScreen.update(lockWords());
    aloudPrefetch(next); aloudPrefetch(next + 1, { voices: false });
    if (screenOffActive()) readAhead(next + 2, 2);
    // A page with no lettering is read in the comic's language (its descriptions are
    // written in it), never in the phone's own language.
    const panelsKey = guided && !partsStep ? panelsKeyOf(real) : '', voiceLanguage = languageOf(script);
    // Scene descriptions: with the screen off (when allowed), or always if chosen.
    const scenes = describingNow() && Boolean(script.described);
    const lines = linesForStep(script, { rects, panel: step.panel, overview: step.overview, panelsKey, numberedRects: real, sounds: effectsOn(), scenes });
    aloud.current = { script, rects, step, panelsKey, real, lines: lines.filter(line => line.kind !== 'sfx') };
    if (background.active) background.update(mediaInfo());
    // Extras: the music and background sound follow this panel (or page).
    if (musicOn() || effectsOn()) {
      const shown = rects[step.panel], here = shown ? stepFrame(shown).source || stepFrame(shown) : shown, numbered = Boolean(script.panelsKey) && script.panelsKey === panelsKey;
      const panelNumber = numbered && here && !step.overview ? real.findIndex(rect => ['x', 'y', 'width', 'height'].every(name => Math.abs(rect[name] - here[name]) < 1e-6)) + 1 : 0;
      aloud.scene = sceneForStep(script, { panelNumber }); soundscape.setScene(aloud.scene);
    }
    const english = /^en\b/i.test(voiceLanguage), voices = naturalOn() && english ? naturalEngine() : null;
    if (naturalOn() && !english && !aloud.noted && script.lines.some(line => line.kind !== 'sfx' && (scenes || line.kind !== 'scene'))) { aloud.noted = true; showVoiceNote(extrasLabels().onlyEnglish, 6000); }
    if (voices && voices.state !== 'failed') prepareVoices(script, voices, { rects, step, panelsKey, real, scenes });
    if (lines.length) {
      const finished = voices || effectsOn() ? await perform(lines, { mine, language: voiceLanguage, voices }) : await speakWithDevice(lines, voiceLanguage);
      if (!finished || mine !== aloud.token || !aloud.on) return;
      await aloudWait(Math.round(450 / voiceSpeed()));
    } else {
      // A panel shown whole just before its balloons come close: a short look (none when no one is looking).
      const shown = rects[step.panel], opens = Boolean(!step.overview && shown && !shown.part && rects[step.panel + 1]?.part && rects[step.panel + 1].family === shown.family);
      await aloudWait(opens ? (screenHidden() || lockScreen.locked ? 150 : 900) : step.overview ? 900 : 1700);
    }
    if (mine !== aloud.token || key !== aloud.key || !aloud.on) return;
    await aloudAdvance(key, mine);
  }
  // The device voice reads a panel's lines as before (music, if on, steps back).
  async function speakWithDevice(lines, language) {
    const lower = musicOn() || effectsOn();
    if (lower) soundscape.duck(true);
    // Each character keeps one kind of voice (the one most of their lines give).
    const said = lines.map(line => ({ ...line, voice: cast.kindFor(line) }));
    try { return await speaker.speak(said, { language, speed: voiceSpeed() }); } finally { if (lower) soundscape.duck(false); }
  }
  // With extras: sound effects play in their place, lines use the natural voices.
  async function perform(lines, { mine, language, voices }) {
    const alive = () => mine === aloud.token && aloud.on, wanted = Boolean(voices);
    for (let index = 0; index < lines.length; index++) {
      if (!alive()) return false;
      const line = lines[index];
      if (line.kind === 'sfx') {
        const seconds = soundscape.play(line.sound || 'thud', { intensity: aloud.scene?.intensity || 2 });
        await aloudWait(Math.min(1400, 150 + seconds * 550));
        continue;
      }
      // A natural voice that did not come out is made once more (the voices
      // start again if they had stopped) before the phone's own voice says it.
      let heard = false;
      for (let attempt = 0; wanted && !heard && attempt < 2 && alive(); attempt++) {
        if (!voices || voices.state === 'failed') voices = recoverVoices();
        if (!voices) break;
        heard = await naturalLine(line, voices, alive);
      }
      if (!alive()) return false;
      if (!heard) {
        if (wanted && aloud.phoneNoted !== currentPage) { aloud.phoneNoted = currentPage; noteAloud('phone voice used', { why: voices ? 'a natural voice line failed' : 'natural voices stopped', page: currentPage + 1, hidden: screenHidden() }); }
        if (!(await speakWithDevice([line], language))) return false;
      }
      if (index < lines.length - 1) await aloudWait(Math.round(200 / voiceSpeed()));
    }
    return alive();
  }
  // The natural voices stopped (the phone took back their memory, for
  // example): they start again, at most once every three minutes.
  let voicesRestartedAt = 0;
  function recoverVoices() {
    if (!naturalOn() || !naturalVoiceSupported()) return null;
    if (natural && natural.state !== 'failed') return natural;
    if (Date.now() - voicesRestartedAt < 180000) return null;
    voicesRestartedAt = Date.now();
    noteAloud('natural voices restarted', { why: natural?.failure, hidden: screenHidden() });
    natural?.dispose(); natural = null;
    return startVoices();
  }
  function untilSettled(promise, alive) {
    return new Promise((resolve, reject) => {
      let done = false; const finish = action => value => { if (done) return; done = true; clearInterval(timer); action(value); };
      const timer = setInterval(() => { if (!alive()) finish(resolve)(); }, 250);
      promise.then(finish(resolve), finish(reject));
    });
  }
  async function naturalLine(line, voices, alive) {
    if (voices.state !== 'ready') {
      try { await untilSettled(voices.load(), alive); } catch { return false; }
      if (!alive() || voices.state !== 'ready') return false;
    }
    const plan = cast.plan(line, { speed: voiceSpeed() });
    let audio;
    // The line about to be heard is made before anything else waiting.
    try { audio = await untilSettled(voices.synth(line.text, plan, { urgent: true }), alive); } catch { return false; }
    if (!alive() || !audio) return false;
    // Only signs (like "♪"): there is nothing to say, and that is right.
    if (!audio.samples?.length) return true;
    try { return await soundscape.playVoice(audio.samples, audio.sampleRate, plan); } catch { return false; }
  }
  // Natural voices: this page's lines are made in reading order, from here on.
  function prepareVoices(script, voices, { rects, step, panelsKey, real, scenes = false }) {
    const wanted = [], steps = rects.length || 1;
    for (let index = rects.length ? step.panel : 0; index < steps; index++) {
      for (const line of linesForStep(script, { rects, panel: index, overview: false, panelsKey, numberedRects: real, scenes })) wanted.push({ text: line.text, plan: cast.plan(line, { speed: voiceSpeed() }) });
    }
    voices.only([...wanted, ...aloud.nextVoices]);
    // This page before the next one.
    voices.prepare(wanted, { first: true });
  }
  function aloudAtEnd() {
    if (!book) return true;
    if (!guided && spreadActive()) return (spreadPages.length ? spreadPages[spreadPages.length - 1] : currentPage) + 1 >= book.pageCount;
    return stepReadingPosition({ page: currentPage, pageCount: book.pageCount, panel, panelCount: panels().length, guided, overview, delta: 1, showOverview: store.state.settings.readerOverview !== false, leadOverview: partsPage() }).kind === 'end';
  }
  // Moves on like Next does. A wide or long page may first slide or scroll, so
  // it keeps going until the step changes; at the end of the comic it stops.
  async function aloudAdvance(key, mine) {
    const alive = () => mine === aloud.token && aloud.on && aloudPosition() === key;
    for (let attempt = 0; attempt < 10; attempt++) {
      // A menu, a touch or a page still loading: wait for it, however long.
      while (alive() && !aloudReady()) await aloudWait(250);
      if (!alive()) return;
      const ending = aloudAtEnd(), errors = pageErrors;
      await move(1);
      await aloudWait(ending ? 4000 : 550);
      if (!alive()) return;
      // The next page (or the next comic of the folder) did not open: usually no
      // connection for a moment. Wait and try the same again for a few minutes;
      // once it opens, reading goes on from there.
      if (pageErrors !== errors) {
        const retry = retryPage;
        for (let failures = 1; ; failures++) {
          if (failures > patience() || typeof retry !== 'function') { stopAloud({ hint: aloudLabels().connectionLost, why: `page ${lastPageProblem?.page || '?'} did not load: ${lastPageProblem?.why || ''}` }); tellListener(aloudLabels().connectionLost); return; }
          if (failures % 5 === 1) noteAloud('waiting for a page', { page: lastPageProblem?.page, try: failures, why: lastPageProblem?.why, code: lastPageProblem?.code, hidden: screenHidden() });
          waitingForConnection();
          await aloudWait(Math.min(30000, 4000 * 2 ** (failures - 1)));
          if (!alive()) return;
          const before = pageErrors;
          await retry();
          if (mine !== aloud.token || !aloud.on) return;
          if (pageErrors === before) { connectionBack(); return; }
        }
      }
      if (ending) break;
    }
    if (alive()) stopAloud({ hint: aloudLabels().finished, why: 'end of the comic' });
  }
  // Errors worth another try: no connection, a timeout, the AI busy for a moment.
  function retryable(error) {
    if (!error || error.type === 'no_key') return false;
    const status = Number(error.status) || 0;
    return !status || [408, 409, 425, 429, 500, 502, 503, 504, 529].includes(status);
  }
  // Shown on the screen and on the lock screen while waiting for the internet.
  function waitingForConnection(say = true) {
    const labels = aloudLabels();
    if (!say) return;
    showVoiceNote(labels.waiting, 150000);
    if (lockScreen.locked) lockScreen.update({ status: labels.waiting });
    if (background.active) background.update({ ...mediaInfo(), subtitle: labels.waiting });
    if (!aloud.toldWaiting) { aloud.toldWaiting = true; tellListener(labels.waiting); }
  }
  // With the screen off, a wait or a stop is said out loud once (in the app's
  // language), so whoever is listening knows why it went quiet.
  function tellListener(message) {
    if (!screenOffActive() || !screenHidden()) return;
    const voice = language() === 'pt-BR' ? 'pt-BR' : language() === 'es' ? 'es-ES' : 'en-US';
    // In English the natural narrator says it (the phone's own voice may not speak English).
    if (voice === 'en-US' && naturalOn() && natural?.state === 'ready') {
      const plan = voicePlan({ kind: 'caption', voice: 'narrator', tone: 'normal' }, CAST.narrator[0], { speed: voiceSpeed() });
      natural.synth(message, plan, { urgent: true }).then(audio => { if (audio?.samples?.length) { soundscape.resume(); return soundscape.playVoice(audio.samples, audio.sampleRate, plan); } }).catch(() => {});
      return;
    }
    if (!speaker.available()) return;
    void speaker.speak([{ kind: 'caption', voice: 'narrator', speaker: 'narrator', tone: 'normal', text: message }], { language: voice }).catch?.(() => {});
  }
  function connectionBack() {
    if (aloud.toldWaiting) noteAloud('internet back', { page: currentPage + 1, hidden: screenHidden() });
    aloud.toldWaiting = false;
    if (!voiceNote.hidden && voiceNote.textContent === aloudLabels().waiting) voiceNote.hidden = true;
    if (lockScreen.locked) lockScreen.update(lockWords());
    if (background.active) background.update(mediaInfo());
  }
  // ---- Balloon translator: press and hold a balloon to read it translated ----
  const translation = { token: 0, pages: new Map() };
  function applyTranslate() { dialog.classList.toggle('reader-translate', holdOn()); if (!holdOn()) hideTranslation(); if (!whoOn()) closeWho(); }
  function hideTranslation() { translation.token++; translationCard.hidden = true; translationCard.replaceChildren(); }
  function showTranslation({ translated = '', original = '', note = '' } = {}) {
    const main = document.createElement('p'); main.className = 'reader-translation-text'; main.textContent = translated || note;
    if (note) main.classList.add('reader-translation-note');
    // (With the translator off there is no translation: only the names go in it.)
    translationCard.replaceChildren(...(translated || note ? [main] : []));
    if (original && original !== translated) { const source = document.createElement('p'); source.className = 'reader-translation-original'; source.textContent = original; translationCard.append(source); }
    translationCard.hidden = false;
  }
  translationCard.addEventListener('click', hideTranslation);
  // A page's lines with their translation: from read aloud (only the words are
  // translated, very cheap), or the AI reads the page once and translates it.
  // (Without a target language: only its lines, for the names in them.)
  function pageTranslations(pageId, target) {
    const key = scriptKey(comic, pageId);
    if (!key) return Promise.reject(new Error(text().pageFailed));
    const memo = `${key}|${target}`;
    if (translation.pages.has(memo)) return translation.pages.get(memo);
    const picture = () => {
      if (!image.complete || !(image.naturalWidth > 0)) throw new Error(text().pageFailed);
      const real = spreadPages.length > 1 ? [] : storedPanels();
      return { image: pageImageForScript(image, real), real };
    };
    const job = (async () => {
      const known = aloud.scripts.get(key) || aloud.scripts.get(`${key}|scenes`);
      let script = known ? await known.catch(() => null) : null;
      if (!script) script = await scriptDisk.get(key).catch(() => null);
      if (script && !target) return script;
      if (Array.isArray(script?.translations?.[target]) && script.translations[target].length === script.lines.length) return script;
      const shot = script ? null : picture();
      // The AI busy or briefly out of reach (or an answer it did not finish): once more, a moment later.
      for (let attempt = 1; ; attempt++) {
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 150000);
        try {
          if (script) {
            const list = await requestTranslations({ key: assistantStore.key, lines: script.lines, language: target, signal: controller.signal });
            script.translations = { ...(script.translations || {}), [target]: list };
            void scriptDisk.put(key, script).catch(() => {});
            return script;
          }
          const fresh = await requestPageScript({ key: assistantStore.key, image: shot.image, panelCount: shot.real.length, panelsKey: panelsKeyOf(shot.real), direction: rtl() ? 'rtl' : 'ltr', translate: target, characters: cast.known(30), signal: controller.signal });
          void scriptDisk.put(key, fresh).catch(() => {});
          return fresh;
        } catch (error) {
          if (attempt >= 2 || !worthRetrying(error)) throw Object.assign(error, { attempts: attempt });
          await new Promise(resolve => setTimeout(resolve, Math.min(20, Math.max(2, Number(error.retryAfter) || 3)) * 1000));
        } finally { clearTimeout(timer); }
      }
    })();
    translation.pages.set(memo, job);
    job.catch(() => { if (translation.pages.get(memo) === job) translation.pages.delete(memo); });
    if (translation.pages.size > 200) translation.pages.delete(translation.pages.keys().next().value);
    return job;
  }
  async function translateAt(clientX, clientY) {
    const words = translateLabels(), who = whoWords(), target = translateOn() ? translateTo() : '';
    if (!book || !comic || currentPage < 0 || loading) return;
    try { navigator.vibrate?.(12); } catch { /* No vibration here. */ }
    if (!assistantStore.key) { showTranslation({ note: target ? words.noKey : who.noKey }); return; }
    const box = image.getBoundingClientRect(), x = (clientX - box.left) / box.width, y = (clientY - box.top) / box.height;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) { showTranslation({ note: words.none }); return; }
    const mine = ++translation.token, pageId = spreadPages.length > 1 ? spreadPages.join('+') : currentPage, reading = comic;
    const waiting = setTimeout(() => { if (mine === translation.token) showTranslation({ note: target ? words.working : who.looking }); }, 150);
    // The page's own balloons are looked for meanwhile: they say exactly which balloon the finger is on.
    const pageBalloons = shownDrawable ? findBalloonsOn(currentPage, shownDrawable, spreadPages.length > 1 ? { key: enlargeKey() } : {}).catch(() => null) : Promise.resolve(null);
    try {
      const script = await pageTranslations(pageId, target);
      if (mine !== translation.token) return;
      const found = await Promise.race([pageBalloons, new Promise(resolve => setTimeout(() => resolve(null), 2500))]);
      if (mine !== translation.token) return;
      const hits = linesAtPoint(script, found?.balloons || [], x, y, { aspect: imageHeight && imageWidth ? imageHeight / imageWidth : 1.5 });
      if (!hits.length) { showTranslation({ note: words.none }); return; }
      if (target) {
        const translated = hits.map(({ line, index }) => script.translations?.[target]?.[index] || line.text).join('\n');
        showTranslation({ translated, original: hits.map(({ line }) => line.text).join('\n') });
      } else showTranslation();
      if (whoOn() && reading === comic) void addNames(mine, { script, pageId, hits });
    } catch (error) {
      if (mine !== translation.token) return;
      showTranslation({ note: error?.type === 'no_key' ? words.noKey : (target ? words.failed : who.failed)(friendlyError(error, language()) || '') });
      // Kept in Settings → Diagnostics, to see why.
      if (error?.type !== 'no_key') try { window.dispatchEvent(new CustomEvent('cloudpanels-error', { detail: { where: 'translate', error, extra: { page: currentPage + 1, spread: spreadPages.length > 1, into: target, status: error?.status || 0, type: error?.type || '', attempts: error?.attempts || 1, cut: Boolean(error?.cut) } } })); } catch { /* Nothing more to do. */ }
    } finally { clearTimeout(waiting); }
  }
  // ---- Who is this?: the names in the balloon, and the card of the one tapped ----
  const whoState = { token: 0, pages: new Map(), jobs: new Map(), articles: new Map(), names: [], active: 0, context: null, card: null, more: null, showing: '' };
  const whoDisk = new ScriptDisk({ name: 'cloudpanels-who-v1', maxEntries: 3000, valid: kept => kept?.v === WHO_VERSION && Boolean(kept.card?.name) });
  const whoTrouble = (part, error) => { try { window.dispatchEvent(new CustomEvent('cloudpanels-error', { detail: { where: 'who', error, extra: { part, page: currentPage + 1, status: error?.status || 0, type: error?.type || '', attempts: error?.attempts || 1 } } })); } catch { /* Only for the diagnostics. */ } };
  // One request, with a time limit; the AI busy or an answer it did not finish: once more.
  async function whoAsk(request, ms = 120000) {
    for (let attempt = 1; ; attempt++) {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), ms);
      try { return await request(controller.signal); }
      catch (error) {
        if (attempt >= 2 || !worthRetrying(error)) throw Object.assign(error, { attempts: attempt });
        await new Promise(resolve => setTimeout(resolve, Math.min(20, Math.max(2, Number(error.retryAfter) || 3)) * 1000));
      } finally { clearTimeout(timer); }
    }
  }
  // The names on a page: asked once (its words only), kept with the page's lines.
  function pageNames(pageId, script) {
    if (script.names?.v === WHO_VERSION && script.names.lines?.length === script.lines.length) return Promise.resolve(script.names);
    const key = scriptKey(comic, pageId), about = comicLine(comic);
    if (whoState.pages.has(key)) return whoState.pages.get(key);
    const job = whoAsk(signal => requestNames({ key: assistantStore.key, lines: script.lines, comicLine: about, signal }), 60000)
      .then(names => { script.names = names; if (key) void scriptDisk.put(key, script).catch(() => {}); return names; });
    whoState.pages.set(key, job); job.catch(() => { if (whoState.pages.get(key) === job) whoState.pages.delete(key); });
    return job;
  }
  // Where the reader is, for the AI: the comic, the page, what was said (also on the two pages before, when they were read).
  async function whereNow({ script, hits }) {
    const reading = comic, page = (spreadPages.length > 1 ? Math.min(...spreadPages) : currentPage) + 1, pageCount = book?.pageCount || 0, before = [];
    let extra = {}; try { extra = whoContext?.(reading, page) || {}; } catch { extra = {}; }
    for (const earlier of [page - 2, page - 1]) {
      if (earlier < 1) continue;
      const key = scriptKey(reading, earlier - 1), held = aloud.scripts.get(key);
      const kept = (held && await held.catch(() => null)) || await scriptDisk.get(key).catch(() => null);
      if (kept?.lines?.length) before.push({ page: earlier, lines: kept.lines });
    }
    return { ...extra, comic: reading, page, pageCount, before, lines: script.lines, touched: hits.map(hit => hit.index) };
  }
  // Under the translation (or alone, with the translator off): the balloon's names, as buttons.
  async function addNames(mine, { script, pageId, hits }) {
    const words = whoWords(), box = document.createElement('div'), title = document.createElement('p'); box.className = 'reader-who-names'; title.className = 'reader-who-title'; title.textContent = words.looking;
    box.append(title); translationCard.append(box);
    const where = whereNow({ script, hits });
    try {
      const all = await pageNames(pageId, script), names = namesAt(all, script.lines, hits.map(hit => hit.index)), context = await where;
      context.people = peopleOn(all, script.lines, context.touched);
      if (mine !== translation.token || !box.isConnected) return;
      if (!names.length) { if (translationCard.childElementCount > 1) box.remove(); else title.textContent = words.none; return; }
      title.textContent = words.title;
      const row = document.createElement('div'); row.className = 'reader-who-chips';
      names.forEach((name, index) => {
        const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'reader-who-chip'; chip.dataset.who = name.name; chip.textContent = name.speaking ? `${name.name} · ${words.speaking}` : name.name;
        chip.addEventListener('click', event => { event.stopPropagation(); whoState.names = names; whoState.context = context; openWho(index); });
        row.append(chip);
      });
      box.append(row);
    } catch (error) {
      if (mine !== translation.token || !box.isConnected) return;
      title.textContent = [words.namesFailed, friendlyError(error, language())].filter(Boolean).join(' '); whoTrouble('names', error);
    }
  }
  function closeWho() { whoState.token++; whoState.card = whoState.more = null; whoState.showing = ''; if (whoCard.close() && dialog.open) stage.focus({ preventScroll: true }); }
  // One look-up of each part of a name's card at a time, shown while it is written (`draw`); what came is kept on this device.
  function whoPart(key, part, request, draw) {
    const id = `${part}|${key}`; whoState.showing = id;
    if (whoState.jobs.has(id)) return whoState.jobs.get(id);
    const job = (async () => {
      const kept = key ? await whoDisk.get(key).catch(() => null) : null;
      if (kept?.[part]) return kept[part];
      let latest = null, frame = 0, done = false;
      const seen = () => whoState.showing === id && whoCard.isOpen && !done;
      const found = await whoAsk(signal => request({ signal, onStatus: () => { if (seen()) whoCard.checking(part); },
        onPart: written => { latest = written; frame ||= requestAnimationFrame(() => { frame = 0; if (seen()) draw(latest); }); } })).finally(() => { done = true; });
      if (key) { const now = await whoDisk.get(key).catch(() => null); void whoDisk.put(key, { ...(now || {}), v: WHO_VERSION, [part]: found }).catch(() => {}); }
      return found;
    })();
    whoState.jobs.set(id, job); job.catch(() => { if (whoState.jobs.get(id) === job) whoState.jobs.delete(id); });
    if (whoState.jobs.size > 60) whoState.jobs.delete(whoState.jobs.keys().next().value);
    return job;
  }
  const whoFailed = error => (error?.type === 'no_key' ? whoWords().noKey : whoWords().failed(friendlyError(error, language()) || ''));
  function whoAbout() {
    const { context, names, active } = whoState, name = names[active], into = whoInto();
    return { name, context, language: into, key: whoKey({ comic: context.comic, name, language: into, part: context.part, page: context.page, pageCount: context.pageCount }), web: assistantStore.options.web !== false };
  }
  // What Wikipedia says of the name (the same article serves its card and its other stories).
  const wikiOn = ({ name, context, web }, signal) => (web ? readAbout({ name, ...articleWords(name, context), kept: whoState.articles, signal }) : null);
  function openWho(index) {
    if (!whoState.names[index] || !whoState.context) return;
    hideTranslation(); keepAwake.activity();
    const mine = ++whoState.token; whoState.active = index; whoState.card = whoState.more = null;
    whoCard.open(whoState.names, index);
    const about = whoAbout(), speaker = about.context.lines[about.context.touched[0]]?.speaker || '';
    whoPart(about.key, 'card', async live => requestCard({ ...about, ...live, wiki: await wikiOn(about, live.signal), key: assistantStore.key }), card => whoCard.show(card, { speaker, writing: true })).then(card => {
      if (mine !== whoState.token) return;
      whoState.card = card; whoCard.show(card, { speaker });
    }, error => { whoTrouble('card', error); if (mine === whoState.token) whoCard.fail(whoFailed(error)); });
  }
  async function showWhoMore() {
    const mine = whoState.token, card = whoState.card; if (!card) return;
    const about = whoAbout(); whoCard.moreLoading();
    // The stories he has open from here: found in the library each time, as it is now.
    let index = null; const placed = more => { try { index ||= whoIndex?.() || null; return index ? placeStories(more, index, about.context.comic.id) : more; } catch { return more; } };
    try {
      const found = await whoPart(about.key, 'more', async live => requestMore({ ...about, ...live, card, wiki: await wikiOn(about, live.signal), key: assistantStore.key }), more => whoCard.showMore(placed(more), { writing: true }));
      if (mine !== whoState.token) return;
      whoState.more = found; whoCard.showMore(placed(found));
    } catch (error) { whoTrouble('more', error); if (mine === whoState.token) whoCard.fail(whoFailed(error), 'more'); }
  }
  function askMoreAbout() {
    const { card, more, context } = whoState; if (!card) return;
    const chat = cardAsChat(card, more, { comic: context.comic, page: context.page, words: whoWords() });
    closeWho(); onAskMore?.(chat);
  }
  // Long presses on the page belong to the translator and the names (no system menu then).
  stage.addEventListener('contextmenu', event => { if (holdOn()) event.preventDefault(); });
  for (const button of [listenButton, listenFloat]) button.addEventListener('click', () => { if (aloud.on) stopAloud({ why: 'paused' }); else startAloud(); });
  // ---- Lock screen while listening: the screen stays on, black, and ignores
  // touches; for the phone the app is still in front, so reading never stops
  // the way it may with the screen off. Hold a finger for 2 seconds to unlock.
  const lockScreen = createLockScreen({ parent: dialog, onUnlock: () => lockEnded() });
  let lockFullscreenTaken = false;
  function lockWords() {
    const lock = lockLabels(), count = book?.pageCount || 0, page = (spreadPages.length > 1 ? spreadPages[0] : currentPage) + 1;
    return { title: comic?.metadata?.title || comic?.name || 'CloudPanels', status: `${count && page > 0 ? `${extrasLabels().mediaPage(page, count)} · ` : ''}${aloud.on ? lock.listening : lock.paused}`, hint: lock.hint };
  }
  function lockAndListen() {
    if (!readAloudEnabled() || !book || !comic || editing) return;
    hidePopup();
    if (!aloud.on) startAloud();
    if (!aloud.on) return;
    keepAwake.start();
    // Full screen as well, so the phone's own bars do not show (where allowed).
    if (!fullscreenElement() && fullscreenSupported()) {
      try {
        const request = document.fullscreenEnabled !== false && typeof fullscreenTarget.requestFullscreen === 'function' ? fullscreenTarget.requestFullscreen({ navigationUI: 'hide' }) : fullscreenTarget.webkitRequestFullscreen?.();
        lockFullscreenTaken = true; request?.catch?.(() => { lockFullscreenTaken = false; });
      } catch { lockFullscreenTaken = false; }
    }
    lockScreen.lock({ words: lockWords() });
    noteAloud('screen locked', { page: currentPage + 1 });
  }
  function lockEnded({ quiet = false } = {}) {
    if (keepAwakeEnabled()) keepAwake.activity(); else keepAwake.stop();
    if (lockFullscreenTaken && fullscreenElement()) exitFullscreen();
    lockFullscreenTaken = false;
    if (!quiet) noteAloud('screen unlocked', { page: currentPage + 1 });
  }
  for (const button of [lockButton, lockFloat]) button.addEventListener('click', lockAndListen);
  // Locked: keys do nothing either (no page turns from a keyboard in a bag).
  dialog.addEventListener('keydown', event => { if (lockScreen.locked) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  function editToolbar() {
    const t = text(), menu = makePopup(t.edit);
    // Reuse the already disabled bottom controls' area while drawing, leaving
    // every part of the page visible and reachable by a finger.
    menu.style.padding = '9px 14px'; menu.style.bottom = '8px';
    const note = document.createElement('p'); note.textContent = t.savedPanels(draft.length); note.style.cssText = 'font-size:11px;margin:0 0 10px;color:#b6c5d7;';
    const controls = document.createElement('div'); controls.className = 'row'; menu.append(note, controls);
    const undo = popupButton(controls, t.undo, () => { draft.pop(); savePanelLayout(draft); panel = 0; paintPanels(); editToolbar(); }); undo.disabled = !draft.length;
    const clear = popupButton(controls, t.clear, () => { draft = []; savePanelLayout(draft); panel = 0; paintPanels(); editToolbar(); }); clear.disabled = !draft.length;
    popupButton(controls, t.done, () => finishEditing(), true);
  }
  function startEditing() {
    if (!book || loading || currentPage < 0) return;
    cancelAnalysis(); setImmersive(false); cancelPrefetch();
    hidePopup(); overview = false; draft = storedPanels(); editing = true; pointer = undefined;
    dialog.classList.add('editing-panels'); panel = 0; updateControls(); layoutPage(); editToolbar(); statusMessage(text().drawHint);
    stage.focus({ preventScroll: true });
  }
  function finishEditing({ wholePage = false } = {}) {
    if (!editing) return;
    pointer = undefined; editing = false; dialog.classList.remove('editing-panels');
    const saved = savePanelLayout(draft); guided = !wholePage && draft.length > 0; guidedMode = guided ? 'panels' : 'whole'; guidedFallbackPage = -1; panel = 0; hidePopup();
    store.setSettings({ readerGuided: guided }); checkSaved(); observePersistence();
    positionCommitted = true; persist(); updateControls(); layoutPage(); statusMessage(saved && !storageWarning ? text().layoutSaved : '', !saved);
    stage.focus({ preventScroll: true });
  }
  function point(event) {
    const box = overlay.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width, 0, 1), y: clamp((event.clientY - box.top) / box.height, 0, 1) };
  }
  overlay.addEventListener('pointerdown', event => {
    if (!editing || event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault(); event.stopPropagation();
    pointer = { id: event.pointerId, start: point(event), current: point(event) };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener('pointermove', event => {
    if (!editing || pointer?.id !== event.pointerId) return;
    event.preventDefault(); pointer.current = point(event);
    paintPanels(); const { start, current } = pointer;
    overlay.append(drawRect({ x: Math.min(start.x, current.x), y: Math.min(start.y, current.y), width: Math.abs(current.x - start.x), height: Math.abs(current.y - start.y) }, draft.length));
  });
  overlay.addEventListener('pointerup', event => {
    if (!editing || pointer?.id !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    const { start } = pointer, end = point(event); pointer = undefined;
    if (overlay.hasPointerCapture(event.pointerId)) overlay.releasePointerCapture(event.pointerId);
    const rect = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
    if (rect.width < .02 || rect.height < .02) statusMessage(text().panelSmall);
    else if (draft.length >= 100) statusMessage(text().panelLimit);
    else { draft.push(rect); savePanelLayout(draft); statusMessage(text().drawHint); }
    paintPanels(); editToolbar();
  });
  overlay.addEventListener('pointercancel', () => { pointer = undefined; paintPanels(); });

  async function decodedURL(blob, signal) {
    const url = URL.createObjectURL(blob); pendingURLs.add(url);
    const candidate = new Image(); candidate.decoding = 'async';
    try {
      await new Promise((resolve, reject) => {
        let timeout;
        const cleanup = () => { candidate.onload = candidate.onerror = null; signal.removeEventListener('abort', cancel); clearTimeout(timeout); };
        const cancel = () => { cleanup(); candidate.removeAttribute('src'); reject(signal.reason instanceof Error ? signal.reason : abortError()); };
        candidate.onload = () => { cleanup(); resolve(); };
        candidate.onerror = () => { cleanup(); reject(new Error(text().pageFailed)); };
        signal.addEventListener('abort', cancel, { once: true });
        timeout = setTimeout(() => { cleanup(); candidate.removeAttribute('src'); reject(new Error(text().pageFailed)); }, 30000);
        if (signal.aborted) return cancel();
        candidate.src = url;
      });
      signal.throwIfAborted();
      if (!candidate.naturalWidth || !candidate.naturalHeight) throw new Error(text().pageFailed);
      // Retain one predecoded Image for the next page, so page turning can reuse
      // its decoded resource rather than decode a fresh object URL again.
      if (typeof candidate.decode === 'function') await candidate.decode();
      signal.throwIfAborted();
      return { url, width: candidate.naturalWidth, height: candidate.naturalHeight, decodedImage: candidate, blob };
    } catch (error) { URL.revokeObjectURL(url); pendingURLs.delete(url); throw error; }
  }
  function disposeCandidate(candidate) {
    if (!candidate || candidate.url === currentURL) return;
    candidate.decodedImage?.removeAttribute('src'); URL.revokeObjectURL(candidate.url); pendingURLs.delete(candidate.url);
  }
  // ---- Pages kept decoded around the current one ----
  function decodedEntry(index, { start = true } = {}) {
    if (!book || !comic || !sessionController || !Number.isInteger(index) || index < 0 || index >= book.pageCount) return null;
    const existing = decodedPages.get(index);
    if (existing && !existing.controller.signal.aborted) return existing;
    if (!start) return null;
    const controller = new AbortController(), activeBook = book, mySession = serial, activeSession = sessionController;
    const entry = { index, controller, candidate: undefined, promise: undefined };
    const cancel = () => controller.abort(); activeSession.signal.addEventListener('abort', cancel, { once: true });
    entry.promise = (async () => {
      // A page made ready ahead (screen off) needs no internet now.
      const original = aheadBlobs.get(index) || await activeBook.page(index, { signal: controller.signal });
      controller.signal.throwIfAborted();
      const blob = await readablePage(original, controller.signal);
      controller.signal.throwIfAborted();
      // Crop borders (optional): plain black or white margins are cut off, in the background.
      const trimmed = cropBordersOn() ? await cropPage(blob, { worker: thumbWorker, signal: controller.signal }).catch(() => null) : null;
      controller.signal.throwIfAborted();
      const candidate = await decodedURL(trimmed?.blob || blob, controller.signal);
      if (trimmed?.box) candidate.crop = trimmed.box;
      if (mySession !== serial || controller.signal.aborted) { disposeCandidate(candidate); throw abortError(); }
      entry.candidate = candidate; return candidate;
    })().finally(() => activeSession.signal.removeEventListener('abort', cancel));
    entry.promise.catch(() => { if (decodedPages.get(index) === entry && !entry.candidate) decodedPages.delete(index); });
    decodedPages.set(index, entry);
    return entry;
  }
  // A page bigger than the browser can show directly (above 24 megapixels,
  // like some very high resolution scans) is shown as a sharp, smaller copy
  // made in the background worker.
  async function readablePage(blob, signal) {
    const size = pageImageSize(blob);
    if (!size || size.width * size.height <= DISPLAY_PIXELS) return blob;
    const smaller = await shrinkPage(blob, size, { worker: thumbWorker, signal });
    signal?.throwIfAborted();
    if (smaller instanceof Blob && smaller.size) return smaller;
    throw new Error('This page image exceeds the 24-megapixel browser reading limit.');
  }
  // The output size for a small copy, so the browser can decode straight to it.
  const thumbnailSize = (candidate, blob, width = 340, height = 224) => fitInside(candidate?.width ? candidate : pageImageSize(blob), width, height) || undefined;
  const cachedURL = url => Boolean(url) && [...decodedPages.values()].some(entry => entry.candidate?.url === url);
  function releaseDecoded(entry) { entry.controller.abort(); if (entry.candidate) disposeCandidate(entry.candidate); }
  function trimDecoded(keep) {
    for (const [index, entry] of [...decodedPages]) if (!keep.has(index)) { decodedPages.delete(index); releaseDecoded(entry); }
  }
  function clearDecoded() { for (const entry of decodedPages.values()) releaseDecoded(entry); decodedPages.clear(); }
  function cancelPrefetch() {
    clearTimeout(prefetchTimer); prefetchTimer = undefined;
    // Pages still loading in the background stop; ready ones stay ready.
    for (const [index, entry] of [...decodedPages]) if (!entry.candidate && index !== currentPage) { decodedPages.delete(index); entry.controller.abort(); }
  }
  function schedulePrefetch() {
    clearTimeout(prefetchTimer); prefetchTimer = undefined;
    if (!book || !comic || loading || editing || document.hidden || currentPage < 0) return;
    const mySession = serial, page = currentPage;
    const last = spreadPages.length > 1 ? spreadPages[spreadPages.length - 1] : currentPage;
    // Let the shown page and the next input paint first, then get the next page
    // ready, then the previous one (usually already ready when reading forward).
    prefetchTimer = setTimeout(() => {
      prefetchTimer = undefined;
      if (mySession !== serial || !book || loading || editing || document.hidden || currentPage !== page) return;
      const next = decodedEntry(last + 1);
      balloonsAhead(next, last + 1);
      const previous = () => { if (mySession === serial && currentPage === page && !spreadActive()) balloonsAhead(decodedEntry(page - 1), page - 1); };
      if (next && !next.candidate) next.promise.then(previous, previous); else previous();
    }, 120);
  }
  function waitFor(promise, signal) {
    if (signal.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : abortError());
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason instanceof Error ? signal.reason : abortError());
      signal.addEventListener('abort', abort, { once: true });
      promise.then(value => { signal.removeEventListener('abort', abort); resolve(value); }, error => { signal.removeEventListener('abort', abort); reject(error); });
    });
  }
  async function showPage(index, targetPanel = 0, { prompt = true, targetOverview = false, animate = false, direction = 1, pager: fromPager = false, spread = 'jump' } = {}) {
    if (!book || !comic || editing) return;
    index = clamp(Math.floor(index), 0, book.pageCount - 1);
    const spreading = spreadActive();
    if (!fromPager) pagerAbort();
    const fromBottom = guidedFillFromBottom; guidedFillFromBottom = false;
    pageTransition.cancel(); if (!fromPager) turning = false; cancelAnalysis(); cancelCamera(); stopMotion(); clearStretch(); panMode = false; positionCommitted = false;
    clearTimeout(prefetchTimer); prefetchTimer = undefined;
    // Keep only the pages around the new position (and the one still shown).
    const around = center => { const keep = new Set(); const reach = spreading ? 2 : 1; for (let i = center - reach; i <= center + reach + (spreading ? 1 : 0); i++) keep.add(i); return keep; };
    const keep = around(index); keep.add(currentPage); trimDecoded(keep);
    pageController?.abort(); pageController = new AbortController();
    const request = pageController, mySession = serial, myPage = ++pageSerial, activeBook = book;
    const sessionAbort = () => request.abort(sessionController?.signal.reason);
    const activeSessionSignal = sessionController.signal;
    activeSessionSignal.addEventListener('abort', sessionAbort, { once: true });
    hidePopup(); hideTranslation(); if (!balloonTurning) balloonStepper.stop(); balloonZoom.close({ instant: true }); loading = true; activity(true); updateControls(); statusMessage(text().loadingPage(index + 1));
    let candidate, snapshot, previousURL;
    // Pages kept in the decoded cache own their address; a two-page composite
    // belongs to this view only and is released when it is replaced.
    const release = value => { if (value?.url && value.url !== currentURL && !cachedURL(value.url)) { URL.revokeObjectURL(value.url); pendingURLs.delete(value.url); } };
    try {
      const entry = decodedEntry(index);
      if (!entry) throw new Error(text().pageFailed);
      candidate = await waitFor(entry.promise, request.signal);
      const blob = candidate.blob;
      let pairedPages = [index];
      // Landscape two-page view: pair this upright page with an upright
      // neighbour (see spreadPartners); the cover and double pages stand alone.
      if (spreading && candidate.height > candidate.width) {
        for (const other of spreadPartners({ index, pageCount: activeBook.pageCount, mode: spread })) {
          try {
            const partnerEntry = decodedEntry(other);
            const partner = partnerEntry ? await waitFor(partnerEntry.promise, request.signal) : null;
            if (!partner || partner.height <= partner.width) continue;
            const first = Math.min(index, other);
            const combined = await composeSpread(first === index ? candidate : partner, first === index ? partner : candidate, request.signal);
            candidate = await decodedURL(combined, request.signal);
            pairedPages = [first, first + 1]; index = first;
            break;
          } catch (error) { if (request.signal.aborted) throw error; }
        }
      }
      if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) { release(candidate); return; }
      spreadPages = pairedPages;
      previousURL = currentURL;
      if (animate && !fromPager && currentPage >= 0 && currentURL) { resetGesture(); clearStretch(); snapshot = pageTransition.capture(); }
      currentURL = candidate.url; pendingURLs.delete(candidate.url);
      image.src = currentURL; showImage(true); image.alt = spreadPages.length > 1 ? `${text().pageOf(index + 1, activeBook.pageCount)} + ${index + 2}` : text().pageOf(index + 1, activeBook.pageCount);
      imageWidth = candidate.width; imageHeight = candidate.height;
      currentPage = index; shownSerial++; currentCrop = candidate.crop || null; guidedFallbackPage = -1; panel = 0; overview = false; guidedMode = 'whole';
      shownDrawable = candidate.decodedImage || null; findShownBalloons();
      layoutPage({ fromBottom, enter: direction });
      if (guided) {
        const balloonsReady = balloonsSoon(index, candidate.decodedImage);
        await obtainPagePanels({ signal: request.signal, imageElement: candidate.decodedImage });
        if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) return;
        await balloonsReady;
        if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) return;
        // The panels found (or, with the enhanced view, the parts of a page without them).
        const count = panels().length;
        panel = readableTarget() ? stepIndex(targetPanel) : resolvePanelIndex(targetPanel, count); overview = Boolean(targetOverview && count);
        // A page read in parts shows whole first; reading back lands on its last part.
        if (partsPage()) overview = targetPanel !== -1 && panel === 0;
      }
      // (The place was just chosen for the page's steps as they are now.)
      laidSteps = null; loading = false; positionCommitted = true; if (!fromPager) turning = Boolean(snapshot); layoutPage({ fromBottom, enter: direction }); persist(); updateControls(); normalStatus();
      // A big page (a double page, two pages side by side) is made ready before it slides in (the
      // page before stays in view meanwhile), so it never slides in still undrawn.
      if (snapshot && largeShown() && typeof image.decode === 'function') {
        try { await Promise.race([image.decode(), new Promise(resolve => setTimeout(resolve, 1200))]); } catch { /* Shown anyway. */ }
        if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) return;
      }
      if (snapshot) await pageTransition.play({ snapshot, style: pageAnimation(), duration: pageDuration(), direction: direction * (rtl() ? -1 : 1) });
      if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) return;
      if (!fromPager) turning = false;
      paintPanels(); updateControls(); activity(false);
      wakeRestore();
      if (index === 0 && onCoverFirstPage) void coverFromFirstPage(comic, blob);
      if (guided && guidedFallbackPage === currentPage) { if (partsPage()) showHint(plusLabels().partsHint, 3500); else showHint(guidedLabels().fallback, 6500); }
      else if (!slideHintShown && slideable()) { slideHintShown = true; showHint(slideLabels().hint, 3200); }
      trimDecoded(around(index));
      schedulePrefetch(); scheduleThumbnailSeed();
    } catch (error) {
      release(candidate);
      if (mySession !== serial || myPage !== pageSerial || request.signal.aborted) return;
      pageTransition.cancel(); if (!fromPager) turning = false; loading = false; activity(false); updateControls(); pageErrors++; lastPageProblem = { page: index + 1, why: String(error?.message || error || '').slice(0, 120), code: error?.code || '' };
      try { window.dispatchEvent(new CustomEvent('cloudpanels-error', { detail: { where: 'page', error, extra: { page: index + 1, format: comic?.format, size: comic?.size, ...(error?.details || {}) } } })); } catch {}
      statusMessage(error?.message || text().pageFailed, true, () => showPage(index, targetPanel, { prompt, targetOverview }));
    } finally {
      if (previousURL && previousURL !== currentURL && !cachedURL(previousURL)) URL.revokeObjectURL(previousURL);
      activeSessionSignal.removeEventListener('abort', sessionAbort);
    }
  }
  async function endOfBook() {
    const mySession = serial, finishedComic = comic;
    let words = turnLabels();
    try { if (nextFrom?.(finishedComic) === 'collection') words = { ...words, ...collectionTurnWords() }; } catch { /* The folder's words. */ }
    persist(true);
    loading = true; activity(true); updateControls(); statusMessage(words.next);
    try {
      const next = await onNextComic?.(finishedComic);
      if (mySession !== serial || comic !== finishedComic) return;
      loading = false; updateControls();
      if (next) return await controller.open(next.comic, next.source, { fromStart: true });
      activity(false); setImmersive(false); statusMessage(words.end);
    } catch {
      if (mySession !== serial || comic !== finishedComic) return;
      loading = false; activity(false); updateControls(); setImmersive(false); pageErrors++;
      statusMessage(turnLabels().nextFailed, true, endOfBook);
    }
  }
  async function move(delta, { stepScroll = false } = {}) {
    if (!book || currentPage < 0 || loading || turning || editing || popup || analysisPending || !positionCommitted) return;
    if (!balloonTurning) balloonStepper.stop();
    balloonZoom.close();
    stopMotion(); clearStretch();
    // A page wider than the screen (a double page upright): taps, buttons and
    // arrow keys first move across it and turn the page once its edge shows.
    if (slideable()) {
      const target = sideStep({ scrollLeft: stage.scrollLeft, maxLeft: scrollLimits().maxLeft, viewWidth: stage.clientWidth, delta, direction: rtl() ? 'rtl' : 'ltr' });
      if (target !== null) { scrollToPosition(target, stage.scrollTop, true); return; }
    }
    // In Panel view a filled landscape page is read top to bottom before
    // turning; elsewhere only the keyboard's Page Down/Space scrolls first.
    // Taps and swipes always turn the page, and the new page starts at its top.
    const scrollsPage = guidedWholeFills() || (stepScroll && !guided && !editing && ['width', 'fill', 'screen'].includes(fitMode()));
    if (scrollsPage && !isZoomed() && stage.scrollHeight - stage.clientHeight > 4) {
      const maxTop = stage.scrollHeight - stage.clientHeight, step = stage.clientHeight * .8;
      if (delta > 0 && stage.scrollTop < maxTop - 4) { scrollToPosition(stage.scrollLeft, Math.min(maxTop, stage.scrollTop + step), true); return; }
      if (delta < 0 && stage.scrollTop > 4) { scrollToPosition(stage.scrollLeft, Math.max(0, stage.scrollTop - step), true); return; }
      if (delta < 0) guidedFillFromBottom = true;
    }
    if (spreadActive() && !guided && !isZoomed()) {
      const last = spreadPages.length ? spreadPages[spreadPages.length - 1] : currentPage;
      const target = delta > 0 ? last + 1 : currentPage - 1;
      if (delta > 0 && target >= book.pageCount) return endOfBook();
      if (delta < 0 && currentPage <= 0) return;
      return showPage(target, 0, { animate: true, direction: delta, spread: delta > 0 ? 'forward' : 'backward' });
    }
    const step = stepReadingPosition({ page: currentPage, pageCount: book.pageCount, panel, panelCount: panels().length, guided, overview, delta, showOverview: store.state.settings.readerOverview !== false, leadOverview: partsPage() });
    if (step.kind === 'panel' || step.kind === 'overview') {
      const fromBottom = guidedFillFromBottom; guidedFillFromBottom = false;
      panel = step.panel; overview = step.overview; layoutPage({ smooth: true, fromBottom }); persist(); updateControls(); normalStatus();
      if (overview) showHint(turnLabels().overview, 2600);
      return;
    }
    guidedFillFromBottom = guidedFillFromBottom && step.kind === 'page';
    if (step.kind === 'end') return endOfBook();
    if (step.kind === 'page') {
      // The page slides in beside the current one, the same way a swipe does.
      if (!guided && step.page === currentPage + delta && await pagerTurn(delta)) return;
      return showPage(step.page, step.panel, { targetOverview: step.overview, animate: true, direction: delta });
    }
  }
  function markRead() {
    if (!book || currentPage < 0 || loading || editing || analysisPending || !positionCommitted) return;
    const saved = persist(true); updateControls(); statusMessage(saved ? text().finished : text().marked);
  }
  function zoom(multiplier, point, { anchor = 'center', pan } = {}) {
    if (!book || currentPage < 0 || loading || editing) return;
    cancelCamera(); stopMotion(); clearStretch();
    const box = stage.getBoundingClientRect();
    const focusX = point ? point.x - box.left : stage.clientWidth / 2, focusY = point ? point.y - box.top : stage.clientHeight / 2;
    const oldWidth = pageWidth || fitWidth(), ratioX = (stage.scrollLeft + focusX - wrap.offsetLeft) / oldWidth;
    const oldHeight = oldWidth * imageHeight / imageWidth, ratioY = (stage.scrollTop + focusY - wrap.offsetTop) / oldHeight;
    setPageWidth(clamp(oldWidth * multiplier, fitWidth() * .5, Math.max(fitWidth() * 8, imageWidth * 2)));
    paintPanels();
    // A double tap brings the tapped spot to the centre; a pinch keeps the
    // spot under the fingers and follows them as they move.
    const keep = anchor === 'finger' && point;
    scrollToPosition(wrap.offsetLeft + ratioX * pageWidth - (keep ? focusX : point ? stage.clientWidth / 2 : focusX) - (pan?.x || 0),
      wrap.offsetTop + ratioY * pageWidth * imageHeight / imageWidth - (keep ? focusY : point ? stage.clientHeight / 2 : focusY) - (pan?.y || 0));
  }
  // ---- Touch: scrolling, page turns and pinch, all owned by the reader -----
  // The page follows the finger 1:1, glides after a flick and stretches at the
  // edges like an iPad scroll view. A sideways drag slides the neighbouring page
  // in beside the current one (like the Panels app): letting go far enough, or
  // with a flick, turns the page; otherwise both spring back into place.
  const PAGE_GAP = 14;
  const easeOut = 'cubic-bezier(.22,.8,.3,1)';
  let gesture, pinch, motion, pager, stretch = { x: 0, y: 0 };
  const touchPoints = new Map();
  const reducedMotion = () => document.visibilityState === 'hidden' || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  function scrollLimits() { return { maxLeft: Math.max(0, stage.scrollWidth - stage.clientWidth), maxTop: Math.max(0, stage.scrollHeight - stage.clientHeight) }; }
  function clearStretch() { if (stretch.x || stretch.y) { stretch = { x: 0, y: 0 }; wrap.style.translate = ''; } }
  // Positions may lie past the edges while the page is stretched: the browser
  // keeps a valid scroll position and the overflow moves the page itself.
  function renderScroll(x, y, limits) {
    const left = clamp(x, 0, limits.maxLeft), top = clamp(y, 0, limits.maxTop);
    if (Math.abs(stage.scrollLeft - left) >= .5) stage.scrollLeft = left;
    if (Math.abs(stage.scrollTop - top) >= .5) stage.scrollTop = top;
    const ox = left - x, oy = top - y;
    if (ox !== stretch.x || oy !== stretch.y) { stretch = { x: ox, y: oy }; wrap.style.translate = ox || oy ? `${ox}px ${oy}px` : ''; }
  }
  function currentScroll() { return { x: stage.scrollLeft - stretch.x, y: stage.scrollTop - stretch.y }; }
  function stopMotion() { if (motion) { cancelAnimationFrame(motion.frame); motion = undefined; } }
  // Keep moving after a flick (and bounce back from an edge), like iOS.
  function glide(vx, vy) {
    stopMotion();
    const limits = scrollLimits(), start = currentScroll();
    let x = { pos: start.x, vel: limits.maxLeft > 0 ? vx : 0 }, y = { pos: start.y, vel: limits.maxTop > 0 ? vy : 0 };
    if (Math.abs(x.vel) < .02 && Math.abs(y.vel) < .02 && !stretch.x && !stretch.y) return;
    const token = {}; let last = performance.now();
    const step = now => {
      if (motion !== token) return;
      const dt = Math.min(48, Math.max(1, now - last)); last = now;
      x = stepScroll(x, dt, { min: 0, max: limits.maxLeft }); y = stepScroll(y, dt, { min: 0, max: limits.maxTop });
      renderScroll(x.pos, y.pos, limits);
      if (x.done && y.done) { motion = undefined; clearStretch(); return; }
      token.frame = requestAnimationFrame(step);
    };
    motion = token; token.frame = requestAnimationFrame(step);
  }

  // ---- Sliding pages ----
  const pagerLabels = () => language() === 'pt-BR'
    ? { end: 'Fim da revista · Solte para abrir a próxima', loading: n => `Carregando página ${n}…` }
    : language() === 'es' ? { end: 'Fin del cómic · Suelta para abrir el siguiente', loading: n => `Cargando página ${n}…` }
      : { end: 'End of this comic · Let go to open the next one', loading: n => `Loading page ${n}…` };
  function pagerAllowed({ zoomed = false } = {}) {
    return Boolean(book && comic && currentPage >= 0 && !guided && !editing && !popup && !panMode && !loading && !turning && !analysisPending && positionCommitted && !spreadActive() && (zoomed || swipeAllowed()));
  }
  // physical: +1 when the page comes in from the right, -1 from the left.
  function neighbourPlacement(candidate, physical = 1) {
    const available = availableSize(), style = getComputedStyle(stage);
    const fit = pageFit({ mode: layoutMode(candidate.width, candidate.height), imageWidth: candidate.width, imageHeight: candidate.height, availableWidth: available.width, availableHeight: available.height });
    const slides = fit.width - available.width > slideThreshold(available.width);
    return neighbourGeometry({ fit, available, padding: { left: parseFloat(style.paddingLeft) || 0, top: parseFloat(style.paddingTop) || 0 }, align: slides ? (physical > 0 ? 'left' : 'right') : 'center' });
  }
  function pagerBegin() {
    stopMotion(); clearStretch();
    const rect = stage.getBoundingClientRect();
    pager = { width: rect.width, offset: 0, delta: 0, physical: 0, index: -1, exists: false, ready: false, animating: false, animations: [] };
    Object.assign(neighbourLayer.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      background: getComputedStyle(stage).backgroundColor, transform: `translate3d(${rect.width + PAGE_GAP}px,0,0)`, opacity: '' });
    neighbourImage.style.filter = image.style.filter;
    neighbourLayer.classList.remove('has-image'); neighbourImage.removeAttribute('src'); neighbourNote.textContent = '';
    neighbourLayer.hidden = false; dialog.classList.add('reader-paging');
    return pager;
  }
  // Show the page that belongs on this side (logical +1 next, -1 previous).
  function pagerShowSide(delta) {
    const p = pager; if (!p) return;
    const index = currentPage + delta;
    p.delta = delta; p.index = index; p.exists = index >= 0 && index < book.pageCount; p.ready = false;
    neighbourLayer.classList.remove('has-image'); neighbourImage.removeAttribute('src');
    neighbourNote.textContent = p.exists ? pagerLabels().loading(index + 1) : delta > 0 ? pagerLabels().end : '';
    if (!p.exists) return;
    const entry = decodedEntry(index);
    const apply = candidate => {
      if (pager !== p || p.index !== index) return;
      const place = neighbourPlacement(candidate, rtl() ? -delta : delta); if (!place) return;
      Object.assign(neighbourImage.style, { left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px` });
      neighbourImage.src = candidate.url; neighbourLayer.classList.add('has-image'); p.ready = true;
    };
    if (entry?.candidate) apply(entry.candidate); else entry?.promise.then(apply, () => {});
  }
  function pagerPosition(offset) {
    const p = pager; if (!p) return;
    p.offset = offset;
    stage.style.transform = offset ? `translate3d(${offset}px,0,0)` : '';
    neighbourLayer.style.transform = `translate3d(${offset + (p.physical || 1) * (p.width + PAGE_GAP)}px,0,0)`;
  }
  function pagerDrag(dx) {
    const p = pager; if (!p || p.animating) return;
    // +1: the finger moves left and the page on the right slides in.
    const physical = dx < 0 ? 1 : dx > 0 ? -1 : 0;
    if (physical && physical !== p.physical) { p.physical = physical; pagerShowSide(rtl() ? -physical : physical); }
    pagerPosition(p.exists ? dx : rubberBand(dx, p.width, .55));
  }
  function animateTransform(node, from, to, duration, p) {
    return new Promise(resolve => {
      node.style.transform = `translate3d(${to}px,0,0)`;
      if (reducedMotion() || duration <= 0 || Math.abs(to - from) < .5 || typeof node.animate !== 'function') { resolve(); return; }
      const animation = node.animate([{ transform: `translate3d(${from}px,0,0)` }, { transform: `translate3d(${to}px,0,0)` }], { duration, easing: easeOut });
      p.animations.push(animation);
      animation.onfinish = animation.oncancel = () => resolve();
      // Also when it is ended at once with the screen off (no events come then).
      void animation.finished?.then?.(() => resolve(), () => resolve());
    });
  }
  async function pagerSettle(p, stageTo, duration) {
    const side = (p.physical || 1) * (p.width + PAGE_GAP);
    await Promise.all([animateTransform(stage, p.offset, stageTo, duration, p), animateTransform(neighbourLayer, p.offset + side, stageTo + side, duration, p)]);
    p.offset = stageTo;
  }
  // Two frames (the new page painted), or at once with the screen off, when no frames come.
  function framesOrHidden() {
    if (document.visibilityState === 'hidden') return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      const finish = () => { if (done) return; done = true; document.removeEventListener('visibilitychange', hidden); resolve(); };
      const hidden = () => { if (document.visibilityState === 'hidden') finish(); };
      document.addEventListener('visibilitychange', hidden);
      requestAnimationFrame(() => requestAnimationFrame(finish));
    });
  }
  // The screen turned off while listening: whatever was moving ends at once.
  function landMotion() {
    cameraLand?.(); stopMotion();
    if (pager) for (const animation of pager.animations) { try { animation.finish(); } catch { /* Already done. */ } }
    if (pageTransition.active) pageTransition.cancel();
  }
  function pagerFinish(p) {
    if (!p || pager !== p) return;
    for (const animation of p.animations) { try { animation.cancel(); } catch { /* Already finished. */ } }
    stage.style.transform = ''; neighbourLayer.hidden = true; neighbourLayer.style.transform = ''; neighbourLayer.style.opacity = '';
    neighbourLayer.classList.remove('has-image'); neighbourImage.removeAttribute('src');
    dialog.classList.remove('reader-paging'); pager = undefined;
    if (p.animating) { turning = false; updateControls(); }
  }
  function pagerAbort() { if (pager) pagerFinish(pager); }
  async function pagerRelease(dx, vx) {
    const p = pager; if (!p || p.animating) return;
    const decision = decidePageTurn({ dx, vx, width: p.width, resistance: swipeResistance(), direction: rtl() ? 'rtl' : 'ltr' });
    p.animating = true; turning = true; updateControls();
    if (decision && decision === p.delta && p.exists) {
      const to = -(p.physical || 1) * (p.width + PAGE_GAP);
      await pagerSettle(p, to, turnDuration(to - p.offset, vx));
      return pagerComplete(p);
    }
    await pagerSettle(p, 0, turnDuration(p.offset, vx, { min: 180, max: 300 }));
    pagerFinish(p);
    // Pulling past the last page finishes this comic and opens the next one.
    if (decision > 0 && p.delta > 0 && !p.exists && book && currentPage === book.pageCount - 1) void endOfBook();
  }
  // The neighbouring page now fills the screen: make it the current page.
  async function pagerComplete(p) {
    const entry = decodedEntry(p.index);
    try { if (!entry) throw new Error(text().pageFailed); if (!entry.candidate) await entry.promise; }
    catch (error) {
      if (pager !== p) return;
      await pagerSettle(p, 0, 260); pagerFinish(p);
      if (error?.name !== 'AbortError') statusMessage(error?.message || text().pageFailed, true, () => move(p.delta));
      return;
    }
    if (pager !== p) return;
    await showPage(p.index, 0, { pager: true, direction: p.delta });
    if (pager !== p) return;
    // The new page sits exactly where the sliding copy shows it. It is put in its place under the
    // copy first, and the copy goes only once the page has been drawn there: a big page (a double
    // page, which fills the screen's height, or a high-resolution scan) takes the device longer to
    // draw, and taking the copy away before then made it blink.
    const big = largeShown();
    if (currentPage === p.index && typeof image.decode === 'function') { try { await Promise.race([image.decode(), new Promise(resolve => setTimeout(resolve, big ? 1500 : 350))]); } catch { /* Shown anyway. */ } }
    if (pager !== p) return;
    for (const animation of p.animations) { try { animation.cancel(); } catch { /* Already finished. */ } }
    stage.style.transform = ''; dialog.classList.remove('reader-paging');
    await framesOrHidden();
    if (big && pager === p && document.visibilityState !== 'hidden') { await new Promise(resolve => setTimeout(resolve, 120)); await framesOrHidden(); }
    pagerFinish(p);
  }
  // Taps, buttons and arrow keys: the same slide, when the page is ready.
  async function pagerTurn(delta) {
    if (!pagerAllowed({ zoomed: true })) return false;
    const entry = decodedEntry(currentPage + delta, { start: false });
    if (!entry?.candidate) return false;
    const p = pagerBegin();
    p.physical = rtl() ? -delta : delta; pagerShowSide(delta); pagerPosition(0);
    p.animating = true; turning = true; updateControls();
    const style = reducedMotion() ? 'none' : pageAnimation();
    if (style === 'slide') await pagerSettle(p, -p.physical * (p.width + PAGE_GAP), pageDuration());
    else {
      neighbourLayer.style.transform = 'translate3d(0,0,0)';
      if (style === 'fade' && typeof neighbourLayer.animate === 'function') {
        await new Promise(resolve => { const fade = neighbourLayer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: pageDuration(), easing: 'ease-out' }); p.animations.push(fade); fade.onfinish = fade.oncancel = () => resolve(); void fade.finished?.then?.(() => resolve(), () => resolve()); });
      }
    }
    await pagerComplete(p);
    return true;
  }

  // ---- Fingers ----
  function resetGesture() {
    const g = gesture; gesture = undefined;
    if (g && stage.hasPointerCapture?.(g.id)) { try { stage.releasePointerCapture(g.id); } catch { /* Already released. */ } }
    if ((g?.turn === 'drag' || g?.axis === 'strip') && pager && !pager.animating) pagerFinish(pager);
  }
  // A sideways drag on a page wider than the screen: the page slides until its
  // edge shows, then the same movement pulls the neighbouring page in beside it.
  function stripMove(g, dx) {
    const { scroll, offset } = stripDrag({ startScroll: g.stripStart, dx, maxLeft: g.limits.maxLeft });
    renderScroll(scroll, clamp(g.startY, 0, g.limits.maxTop), g.limits);
    if (offset && !pager) pagerBegin();
    if (pager) pagerDrag(offset);
  }
  // 'y' scrolls up and down, 'pan' slides sideways across a wide page, 'free'
  // moves a zoomed page in any direction; past an edge the page stretches.
  function dragScroll(g, event) {
    const lim = g.limits, band = (value, max, size) => value < 0 ? rubberBand(value, size) : value > max ? max + rubberBand(value - max, size) : value;
    const x = g.axis === 'free' || g.axis === 'pan' ? band(g.startX - (event.clientX - g.x0), lim.maxLeft, stage.clientWidth) : clamp(g.startX, 0, lim.maxLeft);
    const y = g.axis === 'pan' ? clamp(g.startY, 0, lim.maxTop) : band(g.startY - (event.clientY - g.y0), lim.maxTop, stage.clientHeight);
    renderScroll(x, y, lim);
  }
  function requestAppFullscreen() {
    // Installed app: if the system bars are still showing, ask once per app
    // launch for true fullscreen (a touch is required for this). It is not left
    // when closing a comic, so the system's notice appears at most once.
    if (installedApp() && !nativeApp() && comic && !appFullscreenAsked && !fullscreenElement() && !fullscreenRequest && fullscreenSupported() && !window.matchMedia?.('(display-mode: fullscreen)').matches) {
      appFullscreenAsked = true;
      try { const request = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); request?.catch?.(() => {}); } catch { /* Not allowed. */ }
    }
  }
  function beginPinch() {
    const g = gesture; gesture = undefined;
    if ((g?.turn === 'drag' || g?.axis === 'strip') && pager && !pager.animating) void pagerRelease(0, 0);
    stopMotion(); clearStretch();
    if (!book || currentPage < 0 || loading || editing || popup || turning || touchPoints.size !== 2) { pinch = undefined; return; }
    const [a, b] = [...touchPoints.values()], distance = Math.hypot(a.x - b.x, a.y - b.y) || 1, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // (Where it began, to tell a two-finger tap from a pinch: see endPinch.)
    pinch = { distance, mid, frame: undefined, start: { at: performance.now(), distance, mid, width: pageWidth, left: stage.scrollLeft, top: stage.scrollTop }, spread: 0, travel: 0 };
    suppressClicksUntil = performance.now() + 600;
  }
  function updatePinch(event) {
    event.preventDefault();
    if (!pinch || touchPoints.size !== 2 || pinch.frame) return;
    // One zoom step per frame keeps pinching smooth on slower tablets.
    pinch.frame = requestAnimationFrame(() => {
      if (!pinch) return;
      pinch.frame = undefined;
      if (touchPoints.size !== 2) return;
      const [a, b] = [...touchPoints.values()], distance = Math.hypot(a.x - b.x, a.y - b.y) || 1, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ratio = distance / pinch.distance, pan = { x: mid.x - pinch.mid.x, y: mid.y - pinch.mid.y };
      pinch.spread = Math.max(pinch.spread, Math.abs(distance - pinch.start.distance)); pinch.travel = Math.max(pinch.travel, Math.hypot(mid.x - pinch.start.mid.x, mid.y - pinch.start.mid.y));
      if (Math.abs(ratio - 1) > .004 || Math.abs(pan.x) + Math.abs(pan.y) > .5) { zoom(ratio, pinch.mid, { anchor: 'finger', pan }); pinch.distance = distance; pinch.mid = mid; }
    });
  }
  // `lifted`: the fingers were lifted (not taken over by the system: then nothing opens).
  function endPinch({ lifted = false } = {}) {
    if (pinch?.frame) cancelAnimationFrame(pinch.frame);
    const ended = pinch; pinch = undefined; suppressClicksUntil = performance.now() + 600;
    // Quick menu (when chosen): two fingers tapped together, not pinching. The page is put back
    // exactly as it was (a tap moves the fingers a little), and the menu opens.
    if (lifted && ended?.start && quickMenuOn() && twoFingerTap({ duration: performance.now() - ended.start.at, spread: ended.spread, travel: ended.travel })) {
      const { width, left, top } = ended.start;
      if (Math.abs(pageWidth - width) > .5 || Math.abs(stage.scrollLeft - left) > .5 || Math.abs(stage.scrollTop - top) > .5) { setPageWidth(width); paintPanels(); scrollToPosition(left, top); }
      openQuickMenu(); return;
    }
    // Let go smaller than the fitted page: return to the fitted page.
    if (book && currentPage >= 0 && !editing && !loading && pageWidth < baselineWidth() * .98) layoutPage({ keepCenter: true });
  }
  function settleGesture(g) {
    if (g.turn === 'drag' || (g.axis === 'strip' && pager)) void pagerRelease(0, 0); else glide(0, 0);
  }
  // Which way a sideways drag goes on a page wider than the screen.
  function sideways(g, dx) {
    if (!turnBy().swipe) { g.axis = 'pan'; return; } // tapping only: slide, never turn
    if (pagerAllowed()) { g.axis = 'strip'; g.stripStart = clamp(g.startX, 0, g.limits.maxLeft); clearStretch(); return; }
    if (sideDragAction({ dx, canPan: true, atLeft: g.atLeft, atRight: g.atRight }) === 'pan') g.axis = 'pan';
    else { g.axis = 'x'; g.turn = 'release'; }
  }
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // The quick menu goes with a touch on the page (and nothing else happens with that touch).
    if (popup?._quick) { hidePopup(); suppressClicksUntil = performance.now() + 450; return; }
    if (!translationCard.hidden) hideTranslation();
    // A touch on the page puts the open card away (and does nothing else).
    if (whoCard.isOpen) { closeWho(); suppressClicksUntil = performance.now() + 450; return; }
    activePointers.add(event.pointerId);
    touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touchPoints.size >= 2) { if (touchPoints.size === 2) beginPinch(); return; }
    gesture = undefined;
    if (!book || currentPage < 0 || loading || editing || popup || turning || pager) return;
    cameraFinish?.();
    const now = performance.now(), caughtMoving = Boolean(motion) || Boolean(stretch.x || stretch.y);
    const caught = currentScroll(); stopMotion();
    const limits = scrollLimits();
    // A finger that catches a stretched page continues the stretch smoothly.
    const raw = (value, max, size) => value < 0 ? inverseRubberBand(value, size) : value > max ? max + inverseRubberBand(value - max, size) : value;
    gesture = { id: event.pointerId, x0: event.clientX, y0: event.clientY, t0: now, samples: [{ t: now, x: event.clientX, y: event.clientY }], axis: null, turn: null, distance: 0,
      limits, startX: raw(caught.x, limits.maxLeft, stage.clientWidth), startY: raw(caught.y, limits.maxTop, stage.clientHeight), caught: caughtMoving,
      session: serial, page: pageSerial, panel, guided, overview, scrollLeft: stage.scrollLeft, scrollTop: stage.scrollTop,
      atLeft: caught.x <= 6, atRight: caught.x >= limits.maxLeft - 6, canPanX: slideable() };
    // Balloon translator and Who is this?: a finger held still on the page.
    if (holdOn()) {
      const g = gesture;
      g.hold = setTimeout(() => {
        if (gesture !== g || g.axis || g.distance > 10 || touchPoints.size > 1 || pinch) return;
        g.held = true; void translateAt(g.x0, g.y0);
      }, 520);
    }
  });
  stage.addEventListener('pointermove', event => {
    if (touchPoints.has(event.pointerId)) touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch) { updatePinch(event); return; }
    const g = gesture;
    if (!g || g.id !== event.pointerId) return;
    const now = performance.now(), dx = event.clientX - g.x0, dy = event.clientY - g.y0;
    g.samples.push({ t: now, x: event.clientX, y: event.clientY }); if (g.samples.length > 20) g.samples.shift();
    g.distance = Math.max(g.distance, Math.hypot(dx, dy));
    if (g.hold && g.distance > 10) { clearTimeout(g.hold); g.hold = undefined; }
    // A swipe that began with a small vertical wobble is still a page turn:
    // if it soon becomes clearly sideways, undo the scroll and turn instead.
    if (g.axis === 'y' && !g.relocked && now - g.lockedAt < 260 && Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.6 && !(isZoomed() || panMode) && (turnBy().swipe || g.canPanX)) {
      g.relocked = true; renderScroll(clamp(g.startX, 0, g.limits.maxLeft), clamp(g.startY, 0, g.limits.maxTop), g.limits); clearStretch();
      if (g.canPanX) sideways(g, dx);
      else { g.axis = 'x'; g.turn = pagerAllowed() ? 'drag' : 'release'; if (g.turn === 'drag') pagerBegin(); }
    }
    if (!g.axis) {
      const zoomed = isZoomed() || panMode;
      const axis = lockAxis({ dx, dy, canScrollY: g.limits.maxTop > 1, zoomed });
      if (!axis) return;
      g.axis = axis; g.lockedAt = now;
      // A page wider than the screen slides across first, then the same drag
      // pulls the neighbouring page in (see stripMove).
      if (axis === 'x' && g.canPanX) sideways(g, dx);
      else if (axis === 'x' && !turnBy().swipe) g.axis = 'none'; // tapping only: a swipe does nothing
      else if (axis === 'x') g.turn = pagerAllowed() ? 'drag' : 'release';
      // Zoomed in and already at a side: pulling further outwards turns the page.
      if (axis === 'free' && turnBy().swipe && !panMode && Math.abs(dx) > Math.abs(dy) * 1.2 && ((dx > 0 && g.atLeft) || (dx < 0 && g.atRight)) && pagerAllowed({ zoomed: true })) { g.axis = 'x'; g.turn = 'drag'; }
      // Touch pointers already stay with the page (implicit capture). Capturing
      // them again makes the browser report a lost capture, which used to cancel
      // every swipe: the page trembled and sprang back instead of turning.
      if (event.pointerType === 'mouse') { try { stage.setPointerCapture(event.pointerId); } catch { /* Not capturable. */ } }
      if (g.turn === 'drag') pagerBegin();
    }
    event.preventDefault();
    if (g.axis === 'y' || g.axis === 'free' || g.axis === 'pan') dragScroll(g, event);
    else if (g.axis === 'strip') stripMove(g, dx);
    else if (g.axis === 'x' && g.turn === 'drag') pagerDrag(dx);
  });
  function handleTap(g, event, now) {
    const duration = now - g.t0, dx = event.clientX - g.x0, dy = event.clientY - g.y0;
    const unchanged = g.session === serial && g.page === pageSerial && g.panel === panel && g.guided === guided && g.overview === overview && Math.abs(stage.scrollTop - g.scrollTop) < 3;
    // Enlarge balloons: a tap on a balloon brings it out bigger (anywhere on the page;
    // a double tap still zooms in there). A tap elsewhere does what it always did.
    if (enlargeOn() && unchanged && !activePointers.size && g.distance < 9 && duration < 400 && !editing && !popup && !loading && !turning && !pager) {
      // Balloon by balloon: the corners go from balloon to balloon; a tap in the middle stops it going by itself.
      if (stepsOn() && swipeAllowed() && !panMode) {
        const area = stage.getBoundingClientRect(), side = area.width > 0 ? (event.clientX - area.left) / area.width : .5;
        if (side < .25 || side > .75) {
          event.preventDefault(); suppressClicksUntil = now + 450;
          if (lastTap) { clearTimeout(lastTap.timer); lastTap = undefined; }
          stepBy(side > .75 ? 1 : -1);
          return;
        }
        balloonStepper.stop();
      }
      const balloon = balloonAtPoint(event.clientX, event.clientY);
      if (balloon) {
        suppressClicksUntil = now + 450;
        if (lastTap && now - lastTap.time < 300 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 40) {
          clearTimeout(lastTap.timer); lastTap = undefined;
          if (book && currentPage >= 0 && !loading) { if (isZoomed()) layoutPage({ keepCenter: true }); else zoom(2.2, { x: event.clientX, y: event.clientY }); syncGestureMode(); }
          return;
        }
        if (lastTap) clearTimeout(lastTap.timer);
        const mySession = serial, myPage = pageSerial;
        lastTap = { time: now, x: event.clientX, y: event.clientY, timer: setTimeout(() => { lastTap = undefined; if (mySession === serial && myPage === pageSerial && openEnlarged(balloon) === true && stepsOn()) void balloonStepper.shown(balloon); }, 260) };
        return;
      }
      // This page's balloons are not known yet: they are looked for now, for the next tap.
      if (!shownBalloons()) findShownBalloons();
    }
    const box = stage.getBoundingClientRect(), x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    const style = getComputedStyle(stage);
    const inset = edge => Math.max(0, parseFloat(style.getPropertyValue(`--reader-safe-${edge}`)) || 0);
    const insideSafeArea = event.clientX >= box.left + inset('left') && event.clientX <= box.right - inset('right') && event.clientY >= box.top + inset('top') && event.clientY <= box.bottom - inset('bottom');
    const sidesTurn = turnBy().tap;
    const tapDelta = sidesTurn ? decideTapNavigation({ x, y, dx, dy, distance: g.distance, duration, unchanged: unchanged && Math.abs(stage.scrollLeft - g.scrollLeft) < 3, insideSafeArea,
      zoomed: !swipeAllowed(), panning: panMode, editing, popup: Boolean(popup), loading, analysisPending, multiTouch: activePointers.size > 0, dragging: false }) : 0;
    if (tapDelta) { event.preventDefault(); suppressClicksUntil = now + 450; void move(tapDelta); return; }
    const middle = x > .25 && x < .75 || !sidesTurn;
    if (unchanged && !activePointers.size && g.distance < 9 && Math.abs(stage.scrollLeft - g.scrollLeft) < 3 && duration < 400 && !editing && !popup && (middle || (isZoomed() && !guided))) {
      suppressClicksUntil = now + 450;
      // Double tap zooms into that spot (or back to the fitted page); a single
      // tap still shows or hides the controls after a short wait.
      if (lastTap && now - lastTap.time < 300 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 40) {
        clearTimeout(lastTap.timer); lastTap = undefined;
        if (book && currentPage >= 0 && !loading) { if (isZoomed()) layoutPage({ keepCenter: true }); else zoom(2.2, { x: event.clientX, y: event.clientY }); syncGestureMode(); }
        return;
      }
      if (lastTap) clearTimeout(lastTap.timer);
      const centred = y > .15 && y < .85 && middle;
      lastTap = { time: now, x: event.clientX, y: event.clientY, timer: setTimeout(() => { lastTap = undefined; if (centred) setImmersive(!immersive); }, 300) };
    }
  }
  stage.addEventListener('pointerup', event => {
    touchPoints.delete(event.pointerId); activePointers.delete(event.pointerId);
    if (pinch) { if (touchPoints.size < 2) endPinch({ lifted: true }); return; }
    requestAppFullscreen();
    const g = gesture;
    if (!g || g.id !== event.pointerId) return;
    gesture = undefined;
    try { if (stage.hasPointerCapture?.(event.pointerId)) stage.releasePointerCapture(event.pointerId); } catch { /* Already released. */ }
    // Held for the translator: nothing else happens when the finger lifts.
    clearTimeout(g.hold); if (g.held) { suppressClicksUntil = performance.now() + 450; return; }
    const now = performance.now(), velocity = releaseVelocity(g.samples, now), dx = event.clientX - g.x0;
    if (g.axis === 'y' || g.axis === 'free' || g.axis === 'pan') { suppressClicksUntil = now + 450; glide(g.axis === 'y' ? 0 : -velocity.x, g.axis === 'pan' ? 0 : -velocity.y); return; }
    if (g.axis === 'strip') {
      suppressClicksUntil = now + 600;
      // Pulled past the page's edge: turn, or spring back to the edge.
      if (pager?.offset) { void pagerRelease(pager.offset, velocity.x); return; }
      if (pager) pagerFinish(pager);
      glide(-velocity.x, 0); return;
    }
    if (g.axis === 'x') {
      suppressClicksUntil = now + 600;
      if (g.turn === 'drag') { void pagerRelease(dx, velocity.x); return; }
      // Panel view: a swipe moves to the next or previous panel.
      const unchanged = g.session === serial && g.page === pageSerial && g.panel === panel && g.guided === guided && g.overview === overview;
      const delta = unchanged && swipeAllowed() ? decidePageTurn({ dx, vx: velocity.x, width: stage.clientWidth, resistance: swipeResistance(), direction: rtl() ? 'rtl' : 'ltr' }) : 0;
      if (delta) void move(delta);
      return;
    }
    if (g.axis === 'none') { suppressClicksUntil = now + 450; return; }
    // A tap. Touching a gliding page only stops it, like on iOS.
    if (g.caught) { suppressClicksUntil = now + 450; glide(0, 0); return; }
    handleTap(g, event, now);
  });
  stage.addEventListener('pointercancel', event => {
    touchPoints.delete(event.pointerId); activePointers.delete(event.pointerId);
    if (pinch) { if (touchPoints.size < 2) endPinch(); return; }
    const g = gesture; if (!g || g.id !== event.pointerId) return;
    clearTimeout(g.hold); gesture = undefined; suppressClicksUntil = performance.now() + 600; settleGesture(g);
  });
  // A finger lifted outside the page (without capture) still ends its gesture.
  const forgetPointer = event => {
    if (!touchPoints.has(event.pointerId)) return;
    touchPoints.delete(event.pointerId); activePointers.delete(event.pointerId);
    if (pinch && touchPoints.size < 2) endPinch();
    const g = gesture; if (g?.id === event.pointerId) { clearTimeout(g.hold); gesture = undefined; settleGesture(g); }
  };
  window.addEventListener('pointerup', forgetPointer); window.addEventListener('pointercancel', forgetPointer);
  window.addEventListener('blur', () => { touchPoints.clear(); activePointers.clear(); cancelledPointers.clear(); closeIntent = undefined; if (pinch?.frame) cancelAnimationFrame(pinch.frame); pinch = undefined; resetGesture(); });
  dialog.addEventListener('keydown', () => keepAwake.activity(), true);
  dialog.addEventListener('pointerdown', event => {
    keepAwake.activity(); postponePersistence();
    if (event.isPrimary !== false) suppressClicksUntil = 0;
    if (event.target.closest?.('#reader-close') && event.isPrimary !== false && (event.pointerType !== 'mouse' || event.button === 0)) closeIntent = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
    else closeIntent = undefined;
  }, true);
  dialog.addEventListener('click', event => {
    if (event.detail > 0 && performance.now() < suppressClicksUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  function teardown({ closeDialog = true, notifyChange = true } = {}) {
    // Closing stops reading aloud; opening the next comic of the folder keeps it going.
    if (closeDialog) { stopAloud({ why: 'reader closed' }); backgroundStop(); natural?.dispose(); natural = null; if (lockScreen.locked) { lockScreen.unlock(); lockEnded({ quiet: true }); } } else { aloud.key = ''; aloud.token++; speaker.cancel(); soundscape.stopVoices(); }
    navigationTimer.reset(); navigationSessionShown = false; navigationPointerFocus = false; slideHintShown = false; keepAwake.stop(); thumbWorker.stop(); aheadBlobs.clear();
    tip = null; tipShownPage = -1; clearTimeout(tipNoteTimer); tipNote.hidden = true; tipBadge.hidden = true;
    const wasReading = Boolean(comic);
    if (comic && book && currentPage >= 0) persist(false, { observe: false });
    clearTimeout(persistenceTimer); persistenceTimer = undefined;
    if (wasReading) observePersistence({ immediate: true });
    const warning = storageWarning;
    serial++; pageSerial++; pageTransition.cancel(); turning = false; overview = false; guidedMode = 'whole'; cancelAnalysis(); cancelCamera(); cancelPrefetch(); pageController?.abort(); sessionController?.abort();
    pageController = sessionController = undefined;
    book?.close(); book = undefined; rangeBuffer?.clear(); rangeBuffer = undefined;
    hideTranslation(); closeWho(); whoState.pages.clear(); whoState.jobs.clear(); whoState.names = []; whoState.context = null; balloonStepper.reset(); orderPanelFinds.clear(); wallPictures.clear(); balloonZoom.close({ instant: true }); shownDrawable = null; translation.pages.clear(); balloonFinds.clear(); readableMemo = { key: '', found: null, steps: [] }; laidStep = null; laidSteps = null; laidPage = -1; balloonJobs.length = 0; dotsAt = ''; clearTimeout(dotsTimer); stepDots.classList.remove('is-visible'); comic = undefined; currentPage = -1; currentCrop = null; panel = 0; guidedFallbackPage = -1; positionCommitted = false; loading = false; editing = false; panMode = false; resumeButton.hidden = true; pointer = undefined; draft = [];
    clearTimeout(restoreTimer); clearTimeout(hintTimer); clearTimeout(thumbSeedTimer); thumbSeedTimer = undefined; fitHint.hidden = true; clearTimeout(voiceNoteTimer); voiceNote.hidden = true; hidePopup(); resetGesture(); pagerAbort(); stopMotion(); clearStretch(); clearDecoded(); touchPoints.clear(); activePointers.clear(); cancelledPointers.clear(); closeIntent = undefined; dialog.classList.remove('editing-panels', 'reader-immersive', 'reader-loading', 'reader-error', 'reader-controls-sleeping', 'reader-fit-fill', 'reader-panning', 'reader-guided', 'reader-guided-moving'); immersive = false; restoreButton.hidden = true;
    overlay.replaceChildren(); overlay.classList.remove('editing');
    image.removeAttribute('src'); showImage(false); imageWidth = imageHeight = pageWidth = 0;
    wrap.style.removeProperty('width'); wrap.style.removeProperty('min-height'); wrap.style.removeProperty('margin-top');
    if (currentURL) URL.revokeObjectURL(currentURL); currentURL = undefined;
    for (const url of pendingURLs) URL.revokeObjectURL(url); pendingURLs.clear();
    storageWarning = ''; lastStatus = ''; errorStatus = false; retryPage = undefined; status.replaceChildren();
    if (closeDialog && dialog.open) dialog.close();
    if (closeDialog && fullscreenOwned && fullscreenElement() === fullscreenTarget) exitFullscreen();
    if (closeDialog) fullscreenOwned = false;
    if (warning && closeDialog) {
      const toast = document.getElementById('toast');
      if (toast) { toast.textContent = warning; toast.hidden = false; setTimeout(() => { if (toast.textContent === warning) toast.hidden = true; }, 7000); }
    }
    activity(false, false); if (notifyChange) notify();
  }

  buttons.close.addEventListener('click', event => {
    // A drag ending over a newly revealed button is not an exit intent.
    // detail=0 preserves keyboard and assistive-technology activation.
    const intentionalPointer = closeIntent && performance.now() - closeIntent.time < 1500 && Math.hypot(event.clientX - closeIntent.x, event.clientY - closeIntent.y) < 10;
    closeIntent = undefined;
    if (event.detail > 0 && !intentionalPointer) { event.preventDefault(); return; }
    teardown();
  });
  buttons.prev.addEventListener('click', () => move(-1)); buttons.next.addEventListener('click', () => move(1));
  quickButtons.prev.addEventListener('click', () => { navigationTimer.reveal(); move(-1); });
  quickButtons.next.addEventListener('click', () => { navigationTimer.reveal(); move(1); });
  // Pointer focus or a hovering cursor must not pin controls over the art.
  quickNavigation.addEventListener('pointerdown', () => { navigationPointerFocus = true; navigationTimer.setKeyboardFocused(false); });
  dialog.addEventListener('keydown', () => { navigationPointerFocus = false; }, true);
  const keyboardNavigationFocus = () => navigationTimer.setKeyboardFocused(!navigationPointerFocus && Boolean(quickNavigation.querySelector(':focus-visible')));
  quickNavigation.addEventListener('focusin', keyboardNavigationFocus);
  quickNavigation.addEventListener('focusout', () => queueMicrotask(keyboardNavigationFocus));
  quickNavigation.addEventListener('keydown', keyboardNavigationFocus);
  buttons.finish.addEventListener('click', markRead);
  buttons['zoom-in'].addEventListener('click', () => zoom(1.3)); buttons['zoom-out'].addEventListener('click', () => zoom(1 / 1.3));
  buttons.fit.addEventListener('click', chooseFitMode); fillButton.addEventListener('click', () => selectFitMode('fill'));
  featureButtons.navigate.addEventListener('click', chooseNavigator);
  featureButtons.bookmarks.addEventListener('click', chooseBookmarks);
  featureButtons.appearance.addEventListener('click', () => chooseAppearance());
  panButton.addEventListener('click', () => setPanMode(!panMode)); resumeButton.addEventListener('click', () => setPanMode(false));
  restoreButton.addEventListener('focus', wakeRestore); restoreButton.addEventListener('pointerover', wakeRestore);
  restoreButton.addEventListener('blur', wakeRestore); restoreButton.addEventListener('pointerleave', wakeRestore);
  immersiveButton.addEventListener('click', () => { setImmersive(!immersive, { requestScreen: !immersive }); persist(); updateControls(); });
  restoreButton.addEventListener('click', () => { setImmersive(false); stage.focus({ preventScroll: true }); });
  fullscreenButton.addEventListener('click', () => {
    setImmersive(true);
    if (fullscreenElement()) exitFullscreen(); else ensureFullscreen();
  });
  buttons.guided.addEventListener('click', () => {
    if (!book || loading || currentPage < 0) return;
    if (guided) disableGuided(); else void enableGuided();
  });
  buttons['edit-panels'].addEventListener('click', () => choosePanelOptions());
  input.addEventListener('change', () => {
    if (!book || loading || editing) return;
    const value = Number(input.value);
    if (!Number.isFinite(value) || !input.value.trim()) { input.value = String(currentPage + 1); return; }
    void showPage(clamp(Math.floor(value) - 1, 0, book.pageCount - 1)); input.blur();
  });
  function dismissReaderControls(event) {
    event.preventDefault();
    if (balloonZoom.isOpen) { balloonStepper.stop(); balloonZoom.close(); return; }
    if (whoCard.isOpen) { closeWho(); return; }
    if (editing) finishEditing();
    else if (popup) { hidePopup(); updateControls(); normalStatus(); }
    else { setImmersive(false); wakeRestore(); }
  }
  dialog.addEventListener('cancel', dismissReaderControls);
  dialog.addEventListener('close', () => {
    if (dialog.open || !comic) return;
    // An unexpected native dismissal keeps the book, decoded page and progress
    // in this same session. Explicit Library/close() clear comic before closing.
    // (With a name's card open, it was meant for the card: only that goes.)
    const mySession = serial, card = whoCard.isOpen; if (card) closeWho();
    requestAnimationFrame(() => {
      if (serial !== mySession || !comic || dialog.open) return;
      try { dialog.showModal(); if (!card) setImmersive(false); syncViewport(); stage.focus({ preventScroll: true }); }
      catch { /* Navigation away may make the document temporarily inactive. */ }
    });
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') { if (fullscreenElement()) exitFullscreen(); dismissReaderControls(event); event.stopPropagation(); return; }
    if (popup && event.key === 'Tab') {
      const focusable = [...popup.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')].filter(node => !node.hidden);
      const first = focusable[0], last = focusable.at(-1);
      if (first && (event.shiftKey && (document.activeElement === first || !popup.contains(document.activeElement)))) { event.preventDefault(); last.focus(); }
      else if (last && !event.shiftKey && (document.activeElement === last || !popup.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      return;
    }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || event.ctrlKey || event.altKey || event.metaKey) return;
    let delta;
    if (event.key === 'ArrowLeft') delta = rtl() ? 1 : -1;
    else if (event.key === 'ArrowRight') delta = rtl() ? -1 : 1;
    else if (event.key === 'PageDown' || (event.key === ' ' && event.target === stage)) { event.preventDefault(); void move(1, { stepScroll: true }); return; }
    else if (event.key === 'PageUp') { event.preventDefault(); void move(-1, { stepScroll: true }); return; }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.3); }
    else if (event.key === '-') { event.preventDefault(); zoom(1 / 1.3); }
    if (delta) { event.preventDefault(); void move(delta); }
  });
  window.addEventListener('resize', syncViewport); window.addEventListener('orientationchange', syncViewport);
  window.visualViewport?.addEventListener('resize', syncViewport);
  const fullscreenChanged = () => {
    if (fullscreenRequest && fullscreenElement() === fullscreenTarget) finishFullscreenRequest(fullscreenRequest);
    if (!fullscreenElement()) fullscreenOwned = false;
    // Full screen puts the whole app on top of the open reader, which then
    // looked like the library and ignored every touch. Bring the reader back
    // to the front (its own close handler ignores this immediate reopen).
    const owner = fullscreenElement();
    if (owner && dialog.open && owner !== dialog && owner.contains(dialog)) { try { dialog.close(); dialog.showModal(); stage.focus({ preventScroll: true }); } catch { /* Kept as it is. */ } }
    syncViewport();
  };
  document.addEventListener('fullscreenchange', fullscreenChanged); document.addEventListener('webkitfullscreenchange', fullscreenChanged);
  const fullscreenFailed = () => { if (fullscreenRequest) finishFullscreenRequest(fullscreenRequest, true); };
  document.addEventListener('fullscreenerror', fullscreenFailed); document.addEventListener('webkitfullscreenerror', fullscreenFailed);
  window.addEventListener('pagehide', () => { if (comic) { persist(false, { observe: false }); observePersistence({ immediate: true }); } });
  document.addEventListener('visibilitychange', () => {
    // Reading stops when the screen turns off, unless listening with the screen
    // off is allowed: then it goes on, and any movement on the page lands at once.
    const listening = aloud.on && screenOffActive();
    if (document.hidden && aloud.on && !listening) stopAloud({ why: 'screen turned off (listening with the screen off is not on)' });
    if (document.hidden && listening) { landMotion(); listenAhead(); }
    if (listening) { noteAloud(document.hidden ? 'screen off' : 'screen on', { page: currentPage + 1 }); aloud.beat = 0; aloudTick(); }
    if (document.hidden && comic) { if (!listening) cancelPrefetch(); persist(false, { observe: false }); observePersistence({ immediate: true }); } else if (comic) schedulePrefetch();
  });

  const controller = {
    // atPage (0 = the first page): open there instead of at the saved place
    // (a collection's reading tip: "open at chapter 8").
    async open(value, source, { fromStart = false, atPage = null } = {}) {
      teardown({ closeDialog: false, notifyChange: false });
      comic = value; sessionController = new AbortController(); loadTip(value);
      const mySerial = serial, currentSession = sessionController;
      const start = Number.isInteger(atPage) && atPage >= 0 ? atPage : null;
      const saved = fromStart || start !== null ? undefined : store.state.progress[value.id]; overview = false; guided = Boolean(store.state.settings.readerGuided); panel = saved?.panel || 0;
      localize(); element('reader-title').textContent = value.metadata?.title || value.name || 'CloudPanels';
      loading = true; currentPage = -1; updateControls(); showImage(false);
      const pdf = /\.pdf$/i.test(source.name || value.name); statusMessage(pdf ? text().loadingPdf : text().loading);
      if (!dialog.open) dialog.showModal(); setImmersive(true); syncViewport(); activity(true, true); stage.focus({ preventScroll: true });
      if (keepAwakeEnabled()) keepAwake.start();
      applyTranslate();
      const budget = clamp(Number(store.state.settings.cacheMiB) || 64, 16, 256) * MiB;
      rangeBuffer = new ReadingRangeBuffer(source, budget, currentSession.signal);
      try {
        const opened = await openComic({ name: source.name || value.name, size: source.size, blob: source.blob, readFresh: source.read?.bind(source),
          read: rangeBuffer.read.bind(rangeBuffer) }, { signal: currentSession.signal,
          onProgress: info => { if (mySerial !== serial || !loading) return;
            if (info.phase === 'download' && info.total > 8 * MiB) statusMessage(text().downloading(Math.floor(info.loaded / info.total * 100)));
            else if (info.phase === 'extract') statusMessage(text().extracting);
            else if (info.phase === 'index') statusMessage(text().indexing); } });
        if (mySerial !== serial || currentSession.signal.aborted) { opened.close(); return; }
        book = opened;
        // Supplement missing fields without overwriting the user's corrections.
        const additions = {}, metadata = value.metadata || {};
        for (const name of ['publisher', 'volume', 'issue', 'year']) if (!metadata[name] && opened.metadata?.[name]) additions[name] = opened.metadata[name];
        if (!metadata.characters?.length && opened.metadata?.characters) additions.characters = String(opened.metadata.characters).split(/[,;]/).map(s => s.trim()).filter(Boolean);
        if (Object.keys(additions).length) { store.updateComic(value.id, additions); checkSaved(); }
        await showPage(clamp(start ?? (saved?.page || 0), 0, opened.pageCount - 1), saved?.panel || 0, { targetOverview: Boolean(saved?.overview) });
        // Page-by-page formats (CBZ, images) continue downloading the rest of
        // the comic into temporary memory, so the following pages open at once.
        if (opened.type === 'cbz' && mySerial === serial) void rangeBuffer.loadWhole().then(done => { if (done && book === opened) schedulePrefetch(); });
      } catch (error) {
        if (mySerial !== serial || currentSession.signal.aborted) return;
        loading = false; updateControls();
        const message = error?.message || text().failed;
        statusMessage(message, true); throw error;
      }
    },
    close() { teardown(); },
    /** A short message on the reader (for example after the phone closed the app while listening). */
    notice(message, duration = 8000) { if (dialog.open && message) showVoiceNote(String(message), duration); },
    // Closing also releases PDF worker/document memory and the current page,
    // rather than merely emptying a counter while decoded pages remain alive.
    clearBuffer() { teardown(); },
    // Settings → Clear thumbnails also forgets the page navigator's pictures.
    clearThumbnails() { return pageThumbs.clear(); },
    get bufferedBytes() { return (rangeBuffer?.bytes || 0) + (rangeBuffer?.wholeBytes || 0) + (book?.bufferedBytes || 0); },
    /** Turning, loading or looking at a page, or a finger on it: background work waits. */
    busy() { return Boolean(dialog.open && (loading || turning || pager || gesture || pinch || balloonTurning || analysisPending)); },
    /** The open comic's whole file, once all of it is in temporary memory (a
     * CBZ read from the cloud): to keep it on the device without downloading
     * it again. `blob()` makes the copy when it is wanted. null otherwise. */
    wholeFile() {
      try {
        const buffer = rangeBuffer, open = comic;
        if (!dialog.open || !open?.id || !buffer?.chunks || !(buffer.source?.size > 0) || buffer.wholeBytes !== buffer.source.size) return null;
        const chunks = buffer.chunks.slice();
        return { id: open.id, size: buffer.source.size, blob: () => new Blob(chunks) };
      } catch { return null; }
    },
    /**
     * What the reader is doing, for the diagnostics' black box (no comic names):
     * where in the comic, which reading modes, what it is busy with.
     */
    snapshot() {
      try {
        if (!dialog.open) return { open: false };
        return { open: true, page: currentPage, pages: book?.pageCount || 0, loading, turning, paging: Boolean(pager), touch: Boolean(gesture || pinch),
          spread: spreadPages.length > 1, guided, overview, analysis: analysisPending, balloons: balloonRunning, steps: stepsMode(), enlarge: enlargeOn(),
          translate: translateOn(), who: whoOn(), aloud: aloud.on, listen: listenState || '', image: [imageWidth, imageHeight], width: Math.round(pageWidth), buffered: Math.round(controller.bufferedBytes / 1048576) };
      } catch { return { open: Boolean(dialog?.open) }; }
    },
  };
  return controller;
}
