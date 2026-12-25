const wait = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
const ZERO = '00'.repeat(16);

/**
 * A reader without a phone. `?reader=off`, `none`, `noKeys` or `cardLost` in the address shows how each problem looks.
 */
const problem = new URLSearchParams(window.location.search).get('reader');
let stop = null;

export const fakeReader = {
    status: async () => ({ available: problem !== 'none', enabled: problem !== 'off', classic: true }),
    async scan(keys, onMessage) {
        const cancelled = new Promise((_, reject) => { stop = () => reject({ code: 'cancelled', message: 'cancelled' }); });
        const read = async () => {
            await wait(1200);
            const blocks = {};
            const found = [];
            for (let sector = 0; sector < 16; sector++) {
                onMessage({ done: sector, total: 16 });
                await wait(60);
                if (problem === 'cardLost' && sector === 5) throw { code: 'cardLost', message: 'cardLost' };
                if (problem === 'noKeys' || sector === 9) { found.push({ sector }); continue; }
                for (let i = 0; i < 4; i++) blocks[sector * 4 + i] = i === 3 ? '000000000000FF078069000000000000' : ZERO;
                found.push({ sector, keyA: keys[0] });
            }
            if (blocks[0]) blocks[0] = 'DEC0DE01C1880400C08E1CD751262026';
            onMessage({ done: 16, total: 16 });
            return { kind: 'classic', uid: 'DEC0DE01', atqa: '0004', sak: 8, sectors: 16, blocks, keys: found };
        };
        return Promise.race([read(), cancelled]);
    },
    cancel: async () => stop?.(),
    openSettings: async () => {},
};
