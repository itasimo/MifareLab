import { toHex } from '@mifarelab/core/bytes';
import { encodeAccess, encodeValue } from '@mifarelab/core/classic';
import { getCardKey } from '@mifarelab/core/dump';
import { setBytes } from '@mifarelab/core/edit';
import { parseDump } from '@mifarelab/core/formats';
import { madCrc } from '@mifarelab/core/mad';
import { MARKER_COLORS } from '@mifarelab/core/markers';
import { commit } from '@mifarelab/core/versions';
import { DEMOS, demoFiles } from '../demo';

/**
 * Guided tour of the whole app, shown at the first start and again from the settings. It runs on example files and
 * never touches the files, markers or project of the user. Texts are under `tour` in the JSON files next to this one.
 *
 * A step has an `id` and optionally:
 * - `page`: page to show, otherwise that of its chapter
 * - `demo`: example to use, otherwise 'transit'
 * - `target`: selectors of what to light up, all together. Without it the dialog is in the center
 * - `reveal`: selectors of what to scroll into view as well
 * - `hover`: byte to point at, to open its popup
 * - `stage`: state of the page, see useStage. A step describes all of it, so it looks the same from both directions
 */

const byte = (index) => `main [data-byte="${index}"]`;
const line = (id) => `.code [data-fields~="${id}"]`;
/** The line with the rules, right above the one of a field. */
const rules = (id) => `.code div:has(+ [data-fields~="${id}"])`;
const part = (name) => `[data-tour="${name}"]`;

const PURSE = ['100', '110', '110', '011'];
const purse = { sector: 1, groups: PURSE, text: encodeAccess(PURSE).map(toHex).join(' ') };
const markers = [
    { id: 'purse', start: 80, end: 112, label: 'tour.sample.purse', color: MARKER_COLORS[3] },
    { id: 'credit', start: 80, end: 96, label: 'tour.sample.credit', color: MARKER_COLORS[1] },
    { id: 'amount', start: 80, end: 84, label: 'tour.sample.amount', color: MARKER_COLORS[2] },
];

const KEYA = [0xde, 0xc0, 0xde, 0x00, 0x00, 0xa1];
const records = [{ id: -1, kind: 'link', url: 'https://example.com' }, { id: -2, kind: 'wifi', ssid: 'Demo', security: 'wpa2', password: 'demo-1234' }];
/** A payment: refused without a login, then done as a reader does it. */
const commands = [
    { op: 'decrement', unit: 5, amount: 150 },
    { op: 'auth', unit: 5, key: 'A', secret: KEYA },
    { op: 'decrement', unit: 5, amount: 150 },
    { op: 'transfer', unit: 5 },
];

export const TOUR = [
    { id: 'start', page: 'view', steps: [
        { id: 'welcome' },
        { id: 'nav', target: ['nav'] },
        { id: 'titlebar', target: [part('file-actions')] },
        { id: 'summary', target: [part('summary')] },
    ] },
    { id: 'view', page: 'view', steps: [
        { id: 'grid', target: [part('hex')] },
        { id: 'hex', target: [part('row-4')], reveal: [byte(64)], stage: { cursor: 64 } },
        { id: 'edit', target: [byte(80)], stage: { cursor: 80 } },
        { id: 'fix', target: [part('edit-bar')], stage: { cursor: 80 } },
        { id: 'history', demo: 'edited', target: [part('history')], stage: { cursor: 80, history: true } },
        { id: 'help', target: ['aside', part('help')], reveal: [byte(112)], stage: { guide: [{ unit: 7 }] } },
        { id: 'export', target: [part('export')], stage: { exporting: true } },
    ] },
    { id: 'analyze', page: 'analyze', steps: [
        { id: 'colors', target: [part('fields')] },
        { id: 'popup', target: [byte(80), byte(95), '[role=tooltip]'], reveal: [byte(80)], hover: 80 },
        { id: 'rights', target: [byte(112), byte(127), '[role=tooltip]'], reveal: [byte(112)], hover: 118 },
        { id: 'mark', target: ['aside', byte(64), byte(79)], reveal: [byte(64)], stage: { marking: { anchor: 64, head: 75 } } },
        { id: 'nested', target: ['aside'], reveal: [byte(80)], stage: { markers } },
    ] },
    { id: 'structure', page: 'structure', steps: [
        { id: 'idea' },
        { id: 'kinds', target: [part('kinds')] },
        { id: 'listing', target: [part('listing')] },
        { id: 'strip', target: [part('strip')] },
        { id: 'code', target: [part('code')], reveal: [line(64)], stage: { side: 'code' } },
        { id: 'value', target: [line(80)], reveal: [byte(80)], stage: { side: 'code', byte: 80 } },
        { id: 'links', target: [line(143)], reveal: [byte(143)], stage: { side: 'code', byte: 143 } },
        { id: 'rules', target: [rules(80), line(80)], stage: { side: 'code', byte: 80 } },
        { id: 'trailer', target: [rules(112), line(112)], reveal: [byte(112)], stage: { side: 'code', byte: 112 } },
        { id: 'actor', target: [part('actor'), part('code')], reveal: [line(80), byte(80)], stage: { side: 'code', actor: 'A' } },
        { id: 'trust', target: [line(134)], reveal: [byte(134)], stage: { side: 'code', byte: 134 } },
        { id: 'siblings', target: [part('siblings')] },
        { id: 'select', target: [part('listing')], reveal: [byte(130), line(130)], stage: { byte: 130 } },
        { id: 'field', target: [part('tools')], reveal: [byte(80), line(80)], stage: { byte: 80 } },
        { id: 'write', target: [part('tools')], reveal: [byte(80), line(80)], stage: { byte: 80 } },
        { id: 'readings', target: [part('readings')], reveal: [byte(130), line(130)], stage: { byte: 130 } },
        { id: 'search', target: [part('tools')], stage: { tab: 'search', searchKind: 'number', query: '1250', everywhere: true } },
        { id: 'hypothesis', demo: 'after', target: [part('tools')], stage: { tab: 'hypothesis', sentence: '1,50 € 3/12/2026 17:42' } },
        { id: 'checksum', target: [part('tools')], reveal: [byte(143), line(143)], stage: { byte: 143, tab: 'checksum', solving: true } },
        { id: 'map', target: [part('tools')], stage: { tab: 'map' } },
        { id: 'template', target: [part('template')], stage: { templating: true } },
        { id: 'copy', target: [part('copy')] },
    ] },
    { id: 'content', page: 'content', steps: [
        { id: 'card', demo: 'link', target: [part('content-card')] },
        { id: 'ndef', demo: 'link', target: [part('content-ndef')] },
        { id: 'mad', demo: 'link', target: [part('content-mad')] },
        { id: 'keys', demo: 'link', target: [part('content-keys')] },
    ] },
    { id: 'create', page: 'create', steps: [
        { id: 'forms', target: [part('record-link')], stage: { records } },
        { id: 'room', target: [part('create-bar'), part('create-room')], stage: { records } },
    ] },
    { id: 'diff', page: 'diff', steps: [
        { id: 'compare', target: ['main table'], reveal: [byte(80)] },
        { id: 'only', target: [part('only'), 'main table'], stage: { onlyDifferences: true } },
        { id: 'finder', target: ['main aside'], stage: { onlyDifferences: true, finding: true, numbers: ['12,50', '11,00'] } },
    ] },
    { id: 'project', page: 'project', steps: [
        { id: 'collect', target: [part('project-bar')] },
        { id: 'dumps', target: [part('entries')] },
        { id: 'timeline', target: ['table.timeline'] },
        { id: 'cards', target: [part('cards')] },
        { id: 'group', target: [part('group-odd')], stage: { studied: true } },
        { id: 'watch', target: [part('watch')] },
    ] },
    { id: 'audit', page: 'audit', steps: [
        { id: 'purpose', demo: 'city' },
        { id: 'severity', demo: 'city', target: [part('severities')] },
        { id: 'finding', demo: 'city', target: [part('finding-publicKey')] },
        { id: 'keyB', demo: 'city', target: [part('finding-keyBReadable')] },
        { id: 'report', demo: 'city', target: [part('exports')] },
        { id: 'limits', demo: 'city', target: [part('audit-note')] },
    ] },
    { id: 'access', page: 'access', steps: [
        { id: 'who', target: [part('access-table')], stage: purse },
        { id: 'bytes', target: [part('access-bar')], stage: purse },
        { id: 'conditions', target: [part('access-data')], stage: purse },
        { id: 'keys3', target: [part('access-trailer')], stage: purse },
        { id: 'apply', target: [part('access-load')], stage: purse },
    ] },
    { id: 'simulate', page: 'simulate', steps: [
        { id: 'try', target: [part('sim-form')], stage: { commands: commands.slice(0, 1) } },
        { id: 'why', target: [part('sim-log')], stage: { commands } },
    ] },
    { id: 'scripts', page: 'scripts', steps: [
        { id: 'plugins', target: [part('scripts'), part('script-code')] },
    ] },
    { id: 'more', page: 'demos', steps: [
        { id: 'demos' },
        { id: 'lessons', page: 'tutorial' },
        { id: 'guide', page: 'guide' },
        { id: 'options', page: 'settings', target: [part('sections'), part('settings-list')] },
        { id: 'settings', page: 'settings', target: [part('replay')] },
        { id: 'end', page: 'settings' },
    ] },
];

/** All the steps in order, each with its chapter, page and example. */
export const TOUR_STEPS = TOUR.flatMap(({ id: chapter, page, steps }) => steps.map((step) => ({ demo: 'transit', page, target: [], reveal: [], stage: {}, ...step, chapter })));

const read = (name, bytes) => ({ ...parseDump(name, bytes), file: bytes, key: crypto.randomUUID() });

/** Reads the examples of the tour, and makes up the project: the transport card twice, and a second card. */
export function createSamples() {
    const examples = Object.fromEntries([...new Set(TOUR_STEPS.map(({ demo }) => demo))].filter((id) => !['edited', 'after'].includes(id)).map((id) => [id, demoFiles(DEMOS.find((demo) => demo.id === id)).map(({ name, bytes }) => read(name, bytes))]));
    const [before, after] = examples.transit;
    const makeCard = (number, uid, credit, rides, tamper = 0) => {
        const time = Date.parse(`2026-11-${10 + number}T0${number}:2${number}:00Z`) / 1000; // Each card has its own last ride
        const trip = [rides, 0, ...[0, 8, 16, 24].map((shift) => (time >>> shift) & 0xff), ...before.bytes.subarray(134, 143)];
        const changes = [[0, [0xde, 0xc0, 0xde, uid]], [80, encodeValue(credit, 5)], [96, encodeValue(credit, 6)], [128, [...trip, madCrc(trip) ^ tamper]]];
        return { ...changes.reduce((dump, [at, bytes]) => setBytes(dump, at, bytes, true), before), name: `transit-card-${number}.mfd`, key: crypto.randomUUID(), previous: undefined };
    };
    const other = makeCard(2, 0x0a, 300, 42);
    // The group study finds this one: somebody changed the trip without its checksum.
    const group = [makeCard(3, 0x0b, 2150, 7), makeCard(4, 0x0c, 875, 19), makeCard(5, 0x0d, 640, 3, 0xff)];
    const edited = [['bytes', {}, 1251], ['value', { name: 'credit', value: '2000' }, 2000]].reduce((dump, [kind, vars, value]) => commit(setBytes(dump, 80, encodeValue(value, 5), true), { kind, vars }), before);
    // Not read from a file: a dump with some edits, and the same card seen from after the ride.
    Object.assign(examples, { edited: [edited], after: [after, before] });
    const entry = (dump, time, note) => ({ id: dump.key, dump, card: getCardKey(dump), time: Date.parse(time), note });
    return { examples, entries: [entry(before, '2026-12-01T08:20:00Z', 'tour.sample.before'), entry(other, '2026-12-02T09:00:00Z', 'tour.sample.other'), entry(after, '2026-12-03T17:45:00Z', 'tour.sample.after'), ...group.map((dump, i) => entry(dump, `2026-12-04T1${i}:00:00Z`, 'tour.sample.other'))] };
}
