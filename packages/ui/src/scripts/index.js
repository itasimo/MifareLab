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
    description: 'Names every text of four letters or more',

    fields: (card) => {
        const found = [];
        let start = 16; // The UID and the lock bytes come before
        for (let at = start; at <= card.bytes.length; at++) {
            const isText = card.known[at] && card.bytes[at] >= 32 && card.bytes[at] < 127;
            // On MIFARE Classic a text ends with its block of 16 bytes. Tags have pages of 4, too short for that.
            const isNewBlock = card.unit === 16 && at % 16 === 0;
            if (isText && !isNewBlock) continue;
            if (at - start >= 4) {
                console.log('byte', start, card.text(start, at - start));
                found.push({ start, end: at, name: 'text_' + start, type: 'text' });
            }
            start = isText ? at : at + 1;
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
