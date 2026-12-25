/**
 * What the permissions page can change on a card. Each family lists its own; a Classic has none, because the access
 * bits of a sector go together and have an editor of their own.
 * @returns {{id: string, group: 'lock'|'freeze'|'login', kind: 'toggle'|'page'|'number', at: number, value: *, range?: number[],
 *   frozen?: boolean, max?: number, set: function(*): Object}[]} `value` is null when it was not read; `set` gives the changed dump
 */
export const controlsOf = (dump) => dump.card.controlsOf(dump);
