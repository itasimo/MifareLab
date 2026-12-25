import { toHex } from './bytes';

/**
 * A card made of bytes: it answers commands as the data sheets say the real one would, and explains every answer.
 * Nothing leaves the app, and the dump itself does not change.
 *
 * @typedef {Object} CardState
 * @property {Object} dump Memory of the simulated card
 * @property {{sector: number, key: 'A'|'B'}|{password: true}|null} login
 * @property {{value: number, address: number, sector: number}|null} register Result of increment, decrement or restore,
 *   lost unless a transfer follows
 */

export const startCard = (dump) => ({ dump: { ...dump, bytes: dump.bytes.slice(), known: dump.known.slice(), meta: { ...dump.meta } }, login: null, register: null });

/** Operations a card understands, in the order people need them. */
export const operationsOf = (dump) => dump.card.operationsOf(dump);

export const hexByte = (value) => toHex(value & 255);
export const little4 = (value) => [0, 8, 16, 24].map((shift) => (value >> shift) & 255);

/**
 * Runs one operation.
 * @param {CardState} state
 * @param {{op: string, unit?: number, key?: 'A'|'B', secret?: number[], data?: number[], amount?: number}} command
 * @returns {{state: CardState, ok: boolean, sent: string, answer: string, reason: {id: string, vars?: Object},
 *   notes: {id: string, vars?: Object}[]}} `reason` and `notes` are texts under `sim.why`
 */
export function runCommand(state, command) {
    const { ok, sent, answer, id, vars, notes = [], ...change } = state.dump.card.command(state, command);
    return {
        // A refusal sends the card back to idle: the reader has to select it and log in again.
        state: ok ? { ...state, ...change } : { ...state, login: null, register: null },
        ok, sent, answer: answer ?? (ok ? 'ACK' : 'NAK'), reason: { id, vars }, notes,
    };
}

export const refuse = (sent, id, vars) => ({ ok: false, sent, id, vars });

/** Copies the memory before writing to it. */
export function writeMemory(dump, entries) {
    const next = { ...dump, bytes: dump.bytes.slice(), known: dump.known.slice() };
    for (const [at, byte] of entries) {
        next.bytes[at] = byte;
        next.known[at] = 1;
    }
    return next;
}
