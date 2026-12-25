/**
 * Versions of a dump while it is edited. A dump links to the one before in `previous` and keeps those that were
 * undone in `future`; `change` says what made it and `note` is the user's.
 */

/** @returns {{list: Object[], index: number}} Every version from the original on, and which one is shown */
function chainOf(dump) {
    const list = [];
    for (let version = dump; version; version = version.previous) list.unshift(version);
    return { list: [...list, ...(dump.future ?? [])], index: list.length - 1 };
}

/** Puts the links back, showing the version at `index`. */
function link(list, index) {
    let current;
    for (const version of list.slice(0, index + 1)) current = { ...version, previous: current, future: undefined };
    const future = list.slice(index + 1).map((version) => ({ ...version, previous: undefined, future: undefined }));
    return { ...current, future: future.length ? future : undefined };
}

/**
 * Records an edit. What had been undone is dropped, as in any editor.
 * @param {Object} next Result of an edit, with the dump before it in `previous`
 * @param {{kind: string, vars?: Object}} [change] What it was, for the text under `history.<kind>`
 */
export const commit = (next, change = { kind: 'bytes' }) => ({ ...next, future: undefined, note: undefined, saved: false, change: { ...change, time: Date.now() } });

/** Shows another version, without losing any. */
export function goTo(dump, index) {
    const { list } = chainOf(dump);
    return index < 0 || index >= list.length ? dump : link(list, index);
}
export const undo = (dump) => goTo(dump, chainOf(dump).index - 1);
export const redo = (dump) => goTo(dump, chainOf(dump).index + 1);

export function setNote(dump, index, note) {
    const { list, index: shown } = chainOf(dump);
    return link(list.map((version, i) => (i === index ? { ...version, note: note.trim().slice(0, 200) || undefined } : version)), shown);
}

/** Ranges of bytes that differ between two versions. */
export function changedRanges(before, after) {
    const ranges = [];
    after.bytes.forEach((byte, i) => {
        if (byte === before.bytes[i] && after.known[i] === before.known[i]) return;
        if (ranges.at(-1)?.[1] === i) ranges.at(-1)[1]++;
        else ranges.push([i, i + 1]);
    });
    return ranges;
}

/** @returns {{index: number, current: boolean, undone: boolean, change?: Object, note?: string, ranges: number[][]}[]} */
export function versionsOf(dump) {
    const { list, index: shown } = chainOf(dump);
    return list.map((version, index) => ({
        index, current: index === shown, undone: index > shown, change: version.change, note: version.note, saved: version.saved,
        ranges: index ? changedRanges(list[index - 1], version) : [],
    }));
}
