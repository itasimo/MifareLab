import { configPages, decodeConfig, decodeLocks, lockPages } from '../../../core/ultralight';

/** User pages: a password or key from AUTH0 on, and lock bits that end all writing. */
export function rulesOf(dump, page) {
    const { card, known } = dump;
    if (page < 4 || page > card.userEnd) return null;
    const locks = lockPages(dump).map((at) => decodeLocks(dump, at));
    let [read, write] = [['any'], ['any']];
    if (card.config) {
        const lines = configPages(dump).filter((at) => at * 4 + 4 <= known.length).flatMap((at) => decodeConfig(dump, at));
        const login = lines.find(([key]) => ['authOff', 'authWrite', 'authReadWrite'].includes(key));
        // On an Ultralight C, whether reading is protected too is on the page after the first.
        if (!login || !configPages(dump).slice(0, 2).every((at) => known[at * 4])) return { state: 'unread' };
        if (login[0] !== 'authOff' && page >= login[1].page) {
            write = ['password'];
            if (login[0] === 'authReadWrite') read = ['password'];
        }
    }
    if (locks.includes(null)) return { state: 'unread' };
    if (locks.some(({ readOnly }) => readOnly.some(([first, last]) => page >= first && page <= last))) write = [];
    return { state: 'ok', ops: { read, write } };
}
