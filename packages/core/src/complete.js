import { CARDS, FAMILIES } from './cards';
import { TYPES } from './decoders';

/**
 * Colors and suggestions for the scripts of `plugins.js`. It reads the text without running it, so it works on code
 * that is not finished yet.
 */

const KEYWORDS = ['const', 'let', 'return', 'if', 'else', 'for', 'while', 'of', 'in', 'new', 'null', 'true', 'false', 'undefined', 'typeof', 'break', 'continue', 'function', 'switch', 'case', 'default', 'try', 'catch', 'throw'];
const isKeyword = new Set(KEYWORDS);

/** After these a slash starts a regular expression; after a name or a number it divides. */
const BEFORE_REGEX = /(?:^|[([{=,:;!&|?+\-*%<>~^\n]|\breturn|=>)\s*$/;
const TOKENS = /(\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\[^]|[^`\\])*`?)|(0x[\da-f]*|\d[\d.]*)|([A-Za-z_$][\w$]*)|(\s+)|([^])/gi;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/y;

/** Splits a script into parts. @returns {{text: string, start: number, kind?: string}[]} Every character is in one part */
export function tokenize(source) {
    const tokens = [];
    TOKENS.lastIndex = 0;
    for (let match; TOKENS.lastIndex < source.length && (match = TOKENS.exec(source));) {
        const [text, comment, string, number, word] = match;
        const start = match.index;
        if (text === '/' && BEFORE_REGEX.test(source.slice(Math.max(0, start - 40), start))) {
            REGEX.lastIndex = start;
            const regex = REGEX.exec(source);
            if (regex) {
                tokens.push({ text: regex[0], start, kind: 'string' });
                TOKENS.lastIndex = REGEX.lastIndex;
                continue;
            }
        }
        const kind = comment ? 'comment' : string ? 'string' : number ? 'number' : word && isKeyword.has(word) ? 'keyword' : word && source[TOKENS.lastIndex] === '(' ? 'call' : word ? 'word' : undefined;
        tokens.push({ text, start, kind });
    }
    return tokens;
}

const item = (label, detail = '', insert = label) => ({ label, detail, insert });
const reader = (label, detail) => item(label, `(at) → ${detail}`, `${label}(|)`);

/** What `describeForPlugin` and the worker give to a script. */
const CARD = [
    reader('u8', '1 byte'), reader('u16le', '2 bytes'), reader('u16be', '2 bytes'), reader('u24le', '3 bytes'), reader('u24be', '3 bytes'), reader('u32le', '4 bytes'), reader('u32be', '4 bytes'),
    item('text', '(at, length) → string', 'text(|)'), item('hex', '(at, length) → string', 'hex(|)'), item('block', '(index) → bytes', 'block(|)'),
    item('bytes', 'Uint8Array'), item('known', '1 = read'), item('unit', '4 | 16'), item('uid', 'number[]'), item('family', 'string'), item('card', 'string'), item('cardName', 'string'), item('name', 'string'), item('sectors', 'object[]'),
];
const FILE = [item('text', 'string'), item('bytes', 'Uint8Array'), item('name', 'string')];
const COMMON = [
    item('length', 'number'), item('map', '(item) => …', 'map((|) => )'), item('filter', '(item) => …', 'filter((|) => )'), item('find', '(item) => …', 'find((|) => )'), item('some', '(item) => …', 'some((|) => )'), item('every', '(item) => …', 'every((|) => )'), item('reduce', '(a, b) => …', 'reduce((a, b) => |, 0)'),
    ...['push', 'includes', 'indexOf', 'slice', 'subarray', 'join', 'split', 'startsWith', 'endsWith', 'match', 'matchAll', 'replace', 'trim', 'toString', 'padStart', 'toUpperCase'].map((name) => item(name, '()', `${name}(|)`)),
];
const MATH = ['floor', 'round', 'ceil', 'min', 'max', 'abs'].map((name) => item(name, '()', `${name}(|)`));

const KEYS = {
    plugin: [item('name', 'string', "name: '|',"), item('description', 'string', "description: '|',"), item('match', '(card) => boolean', 'match: (card) => |,'), item('fields', '(card) => []', 'fields: (card) => [\n    |\n],'), item('checks', '(card) => []', 'checks: (card) => [\n    |\n],'), item('open', '(file) => {}', 'open: (file) => {\n    |\n    return null;\n},')],
    fields: [item('block', 'number', 'block: |'), item('offset', 'number', 'offset: |'), item('length', 'number', 'length: |'), item('name', 'string', "name: '|'"), item('type', 'string', "type: '|'"), item('start', 'number', 'start: |'), item('end', 'number', 'end: |'), item('text', 'string', 'text: |'), item('unit', 'string', "unit: '|'"), item('scale', 'number', 'scale: |'), item('values', '{ 1: string }', 'values: { | }'), item('comment', 'string', "comment: '|'"), item('bits', '[from, length]', 'bits: [|]'), item('lsb', 'boolean', 'lsb: true|')],
    checks: [item('title', 'string', "title: '|'"), item('text', 'string', "text: '|'"), item('severity', 'string', "severity: '|'"), item('at', 'number', 'at: |')],
    open: [item('family', 'string', "family: '|'"), item('hex', 'string', 'hex: |'), item('bytes', 'number[]', 'bytes: |'), item('uid', 'number[]', 'uid: |'), item('card', 'string', "card: '|'")],
};
const SNIPPETS = [
    item('{ field }', 'fields', "{ block: |, offset: 0, length: 2, name: '', type: 'u16le' },"),
    item('{ check }', 'checks', "{ title: '|', severity: 'low', at: 0 },"),
];

/** Where the cursor is: the string it is in, the brackets around it and the property that holds it. */
function contextAt(source, cursor) {
    const stack = [];
    let section = null;
    let previous = null;
    const tokens = tokenize(source);
    for (const token of tokens) {
        if (token.start >= cursor) break;
        const { text, start, kind } = token;
        const end = start + text.length;
        if (kind === 'comment' && (cursor < end || (cursor === end && text.startsWith('//')))) return { inComment: true };
        if (kind === 'string' && !text.startsWith('/') && (cursor < end || (cursor === end && (text.length === 1 || text.at(-1) !== text[0])))) return { stringAt: start, stack, section, tokens };
        if (end > cursor) break;
        if (/^\s+$/.test(text) || kind === 'comment') continue;
        if (/^[([{]$/.test(text)) {
            // A brace after an arrow or a parenthesis opens code; anywhere else, an object.
            const isCode = text === '{' && (previous?.text === ')' || (previous?.text === '>' && source[previous.start - 1] === '=') || /^(else|try)$/.test(previous?.text));
            stack.push({ text, isCode, isPlugin: text === '{' && stack.length === 1 && /\bplugin\s*\(\s*$/.test(source.slice(0, start)) });
        } else if (/^[)\]}]$/.test(text)) stack.pop();
        else if (stack.at(-1)?.isPlugin && Object.hasOwn({ match: 1, fields: 1, checks: 1, open: 1 }, text) && /^\s*[:(]/.test(source.slice(end))) section = text;
        previous = token;
    }
    return { stack, section, previous, tokens };
}

/** Names given to the card, or the file, in the parameters of each function. */
function parametersOf(source) {
    const names = new Map();
    for (const [, section, name] of source.matchAll(/\b(match|fields|checks|open)\s*(?::\s*(?:function\s*)?)?\(?\s*([A-Za-z_$][\w$]*)\s*(?:\)|=>)/g)) names.set(name, section === 'open' ? FILE : CARD);
    return names;
}

const MAX_ITEMS = 30;

/**
 * Suggests how to go on from the cursor.
 * @param {boolean} [forced] Whether the user asked, so that it answers also before the first letter
 * @returns {{from: number, items: {label: string, detail: string, insert: string}[]}} The chosen `insert` replaces the
 *   text between `from` and the cursor; the cursor goes to its `|`
 */
export function complete(source, cursor, forced = false) {
    const nothing = { from: cursor, items: [] };
    const { inComment, stringAt, stack, section, previous, tokens } = contextAt(source, cursor);
    if (inComment) return nothing;
    const rank = (from, items) => {
        const typed = source.slice(from, cursor).toLowerCase();
        const starts = items.filter(({ label }) => label.toLowerCase().startsWith(typed));
        const contains = typed.length > 1 ? items.filter((entry) => !starts.includes(entry) && entry.label.toLowerCase().includes(typed)) : [];
        const list = [...starts, ...contains];
        // Nothing to add when the only suggestion is what is already there.
        return { from, items: list.length === 1 && list[0].insert.toLowerCase() === typed ? [] : list.slice(0, MAX_ITEMS) };
    };

    if (stringAt !== undefined) {
        const before = source.slice(0, stringAt);
        const values = /\btype\s*:\s*$/.test(before) ? Object.entries(TYPES).map(([id, { group, size }]) => item(id, `${group}${size ? ` · ${size}` : ''}`))
            : /\bseverity\s*:\s*$/.test(before) ? ['high', 'medium', 'low', 'info'].map((id) => item(id))
                : /\bfamily\s*(?::|[=!]==?)\s*$/.test(before) ? [...FAMILIES.keys()].filter((id) => CARDS.some((card) => card.family === id)).map((id) => item(id))
                    : /(?:\.card\s*[=!]==?|\bcard\s*:)\s*$/.test(before) ? CARDS.map(({ id, name }) => item(id, name)) : [];
        return rank(stringAt + 1, values);
    }

    const word = /[A-Za-z_$][\w$]*$/.exec(source.slice(0, cursor))?.[0] ?? '';
    const from = cursor - word.length;
    if (/\d$/.test(source.slice(0, from))) return nothing;
    const owner = /(?:([A-Za-z_$][\w$]*)|[)\]'"`])\s*\??\.\s*$/.exec(source.slice(0, from));
    if (owner) {
        const isWhole = owner[1] && !/\.\s*$/.test(source.slice(0, owner.index));
        const members = isWhole ? { console: [item('log', '(…)', 'log(|)')], Math: MATH, String: [item('fromCharCode', '()', 'fromCharCode(|)')] }[owner[1]] ?? parametersOf(source).get(owner[1]) : null;
        return rank(from, members ?? COMMON);
    }
    if (!word && !forced) return nothing;

    const inside = stack.at(-1);
    const isKey = inside?.text === '{' && !inside.isCode && ['{', ','].includes(previous?.start === from ? previousOf(tokens, from) : previous?.text);
    if (isKey) {
        const used = inside.isPlugin ? new Set([...source.matchAll(/^ {4}([a-z]+)\s*[:(]/gm)].map(([, name]) => name)) : new Set(keysBefore(tokens, from));
        return rank(from, (inside.isPlugin ? KEYS.plugin : stack.some(({ isPlugin }) => isPlugin) ? KEYS[section] ?? [] : []).filter(({ label }) => !used.has(label)));
    }
    if (!stack.length) return rank(from, [item('plugin', '({ … })', "plugin({\n    name: '|',\n    fields: (card) => [],\n});"), ...KEYWORDS.map((name) => item(name))]);
    const own = new Set(tokens.filter(({ kind, text, start }) => (kind === 'word' || kind === 'call') && text.length > 1 && start !== from && source[start - 1] !== '.' && !/^\s*:/.test(source.slice(start + text.length))).map(({ text }) => text));
    const parameters = [...parametersOf(source).keys()];
    const names = [...new Set([...parameters, ...own])].filter((name) => !['plugin', 'console', 'Math', 'String'].includes(name));
    const snippets = inside?.text === '[' ? SNIPPETS.filter(({ detail }) => detail === section) : [];
    return rank(from, [...snippets, ...names.map((name) => item(name)), item('console', '', 'console.log(|)'), item('Math'), item('String'), ...KEYWORDS.map((name) => item(name))]);
}

const isSpace = ({ text, kind }) => kind === 'comment' || /^\s+$/.test(text);
const previousOf = (tokens, at) => tokens.filter((token) => token.start < at && !isSpace(token)).at(-1)?.text;

/** Keys already written in the object around a place. */
function keysBefore(tokens, at) {
    const keys = [];
    let depth = 0;
    const list = tokens.filter((token) => token.start < at && !isSpace(token));
    for (let i = list.length - 1; i >= 0; i--) {
        const { text } = list[i];
        if (/^[)\]}]$/.test(text)) depth++;
        else if (/^[([{]$/.test(text) && depth-- === 0) break;
        else if (!depth && list[i + 1]?.text === ':') keys.push(text);
    }
    return keys;
}
