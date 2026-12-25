import { getSummary } from './dump';

export const SEVERITIES = ['high', 'medium', 'low', 'info'];

/**
 * Checks how a card is set up. It judges only what the dump shows.
 * @returns {{id: string, severity: string, sectors?: number[], pages?: number[], at: number|null, vars?: Object}[]} Worst first.
 *   Texts are under `audit.<id>` in the language files; `at` is a byte that shows the problem.
 */
export function audit(dump) {
    const findings = [...dump.card.audit(dump)];
    const { bccValid, unknownBytes } = getSummary(dump);
    if (bccValid === false) findings.push({ id: 'bcc', severity: 'high', at: dump.card.bccAt });
    if (unknownBytes) findings.push({ id: 'incomplete', severity: 'info', at: dump.known.indexOf(0), vars: { count: unknownBytes } });
    return findings.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
}
