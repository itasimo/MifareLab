import { CARDS } from '@mifarelab/core/cards';
import guideDe from '../guide/de.json';
import guideEn from '../guide/en.json';
import guideIt from '../guide/it.json';
import tourDe from '../tour/de.json';
import tourEn from '../tour/en.json';
import tourIt from '../tour/it.json';
import lessonDe from '../tutorial/de.json';
import lessonEn from '../tutorial/en.json';
import lessonIt from '../tutorial/it.json';
import de from './de.json';
import en from './en.json';
import it from './it.json';
import touch from './touch.json';

/** To add a language, add its four JSON files here: for the interface, the guide, the lessons and the tour. */
export const LANGUAGES = {
    it: { name: 'Italiano', strings: { ...it, ...lessonIt, ...tourIt, topic: guideIt } },
    en: { name: 'English', strings: { ...en, ...lessonEn, ...tourEn, topic: guideEn } },
    de: { name: 'Deutsch', strings: { ...de, ...lessonDe, ...tourDe, topic: guideDe } },
};

/** Whether the main way to point is a finger: texts must not talk about a mouse or keys. The command line has no window. */
const isTouch = () => globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches === true;

const find = (strings, key) => key.split('.').reduce((node, part) => node?.[part], strings);
/** Texts that a card file brings for what only it has; English stands in for a language it lacks. */
const findInCards = (lang, key) => CARDS.filter(({ texts }) => texts).map(({ texts }) => find(texts[lang], key) ?? find(texts.en, key)).find((text) => typeof text === 'string');

/**
 * @param {string} lang Language code
 * @param {boolean} [byTouch] Prefer the texts in touch.json, for who has no mouse and keyboard
 * @returns {(key: string, vars?: Object) => string} Looks up "a.b" and fills in {placeholders}
 */
export function createTranslator(lang, byTouch = isTouch()) {
    const { strings } = LANGUAGES[lang];
    return (key, vars = {}) => {
        const own = (byTouch && touch[lang][key]) || find(strings, key);
        const text = typeof own === 'string' ? own : findInCards(lang, key);
        return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, name) => vars[name]) : key;
    };
}
