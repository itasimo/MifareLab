/**
 * The cards the program knows. Each one is a file in `packages/core/cards`, found by itself: there is no list to update.
 * What several cards have in common is in their family, a folder in `packages/core/cards/families`; what a family does not
 * say comes from the `memory` family. The properties of a card are described in `packages/core/cards/README.md`.
 */

const LAST = 1000;
const byOrder = ([nameA, a], [nameB, b]) => (a.order ?? LAST) - (b.order ?? LAST) || nameA.localeCompare(nameB);
const load = (files) => Object.entries(files).map(([path, { default: module }]) => [path, module ?? {}]).sort(byOrder);

const FAMILY_FILES = load(import.meta.glob('../cards/families/*/index.js', { eager: true }));
const BASE = FAMILY_FILES.find(([, { id }]) => id === 'memory')[1];

/** Families by id, in the order in which they are asked to recognize a file. */
export const FAMILIES = new Map(FAMILY_FILES.map(([, family]) => [family.id, { ...BASE, base: BASE, ...family }]));

/** A card with everything its family adds to it. */
export const buildCard = (module) => ({ userEnd: module.units - 1, ...FAMILIES.get(module.family), ...module });

const isCount = (value) => Number.isInteger(value) && value > 0;

/** @returns {string|null} What is wrong with a card file, to tell whoever is writing it */
export function findCardProblem(module, others = []) {
    if (!module || typeof module !== 'object' || !module.id) return 'it needs an `id` and must be the default export';
    if (others.some(({ id }) => id === module.id)) return `another card already has the id "${module.id}"`;
    if (!module.name) return 'it needs a `name`';
    if (!FAMILIES.has(module.family)) return `"${module.family}" is not a family: use ${[...FAMILIES.keys()].join(', ')}`;
    if (!isCount(module.units)) return '`units` must be the number of blocks or pages';
    const card = buildCard(module);
    if (card.keyed && !isCount(card.sectors)) return '`sectors` must be the number of sectors';
    if (card.userEnd >= card.units || card.userStart > card.userEnd) return '`userStart` and `userEnd` must be inside the memory';
    const wrong = card.areas.find(([first, last, kind]) => !(first <= last && last < card.units) || typeof kind !== 'string');
    if (wrong) return `the area ${JSON.stringify(wrong)} must be [first, last, kind], inside the memory`;
    for (const [unit, parts] of Object.entries(card.layout)) {
        if (parts.reduce((sum, [, length]) => sum + length, 0) !== card.unitSize) return `the parts of \`layout\` ${unit} must add up to ${card.unitSize} bytes`;
    }
    if (card.recognize && typeof card.recognize !== 'function') return '`recognize` must be a function';
    return null;
}

/** Every card, by family and then by `order`. When several fit a file, the first one wins. */
export const CARDS = [];

/** Adds a card to those the program knows, after checking its file. */
export function registerCard(module, path = module?.id) {
    const problem = findCardProblem(module, CARDS);
    if (problem) throw new Error(`Card ${path}: ${problem}`);
    const place = ({ family }) => [...FAMILIES.keys()].indexOf(family);
    CARDS.push(buildCard(module));
    CARDS.sort((a, b) => place(a) - place(b) || (a.order ?? LAST) - (b.order ?? LAST));
    return cardById(module.id);
}

for (const [path, module] of load(import.meta.glob('../cards/*.js', { eager: true }))) registerCard(module, path.replace('..', 'packages/core'));

export function cardById(id) {
    return CARDS.find((card) => card.id === id);
}
export function cardsOf(family) {
    return CARDS.filter((card) => card.family === family);
}

/** Cards that leave it to their family. One with `recognize` has the last word on what is its own. */
const plainCards = (family) => cardsOf(family).filter(({ recognize }) => !recognize);

/**
 * Finds the card a memory comes from: first the cards that check it themselves with `recognize`, then what the
 * family can tell from the size and the version.
 * @param {{bytes: Uint8Array, known: Uint8Array, meta: Object}} memory
 */
export function findCard(family, memory) {
    return cardsOf(family).find((card) => card.recognize?.(memory)) ?? FAMILIES.get(family).findCard(plainCards(family), memory) ?? null;
}

/**
 * Recognizes a file that is nothing but memory. Some programs put the UID in the name of the file.
 * @returns {{family: string, bytes: Uint8Array, known: Uint8Array, meta: Object, card?: Object}|null}
 */
export function recognizeMemory(bytes, known, name) {
    const card = CARDS.find((candidate) => candidate.recognize?.({ bytes, known, meta: {} }));
    if (card) return { family: card.family, bytes, known, meta: {}, card };
    for (const [id, family] of FAMILIES) {
        const found = family.open(bytes, known, plainCards(id), name);
        if (found) return { family: id, ...found };
    }
    return null;
}
