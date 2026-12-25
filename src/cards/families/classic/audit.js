import { isKnown } from '../../../core/bytes';
import { blocksIn, firstBlockOf, isPermanent, keyBUsable, permissions } from '../../../core/classic';
import { getAccess, getValue } from '../../../core/dump';
import { getSectorKeys } from '../../../core/keys';
import { NDEF_AID, decodeCardHolder, decodeMad } from '../../../core/mad';

/** Keys printed in data sheets or shipped as defaults by common tools (libnfc's mfoc). Anyone tries them first. */
const PUBLIC_KEYS = new Set(['FFFFFFFFFFFF', 'A0A1A2A3A4A5', 'B0B1B2B3B4B5', 'D3F7D3F7D3F7', '4D3A99C351DD', '1A982C7E459A', 'AABBCCDDEEFF', '714C5C886E97', '587EE5F9350F', 'A0478CC39091', '533CB6C723F6', '8FD0A4F256E9']);
/** Public by design: it reads the application directory (AN10787). */
const MAD_KEY = 'A0A1A2A3A4A5';

export function audit(dump) {
    const { bytes, known, card } = dump;
    const found = new Map();
    const flag = (id, severity, sector, at, vars) => {
        const entry = found.get(id) ?? found.set(id, { id, severity, sectors: [], at, vars }).get(id);
        if (sector !== null && !entry.sectors.includes(sector)) entry.sectors.push(sector);
    };
    const mad = decodeMad(dump);
    const ndef = new Set(mad?.sectors.filter(({ aid }) => aid === NDEF_AID).map(({ sector }) => sector));
    const trailerAt = (sector) => (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
    const hasData = (sector) => {
        const [start, end] = [Math.max(16, firstBlockOf(sector) * 16), trailerAt(sector)];
        return isKnown(known, start, end) && bytes.subarray(start, end).some(Boolean);
    };
    const owners = new Map();
    for (const { sector, keyA, keyB, keyBIsData } of getSectorKeys(dump)) {
        const at = trailerAt(sector);
        const used = hasData(sector);
        const isDirectory = mad && (sector === 0 || sector === 16);
        const allowed = isDirectory ? MAD_KEY : null;
        const access = getAccess(dump, sector);
        for (const [key, start] of [[keyA, at], [keyBIsData ? null : keyB, at + 10]]) {
            if (!key) continue;
            // NDEF tags for the public have public keys: what matters is whether anyone can write them.
            if (PUBLIC_KEYS.has(key) && ndef.has(sector)) {
                if (access?.valid && permissions(access.groups, 0).write.includes(start === at ? 'A' : 'B')) flag('ndefWritable', 'medium', sector, start);
            } else if (PUBLIC_KEYS.has(key) && key !== allowed) flag(used ? 'publicKey' : 'publicKeyEmpty', used ? 'high' : 'low', sector, start);
            else if (!PUBLIC_KEYS.has(key)) owners.set(key, [...(owners.get(key) ?? []), { sector, start }]);
        }
        if (!access) continue;
        if (!access.valid) {
            flag('accessInvalid', 'high', sector, at + 6);
            continue;
        }
        if (!used) continue;
        const { groups } = access;
        const trailer = permissions(groups, 3);
        if (trailer.keyBRead && !isDirectory) flag('keyBReadable', 'medium', sector, at + 10);
        if (!isPermanent(groups) && trailer.accessWrite.includes('A')) flag('trailerByA', 'high', sector, at + 6);
        if (ndef.has(sector)) continue;
        for (const group of [0, 1, 2]) {
            const { write, increment } = permissions(groups, group, sector === 0 && group === 0);
            // With a usable key B, key A is meant for readers in the field, which should not be able to change data.
            if (keyBUsable(groups) && write.includes('A')) flag('writeByA', 'medium', sector, at + 6);
            else if (keyBUsable(groups) && increment.includes('A')) flag('creditByA', 'medium', sector, at + 6);
        }
    }
    for (const places of owners.values()) if (places.length > 1) for (const { sector, start } of places) flag('keyReused', 'medium', sector, start);
    mad?.crcValid.forEach((valid, area) => { if (!valid) flag('madCrc', 'medium', area ? 16 : 0, area ? 1024 : 16); });
    if (mad && decodeCardHolder(dump, mad).length) flag('personalData', 'medium', mad.sectors.find(({ status }) => status === 'cardHolder').sector, firstBlockOf(mad.sectors.find(({ status }) => status === 'cardHolder').sector) * 16);
    for (let sector = 0; sector < card.sectors; sector++) {
        const values = Array.from({ length: blocksIn(sector) - 1 }, (_, i) => ({ block: firstBlockOf(sector) + i, value: getValue(dump, firstBlockOf(sector) + i) })).filter(({ value }) => value);
        // Two values that point at the same address, or side by side in a sector of their own, are a purse and its backup.
        if (values.length === 2 && values[0].value.value !== values[1].value.value) flag('backupDiffers', 'low', sector, values[1].block * 16);
    }
    return [...found.values(), { id: 'crypto1', severity: 'info', at: null }];
}
