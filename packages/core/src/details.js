/**
 * Explains a field of a block or page, following the data sheets.
 * @returns {Array[]} Lines as [key, values], for the texts under `detail` in the language files
 */
export const describeField = (dump, unit, kind) => dump.card.describe(dump, unit, kind);

/** Name of a field under `field` in the language files. */
export const fieldLabel = (dump, kind) => dump.card.labelOf(dump, kind);
