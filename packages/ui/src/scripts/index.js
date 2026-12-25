/** Example scripts, a starting point for the user's own. Names and descriptions are under `plugin.example`. */
export const EXAMPLES = {
    transit: `plugin({
    name: 'Demo transit',
    description: 'Fields and checks for the transport example',

    // Runs only on the cards it knows.
    match: (card) => card.family === 'classic' && card.text(64, 12) === 'DEMO TRANSIT',

    // Each field has a place, a name and a type, as in the structure page.
    // "text" is optional: it is shown instead of the plain value.
    fields: (card) => [
        { block: 8, offset: 0, length: 2, name: 'rides', type: 'u16le' },
        { block: 8, offset: 2, length: 4, name: 'last_ride', type: 'unixle' },
        { block: 8, offset: 6, length: 1, name: 'station', type: 'u8', text: { 0x42: 'Central', 0x43: 'Harbor' }[card.u8(134)] },
    ],

    // Shown in the audit page.
    checks: (card) => (card.u32le(80) < 500 ? [{ title: 'Low credit', text: 'Less than 5.00 left', severity: 'low', at: 80 }] : []),
});
`,
    counter: `plugin({
    name: 'Text finder',
    description: 'Names every block that starts with four letters',

    fields: (card) => {
        const found = [];
        for (let block = 1; block * card.unit < card.bytes.length; block++) {
            const text = card.text(block * card.unit, card.unit);
            if (card.unit === 16 && /^[A-Za-z]{4}/.test(text)) {
                console.log('block', block, text);
                found.push({ block, length: 16, name: 'label_' + block, type: 'text' });
            }
        }
        return found;
    },
});
`,
    format: `plugin({
    name: 'One block per line',
    description: 'Opens text files such as "block 0: DE AD BE EF ..."',

    // Called for files that MifareLab does not understand. Return null when it is not yours.
    // family is 'classic' or 'ultralight'; hex can hold "--" for bytes that were not read.
    open: (file) => {
        const rows = [...file.text.matchAll(/^block \\d+:\\s*([0-9A-F -]+)$/gim)];
        return rows.length ? { family: 'classic', hex: rows.map((row) => row[1]).join('') } : null;
    },
});
`,
};
