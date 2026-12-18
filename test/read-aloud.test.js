import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, linesForStep, pickVoice, utteranceSettings, panelsKeyOf, scriptKey, createSpeaker, requestPageScript, scriptRequestNote, scriptInstructions, requestTranslations, balloonAt, linesAtPoint, linesToBalloons, balloonUnder, cheapestMatch, worthRetrying } from '../src/read-aloud.js';

const reply = JSON.stringify({ language: 'pt-BR', lines: [
  { panel: 1, x: .3, y: .1, kind: 'caption', speaker: 'narrator', voice: 'narrator', tone: 'normal', text: 'Mais tarde…' },
  { panel: 1, x: .6, y: .2, kind: 'speech', speaker: 'Ana', voice: 'woman', tone: 'shout', text: 'Você  chegou\ntarde!' },
  { panel: 2, x: .2, y: .6, kind: 'sfx', speaker: '', voice: 'man', tone: 'normal', text: 'BOOM' },
  { panel: 2, x: .25, y: .7, kind: 'speech', speaker: 'Rui', voice: 'man', tone: 'whisper', text: 'O trem atrasou.' },
  { panel: 0, x: .8, y: .75, kind: 'thought', speaker: 'Rui', voice: 'man', tone: 'sad', text: 'De novo...' },
] });
const panels = [{ x: 0, y: 0, width: 1, height: .45 }, { x: 0, y: .5, width: .5, height: .5 }, { x: .5, y: .5, width: .5, height: .5 }];

test('the AI reply becomes a checked page script, even with words around the JSON', () => {
  const script = parseScript(`Here it is:\n${reply}\nDone.`, { panelCount: 3, panelsKey: panelsKeyOf(panels) });
  assert.equal(script.language, 'pt-BR');
  assert.equal(script.lines.length, 5);
  assert.equal(script.lines[1].text, 'Você chegou tarde!', 'spaces and line breaks are tidied');
  assert.equal(script.lines[1].tone, 'shout');
  assert.equal(script.panelsKey, panelsKeyOf(panels));
  const odd = parseScript(JSON.stringify({ language: 'und', lines: [{ panel: 9, x: 'left', y: 3, kind: 'yell', voice: 'dragon', tone: 'mad', text: ' Hi ' }, { text: '' }, null] }), { panelCount: 2 });
  assert.deepEqual(odd.lines, [{ panel: 0, x: null, y: 1, kind: 'speech', tone: 'normal', voice: 'man', speaker: '', text: 'Hi' }], 'unknown values fall back, empty lines are dropped');
  assert.equal(odd.language, '');
  assert.throws(() => parseScript('Sorry, no.'), /did not describe/);
  assert.throws(() => parseScript('{not json}'), /did not describe/);
});

test('each panel reads its own lines in order; sound effects wait for later', () => {
  const script = parseScript(reply, { panelCount: 3, panelsKey: panelsKeyOf(panels) });
  const texts = step => linesForStep(script, { rects: panels, panelsKey: panelsKeyOf(panels), ...step }).map(line => line.text);
  assert.deepEqual(texts({ panel: 0 }), ['Mais tarde…', 'Você chegou tarde!']);
  assert.deepEqual(texts({ panel: 1 }), ['O trem atrasou.'], 'BOOM is not read by the device voice');
  assert.deepEqual(texts({ panel: 2 }), ['De novo...'], 'a line without a panel number goes where it sits');
  assert.deepEqual(texts({ panel: 0, overview: true }), [], 'the whole page view reads nothing');
  assert.deepEqual(linesForStep(script, { rects: [] }).map(line => line.text), ['Mais tarde…', 'Você chegou tarde!', 'O trem atrasou.', 'De novo...'], 'a whole page reads everything');
});

test('when the panels change (or the page is read in parts) lines follow their place on the page', () => {
  const script = parseScript(reply, { panelCount: 3, panelsKey: panelsKeyOf(panels) });
  const parts = [{ x: 0, y: 0, width: .55, height: .55 }, { x: .45, y: 0, width: .55, height: .55 }, { x: 0, y: .45, width: .55, height: .55 }, { x: .45, y: .45, width: .55, height: .55 }];
  const texts = panel => linesForStep(script, { rects: parts, panel, panelsKey: '' }).map(line => line.text);
  assert.deepEqual(texts(0), ['Mais tarde…']);
  assert.deepEqual(texts(1), ['Você chegou tarde!']);
  assert.deepEqual(texts(2), ['O trem atrasou.']);
  assert.deepEqual(texts(3), ['De novo...']);
  const placeless = parseScript(JSON.stringify({ lines: [{ x: .1, y: .1, text: 'A' }, { text: 'B' }, { x: .9, y: .9, text: 'C' }] }));
  assert.deepEqual(linesForStep(placeless, { rects: parts, panel: 0 }).map(line => line.text), ['A', 'B'], 'a line with no place stays with the one before it');
});

test('readable balloons: each close view reads the balloons it shows; the whole panel keeps its description', async () => {
  const { readableSteps } = await import('../src/readable-steps.js');
  const page = [{ x: .05, y: .05, width: .9, height: .42 }, { x: .05, y: .5, width: .9, height: .45 }];
  const balloon = (x, y) => ({ x: x - .02, y: y - .01, width: .2, height: .06, text: { x, y, width: .16, height: .04 }, letter: .0075 });
  const steps = readableSteps({ steps: page, balloons: [balloon(.12, .08), balloon(.62, .1), balloon(.12, .6)], imageWidth: 1988, imageHeight: 3056, availableWidth: 412, availableHeight: 860, margin: 10, target: 9.5 });
  const views = steps.map((step, index) => step.part && step.family === 0 ? index : -1).filter(index => index >= 0);
  assert.equal(views.length, 2, 'the top panel is shown in two close views');
  const script = parseScript(JSON.stringify({ lines: [
    { panel: 1, x: .5, y: .2, kind: 'scene', text: 'A street at night.' }, { panel: 1, x: .2, y: .1, text: 'Left!' }, { panel: 1, text: 'And on.' },
    { panel: 1, x: .7, y: .12, text: 'Right!' }, { panel: 2, x: .2, y: .62, text: 'Below.' }] }), { panelCount: 2, panelsKey: panelsKeyOf(page), describe: true });
  const texts = panel => linesForStep(script, { rects: steps, panel, panelsKey: panelsKeyOf(page), numberedRects: page, scenes: true }).map(line => line.text);
  assert.deepEqual(texts(0), ['A street at night.'], 'the panel shown whole: its description');
  assert.deepEqual(texts(views[0]), ['Left!', 'And on.'], 'a line with no place stays with the one before it');
  assert.deepEqual(texts(views[1]), ['Right!']);
  const below = steps.findIndex(step => step.family === 1 && !step.part);
  assert.ok(below > views[1]);
  assert.deepEqual(steps.slice(below).flatMap((step, index) => texts(below + index)), ['Below.'], 'nothing is lost or read twice');
  // Lines placed only by where they are (no panel numbers) stay with their own panel,
  // even where a close view of the panel above reaches over it.
  const placed = parseScript(JSON.stringify({ lines: [{ x: .2, y: .1, text: 'Left!' }, { x: .7, y: .12, text: 'Right!' }, { x: .2, y: .55, text: 'Under, no balloon found.' }, { x: .2, y: .62, text: 'Below.' }] }));
  const where = panel => linesForStep(placed, { rects: steps, panel, panelsKey: '' }).map(line => line.text);
  assert.ok(steps[views[0]].y + steps[views[0]].height > .55, 'the close view does reach over the panel below');
  assert.deepEqual([...views.flatMap(where)], ['Left!', 'Right!']);
  assert.deepEqual(steps.slice(below).flatMap((step, index) => where(below + index)), ['Under, no balloon found.', 'Below.']);
});

test('the device voice matches the language, preferring the exact region and nicer voices', () => {
  const voices = [{ name: 'Joana', lang: 'pt-PT' }, { name: 'Luciana', lang: 'pt-BR' }, { name: 'Google português do Brasil', lang: 'pt_BR' }, { name: 'Samantha', lang: 'en-US', default: true }];
  assert.equal(pickVoice(voices, 'pt-BR').name, 'Google português do Brasil');
  assert.equal(pickVoice(voices, 'pt-PT').name, 'Joana');
  assert.equal(pickVoice(voices, 'en-GB').name, 'Samantha', 'same language, other region');
  assert.equal(pickVoice(voices, 'ja-JP'), null);
  assert.equal(pickVoice([], 'en-US'), null);
});

test('shouts are a little faster and higher, whispers softer, children higher', () => {
  const normal = utteranceSettings({ tone: 'normal', voice: 'narrator' });
  const shout = utteranceSettings({ tone: 'shout', voice: 'man' }), whisper = utteranceSettings({ tone: 'whisper', voice: 'man' });
  assert.ok(shout.rate > normal.rate && whisper.volume < normal.volume);
  assert.ok(utteranceSettings({ voice: 'girl' }).pitch > utteranceSettings({ voice: 'man' }).pitch);
  for (const settings of [shout, whisper, utteranceSettings({ voice: 'creature', tone: 'scared', kind: 'thought' }, 3)]) {
    assert.ok(settings.rate >= .5 && settings.rate <= 2 && settings.pitch >= .5 && settings.pitch <= 2 && settings.volume > 0 && settings.volume <= 1);
  }
});

test('each page of each comic has its own place on the device', () => {
  const comic = { id: 'mega:1', source: 'mega', size: 1234, name: 'Saga 001.cbr' };
  assert.notEqual(scriptKey(comic, 0), scriptKey(comic, 1));
  assert.notEqual(scriptKey(comic, 2), scriptKey({ ...comic, size: 999 }, 2));
  assert.equal(scriptKey(null, 0), null);
  assert.equal(scriptKey(comic, undefined), null);
  assert.notEqual(panelsKeyOf(panels), panelsKeyOf(panels.slice(1)));
  assert.equal(panelsKeyOf([]), '');
});

function fakeSynth() {
  const spoken = [];
  return { spoken, getVoices: () => [{ name: 'Luciana', lang: 'pt-BR' }], cancel() { this.cancelled = (this.cancelled || 0) + 1; },
    speak(utterance) { spoken.push(utterance); setTimeout(() => utterance.onend?.(), 5); } };
}
class FakeUtterance { constructor(text) { this.text = text; } }

test('the speaker reads lines one after another with the right voice, and stops when cancelled', async () => {
  const synth = fakeSynth(), speaker = createSpeaker({ synth, Utterance: FakeUtterance, wait: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 5))) });
  const done = await speaker.speak([{ text: 'Um.', tone: 'shout', voice: 'man' }, { text: 'Dois.' }], { language: 'pt-BR' });
  assert.equal(done, true);
  assert.deepEqual(synth.spoken.map(u => u.text), ['Um.', 'Dois.']);
  assert.equal(synth.spoken[0].voice.name, 'Luciana'); assert.equal(synth.spoken[0].lang, 'pt-BR');
  assert.ok(synth.spoken[0].rate > synth.spoken[1].rate, 'the shout is quicker');
  const reading = speaker.speak([{ text: 'Três.' }, { text: 'Quatro.' }, { text: 'Cinco.' }], { language: 'pt-BR' });
  setTimeout(() => speaker.cancel(), 12);
  assert.equal(await reading, false);
  assert.ok(synth.spoken.length < 5, 'it stopped before the end');
  assert.equal(await createSpeaker({ synth: undefined, Utterance: undefined }).speak([{ text: 'x' }]), false, 'no voice on the device: nothing happens');
});

test('the page goes to the AI with the user key and comes back as a script', async () => {
  let sent;
  const fetchImpl = async (url, options) => { sent = { url, ...options, body: JSON.parse(options.body) }; return { ok: true, json: async () => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: reply }] }) }; };
  const script = await requestPageScript({ key: 'sk-test', image: 'AAAA', panelCount: 3, panelsKey: 'k', fetchImpl });
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.headers['x-api-key'], 'sk-test');
  assert.equal(sent.body.messages[0].content[0].source.data, 'AAAA');
  assert.match(sent.body.messages[0].content[1].text, /numbered 1 to 3/);
  assert.equal(script.lines.length, 5); assert.equal(script.panelsKey, 'k');
  await assert.rejects(requestPageScript({ key: '', image: 'A', fetchImpl }), error => error.type === 'no_key');
  await assert.rejects(requestPageScript({ key: 'k', image: 'A', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) }) }), error => error.status === 401);
  assert.match(scriptRequestNote({ direction: 'rtl' }), /right to left/);
});

test('with areas outside the panels in between, numbered lines still find their panel', () => {
  const top = { x: 0, y: 0, width: 1, height: .4 }, left = { x: 0, y: .45, width: .5, height: .55 }, right = { x: .5, y: .45, width: .5, height: .55 };
  const script = parseScript(JSON.stringify({ lines: [{ panel: 0, x: .3, y: .1, text: 'Up here.' }, { panel: 1, x: .9, y: .9, text: 'Left one.' }, { panel: 2, x: .7, y: .7, text: 'Right one.' }] }), { panelCount: 2, panelsKey: panelsKeyOf([left, right]) });
  const steps = [top, { ...left }, { ...right }], texts = panel => linesForStep(script, { rects: steps, panel, panelsKey: panelsKeyOf([left, right]), numberedRects: [left, right] }).map(line => line.text);
  assert.deepEqual(texts(0), ['Up here.'], 'a balloon outside every panel is read with the area it sits in');
  assert.deepEqual(texts(1), ['Left one.'], 'the AI said panel 1, even if its spot looked elsewhere');
  assert.deepEqual(texts(2), ['Right one.']);
});

test('the page script also carries the mood, place and sounds for music and effects', async () => {
  const { MOODS, AMBIENCES, SOUNDS, sceneForStep, classifySound } = await import('../src/read-aloud.js');
  const reply = JSON.stringify({ language: 'en-US', mood: 'TENSE', intensity: 2, ambience: 'city', panels: [{ panel: 2, mood: 'action', intensity: 3 }, { panel: 9, mood: 'sad' }, { panel: 1, mood: 'disco' }],
    lines: [{ panel: 1, kind: 'speech', text: 'Quiet.' }, { panel: 2, kind: 'sfx', sound: 'explosion', text: 'KRA-KOOM' }, { panel: 2, kind: 'sfx', text: 'THWIP' }, { panel: 2, kind: 'sfx', sound: 'kazoo', text: 'POW' }] });
  const script = parseScript(reply, { panelCount: 2, panelsKey: 'k' });
  assert.equal(script.mood, 'tense'); assert.equal(script.intensity, 2); assert.equal(script.ambience, 'city');
  assert.deepEqual(script.panels, [{ panel: 2, mood: 'action', intensity: 3, ambience: '' }, { panel: 1, mood: '', intensity: 0, ambience: '' }], 'panels beyond the page are left out; unknown moods are blank');
  assert.deepEqual(script.lines.filter(line => line.kind === 'sfx').map(line => line.sound), ['explosion', 'web', 'punch'], 'the AI sound, or one guessed from the lettering');
  assert.deepEqual(sceneForStep(script, { panelNumber: 1 }), { mood: 'tense', intensity: 2, ambience: 'city' });
  assert.deepEqual(sceneForStep(script, { panelNumber: 2 }), { mood: 'action', intensity: 3, ambience: 'city' });
  // A page read before music existed: a mood is guessed from how people speak.
  assert.equal(sceneForStep({ lines: [{ tone: 'sad' }, { tone: 'sad' }, { tone: 'normal' }] }).mood, 'sad');
  assert.equal(sceneForStep({ lines: [{ tone: 'shout', kind: 'speech' }, { kind: 'sfx', tone: 'normal' }] }).mood, 'action');
  assert.equal(sceneForStep({ lines: [] }).mood, 'calm');
  assert.ok(MOODS.includes('none') && AMBIENCES.includes('none') && SOUNDS.length >= 30);
  for (const [text, sound] of [['KABOOM!', 'explosion'], ['BLAM BLAM', 'gunshot'], ['RATATATAT', 'gunfire'], ['SNIKT', 'slash'], ['WHOOOSH', 'whoosh'], ['KRSSH', 'glass'], ['VROOOM', 'engine'], ['BA-DUMP', 'heartbeat'], ['CLANG', 'metal'], ['SPLASH', 'splash']]) assert.equal(classifySound(text), sound, text);
  assert.match(scriptInstructions(), /mood:.*calm/); assert.match(scriptInstructions(), /sound \(sound effects only\)/);
});

test('sound effects come with the lines of their panel only when asked for', () => {
  const script = parseScript(reply, { panelCount: 3, panelsKey: panelsKeyOf(panels) });
  const texts = sounds => linesForStep(script, { rects: panels, panel: 1, panelsKey: panelsKeyOf(panels), sounds }).map(line => line.text);
  assert.deepEqual(texts(false), ['O trem atrasou.']);
  assert.deepEqual(texts(true), ['BOOM', 'O trem atrasou.'], 'in reading order');
});

test('scene descriptions are kept only when asked for, always told by the narrator', () => {
  const answer = JSON.stringify({ language: 'en-US', lines: [
    { panel: 1, x: .5, y: .2, kind: 'scene', speaker: 'Ana', voice: 'woman', tone: 'shout', text: 'Ana runs  down a rainy street, looking back.' },
    { panel: 1, x: .6, y: .2, kind: 'speech', speaker: 'Ana', voice: 'woman', tone: 'scared', text: 'Someone is following me!' },
    { panel: 2, x: .3, y: .7, kind: 'scene', text: 'x'.repeat(500) },
  ] });
  const plain = parseScript(answer, { panelCount: 3 });
  assert.deepEqual(plain.lines.map(line => line.kind), ['speech'], 'not asked for: left out');
  assert.equal('described' in plain, false);
  const described = parseScript(answer, { panelCount: 3, describe: true });
  assert.equal(described.described, true);
  assert.deepEqual(described.lines.map(line => line.kind), ['scene', 'speech', 'scene']);
  assert.deepEqual({ ...described.lines[0] }, { panel: 1, x: .5, y: .2, kind: 'scene', tone: 'normal', voice: 'narrator', speaker: 'narrator', text: 'Ana runs down a rainy street, looking back.' });
  assert.equal(described.lines[2].text.length, 300, 'kept short');
  assert.deepEqual(utteranceSettings(described.lines[0]), utteranceSettings({ kind: 'caption', voice: 'narrator' }), 'said like a caption');
});

test('descriptions are asked for only when wanted; otherwise the request is exactly as before', () => {
  const plain = scriptInstructions(), described = scriptInstructions({ describe: true });
  assert.equal(scriptInstructions({ describe: false }), plain);
  assert.ok(!/kind "scene"|Audio description/.test(plain), 'nothing about descriptions when not wanted');
  assert.ok(/kind "scene"/.test(described) && /at most 20 words/.test(described) && /language of the lettering/.test(described) && /centre of that panel/.test(described));
  assert.ok(described.startsWith(plain.split('\n')[0]));
});

test('a description opens its panel, and comes only when asked for', () => {
  const script = { panelsKey: panelsKeyOf(panels), lines: [
    { panel: 1, x: .5, y: .2, kind: 'speech', text: 'First words.' },
    { panel: 1, x: .5, y: .22, kind: 'scene', text: 'A street at night.' },
    { panel: 0, x: null, y: null, kind: 'scene', text: 'Rui waits on a platform.' },
    { panel: 2, x: .25, y: .7, kind: 'speech', text: 'The train is late.' },
    { panel: 3, x: .75, y: .75, kind: 'scene', text: 'An empty bench.' },
  ] };
  const step = (panel, scenes) => linesForStep(script, { rects: panels, panel, panelsKey: panelsKeyOf(panels), scenes }).map(line => line.text);
  assert.deepEqual(step(0, false), ['First words.']);
  assert.deepEqual(step(0, true), ['A street at night.', 'First words.'], 'the description comes first');
  assert.deepEqual(step(1, true), ['Rui waits on a platform.', 'The train is late.'], 'one with no place opens the panel after it');
  assert.deepEqual(step(2, true), ['An empty bench.'], 'a panel without text gets its description');
  assert.deepEqual(step(2, false), []);
  assert.deepEqual(linesForStep(script, { scenes: true }).map(line => line.text), script.lines.map(line => line.text), 'the whole page keeps the AI order');
  assert.deepEqual(linesForStep(script, {}).map(line => line.kind), ['speech', 'speech']);
});

test('the request asks for descriptions only when told to', async () => {
  const bodies = [];
  const fetchImpl = async (url, options) => { bodies.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ content: [{ type: 'text', text: JSON.stringify({ language: 'en', lines: [{ panel: 0, x: .5, y: .5, kind: 'scene', text: 'A quiet room.' }] }) }] }) }; };
  const plain = await requestPageScript({ key: 'k', image: 'AAAA', fetchImpl });
  const described = await requestPageScript({ key: 'k', image: 'AAAA', describe: true, fetchImpl });
  assert.equal(bodies[0].system, scriptInstructions()); assert.equal(bodies[1].system, scriptInstructions({ describe: true }));
  assert.deepEqual(plain.lines, []); assert.equal(described.described, true); assert.equal(described.lines[0].text, 'A quiet room.');
});

test('the AI is told who was met before, so names and voices stay the same page after page', async () => {
  const plain = scriptRequestNote({ panelCount: 2 });
  assert.equal(scriptRequestNote({ panelCount: 2, characters: [] }), plain, 'nobody met yet: as before');
  const note = scriptRequestNote({ panelCount: 2, characters: [{ name: 'Peter Parker', voice: 'man' }, { name: 'Mary (Jane);', voice: 'woman' }, { name: ' ', voice: 'man' }, { name: 'Unit 7', voice: 'dragon' }] });
  assert.ok(note.startsWith(plain));
  assert.ok(note.includes('Characters met on the pages before (name and voice): Peter Parker (man); Mary Jane (woman); Unit 7 (man).'), note);
  assert.ok(/use exactly that name; keep their voice unless this page clearly shows it is wrong/.test(note));
  const many = scriptRequestNote({ characters: Array.from({ length: 50 }, (_, i) => ({ name: `Person ${i}`, voice: 'woman' })) });
  assert.equal((many.match(/\(woman\)/g) || []).length, 30, 'at most 30');
  let sent = '';
  await requestPageScript({ key: 'k', image: 'AAAA', characters: [{ name: 'Gwen', voice: 'woman' }], fetchImpl: async (url, options) => { sent = JSON.parse(options.body).messages[0].content[1].text; return { ok: true, json: async () => ({ content: [{ type: 'text', text: '{"lines":[]}' }] }) }; } });
  assert.ok(sent.includes('Gwen (woman)'));
});

test('the AI is asked to follow balloon tails and keep one name per person', () => {
  const rules = scriptInstructions();
  assert.ok(/follow its tail/.test(rules) && /check the tail of every balloon/.test(rules));
  assert.ok(/one name per person on every page, also when they appear in costume/.test(rules));
  assert.ok(/keeps the same voice on every page/.test(rules));
});

test('the translator: a page read with translations keeps them line by line, for its language only', () => {
  const answer = JSON.stringify({ language: 'en-US', lines: [
    { panel: 0, x: .2, y: .1, kind: 'speech', speaker: 'Al', voice: 'man', text: 'Hi  there!', translation: ' Olá! ' },
    { panel: 0, x: .5, y: .5, kind: 'sfx', text: 'Boom', translation: 'Bum' },
    { panel: 0, x: .8, y: .9, kind: 'caption', text: 'Later.' },
  ] });
  assert.deepEqual(parseScript(answer, { translate: 'pt-BR' }).translations, { 'pt-BR': ['Olá!', '', ''] });
  assert.equal('translations' in parseScript(answer), false, 'not asked: nothing kept');
  assert.equal('translations' in parseScript(answer, { translate: 'xx' }), false);
  assert.equal(scriptInstructions({ translate: '' }), scriptInstructions(), 'without the translator the request is as before');
  const spanish = scriptInstructions({ translate: 'es' }), portuguese = scriptInstructions({ translate: 'pt-BR' });
  assert.ok(/translation \(balloons and captions only\): the whole line in Spanish, faithful to what it says \(nothing left out, shortened or summarised\)/.test(spanish));
  assert.ok(/names their editions in Brazilian Portuguese use \(for example Iron Man is Homem de Ferro/.test(portuguese), 'the names Brazilian readers know');
  assert.ok(!/Homem de Ferro/.test(spanish));
});

test('the translator: only the words of a page already read are sent, and come back in order', async () => {
  let sent;
  const fetchImpl = async (url, options) => { sent = JSON.parse(options.body); return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'Here: {"translations":["Oi!","Mais tarde."]}' }] }) }; };
  const lines = [{ kind: 'speech', speaker: 'Al', text: 'Hi!' }, { kind: 'sfx', text: 'Boom' }, { kind: 'scene', text: 'A street.' }, { kind: 'caption', speaker: 'narrator', text: 'Later.' }];
  assert.deepEqual(await requestTranslations({ key: 'k', lines, language: 'pt-BR', fetchImpl }), ['Oi!', '', '', 'Mais tarde.']);
  assert.ok(/into Brazilian Portuguese/.test(sent.system));
  assert.deepEqual(JSON.parse(sent.messages[0].content), [{ speaker: 'Al', text: 'Hi!' }, { speaker: 'narrator', text: 'Later.' }], 'no picture, no sound effects');
  await assert.rejects(requestTranslations({ key: '', lines }), error => error.type === 'no_key');
  await assert.rejects(requestTranslations({ key: 'k', lines, fetchImpl: async () => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: 'Sorry.' }] }) }) }), error => error.type === 'empty_answer');
  assert.deepEqual(await requestTranslations({ key: 'k', lines: [{ kind: 'sfx', text: 'Boom' }], fetchImpl: () => { throw new Error('not asked'); } }), [''], 'nothing to translate: nothing asked');
});

test('the translator finds the balloon held down, or none when the finger is far from any', () => {
  const script = { lines: [{ kind: 'speech', x: .2, y: .1, text: 'A' }, { kind: 'sfx', x: .5, y: .5, text: 'Boom' }, { kind: 'thought', x: .7, y: .8, text: 'B' }, { kind: 'speech', x: null, y: null, text: 'C' }] };
  assert.equal(balloonAt(script, .25, .12).line.text, 'A');
  assert.equal(balloonAt(script, .68, .75).index, 2);
  assert.equal(balloonAt(script, .5, .5)?.line.text === 'Boom', false, 'sound effects are not balloons');
  assert.equal(balloonAt(script, .95, .02, { aspect: 1.5 }), null);
  assert.equal(balloonAt({}, .5, .5), null);
});

test('the translator matches lines to balloons all at once: the cheapest match overall', () => {
  // Two rows want column 0; the cheapest overall gives row 1 column 0 and row 0 column 1.
  assert.deepEqual(cheapestMatch([[1, 2], [1, 9]], 50), [1, 0]);
  assert.deepEqual(cheapestMatch([[1, Infinity], [Infinity, Infinity]], 50), [0, -1], 'never where it may not go');
  assert.deepEqual(cheapestMatch([[30, 40]], 10), [-1], 'alone is cheaper than a far match');
  assert.deepEqual(cheapestMatch([[1], [2], [3]], 5), [0, -1, -1], 'more rows than columns');
  assert.deepEqual(cheapestMatch([[5, 1, 3]], 50), [1], 'more columns than rows');
  assert.deepEqual(cheapestMatch([], 1), []);
  // A bigger table: the same as trying every order.
  const table = [[4, 1, 3, 9], [2, 0, 5, 8], [3, 2, 2, 7], [6, 4, 1, 3]];
  const best = cheapestMatch(table, 100).reduce((sum, column, row) => sum + table[row][column], 0);
  const permutations = list => list.length <= 1 ? [list] : list.flatMap((item, at) => permutations([...list.slice(0, at), ...list.slice(at + 1)]).map(rest => [item, ...rest]));
  assert.equal(best, Math.min(...permutations([0, 1, 2, 3]).map(order => order.reduce((sum, column, row) => sum + table[row][column], 0))));
});

// A page 1000 x 1500 (aspect 1.5): balloons in fractions of it, letters 2% of the page tall.
const balloon = (x, y, width, height) => ({ x, y, width, height, letter: .02, text: { x: x + width * .15, y: y + height * .2, width: width * .7, height: height * .6 } });
test('the translator: the finger on a balloon gives that balloon, even where the AI placed lines a little off', () => {
  // Two balloons one above the other (as in a narrow panel), and one more lower down.
  const found = [balloon(.6, .10, .3, .08), balloon(.6, .21, .3, .08), balloon(.1, .5, .3, .1)];
  // The AI put the upper balloon's line too low: right at the top of the lower balloon.
  const script = { lines: [
    { kind: 'speech', x: .75, y: .205, text: 'Replaced by Doombots?' },
    { kind: 'speech', x: .76, y: .27, text: 'Some secret third option?' },
    { kind: 'speech', x: .26, y: .53, text: 'It must be magic.' },
    { kind: 'sfx', x: .5, y: .8, text: 'Boom' },
  ] };
  assert.deepEqual(linesToBalloons(script.lines, found), [0, 1, 2, -1], 'each line to its own balloon, all at once');
  const under = (x, y) => linesAtPoint(script, found, x, y).map(hit => hit.line.text);
  // The finger on the top of the lower balloon: by the nearest line alone (as before), the balloon above.
  assert.equal(balloonAt(script, .75, .225).line.text, 'Replaced by Doombots?', 'before: the one above');
  assert.deepEqual(under(.75, .225), ['Some secret third option?'], 'now: the balloon under the finger');
  assert.deepEqual(under(.75, .12), ['Replaced by Doombots?']);
  assert.deepEqual(under(.2, .55), ['It must be magic.']);
  assert.deepEqual(under(.5, .95), [], 'far from everything');
  assert.equal(balloonUnder(found, .75, .225), 1); assert.equal(balloonUnder(found, .5, .95), -1);
  // No balloons found on the page (yet): as before.
  assert.deepEqual(linesAtPoint(script, [], .75, .225).map(hit => hit.line.text), ['Replaced by Doombots?']);
});

test('the translator: two balloons found as one give both lines; a balloon not found still gets its line', () => {
  const found = [balloon(.1, .1, .4, .2), balloon(.6, .6, .3, .1)];
  const script = { lines: [
    { kind: 'speech', x: .25, y: .14, text: 'There must be a reason.' },
    { kind: 'speech', x: .35, y: .25, text: 'It must be magic.' },
    { kind: 'speech', x: .75, y: .65, text: 'Terrific!' },
    { kind: 'caption', x: .2, y: .9, text: 'In Blood Hunt #5.' }, // a coloured box the page's look did not find
    { kind: 'speech', x: .9, y: .3, text: 'Then why not affect us too?' },
  ] };
  assert.deepEqual(linesAtPoint(script, found, .3, .2).map(hit => hit.line.text), ['There must be a reason.', 'It must be magic.'], 'in reading order');
  assert.deepEqual(linesAtPoint(script, found, .22, .88).map(hit => hit.line.text), ['In Blood Hunt #5.'], 'not on a found balloon: the nearest line given to none');
  assert.deepEqual(linesAtPoint(script, found, .88, .32).map(hit => hit.line.text), ['Then why not affect us too?']);
  // A found balloon with no line (not lettering after all): nothing, unless a line given to none is right there.
  const extra = [...found, balloon(.1, .7, .2, .08)];
  assert.deepEqual(linesAtPoint(script, extra, .2, .74).map(hit => hit.line.text), []);
  assert.deepEqual(linesAtPoint({ lines: [] }, found, .3, .2), []);
  assert.deepEqual(linesAtPoint(null, found, .3, .2), []);
});

test('the translator tries once more only when it is worth it', () => {
  for (const status of [429, 500, 503, 529]) assert.equal(worthRetrying({ status }), true, String(status));
  assert.equal(worthRetrying({ type: 'empty_answer' }), true, 'an answer it did not finish');
  assert.equal(worthRetrying(Object.assign(new TypeError('Load failed'))), true, 'the connection failed');
  for (const error of [{ status: 401 }, { status: 400 }, { type: 'no_key' }, { name: 'AbortError' }, null]) assert.equal(worthRetrying(error), false, JSON.stringify(error));
});

test('the page request: room for a dense page, the wait the AI asks for, an answer cut short', async () => {
  let sent;
  const busy = async (url, options) => { sent = JSON.parse(options.body); return { ok: false, status: 429, headers: { get: name => name === 'retry-after' ? '7' : null }, json: async () => ({ error: { type: 'rate_limit_error', message: 'Slow down' } }) }; };
  await assert.rejects(requestPageScript({ key: 'k', image: 'A', fetchImpl: busy }), error => error.status === 429 && error.type === 'rate_limit_error' && error.retryAfter === 7);
  assert.equal(sent.max_tokens, 8192);
  const cut = async () => ({ ok: true, json: async () => ({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"language":"en","lines":[{"panel":1,"x":0.1' }] }) });
  await assert.rejects(requestPageScript({ key: 'k', image: 'A', fetchImpl: cut }), error => error.type === 'empty_answer' && error.cut === true);
});
