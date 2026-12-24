import guideDe from '../guide/de.json';
import guideEn from '../guide/en.json';
import guideIt from '../guide/it.json';
import lessonDe from '../tutorial/de.json';
import lessonEn from '../tutorial/en.json';
import lessonIt from '../tutorial/it.json';
import de from './de.json';
import en from './en.json';
import it from './it.json';

/** To add a language, add its three JSON files here: for the interface, the guide and the tutorial. */
export const LANGUAGES = {
    it: { name: 'Italiano', strings: { ...it, ...lessonIt, topic: guideIt } },
    en: { name: 'English', strings: { ...en, ...lessonEn, topic: guideEn } },
    de: { name: 'Deutsch', strings: { ...de, ...lessonDe, topic: guideDe } },
};

/**
 * @param {string} lang Language code
 * @returns {(key: string, vars?: Object) => string} Looks up "a.b" and fills in {placeholders}
 */
export function createTranslator(lang) {
    const { strings } = LANGUAGES[lang];
    return (key, vars = {}) => {
        const text = key.split('.').reduce((node, part) => node?.[part], strings);
        return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, name) => vars[name]) : key;
    };
}
