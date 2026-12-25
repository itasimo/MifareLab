import { useLayoutEffect, useRef } from 'react';
import { isPermanent, keyBUsable, permissions } from '@mifarelab/core/classic';
import { useApp } from '../state/useApp';

const OPERATIONS = ['read', 'write', 'increment', 'decrement'];
/** Trailer fields with the rules for reading and writing them. Key A can never be read. */
const TRAILER_FIELDS = [['keyA', null, 'keyAWrite'], ['access', 'accessRead', 'accessWrite'], ['keyB', 'keyBRead', 'keyBWrite']];
const MARGIN = 6;

/**
 * Details shown next to the field under the pointer.
 * @param {{top: number, bottom: number, left: number}} props.anchor Position of the field in the window
 */
export default function FieldPopup({ anchor, children }) {
    const root = useRef(null);
    // Below the field, or above it, or beside it when neither has room: never over the field, always inside the window.
    useLayoutEffect(() => {
        const { offsetWidth: width, offsetHeight: height, style } = root.current;
        const [below, above, right] = [anchor.bottom + MARGIN, anchor.top - MARGIN - height, anchor.right + MARGIN];
        const [maxTop, maxLeft] = [window.innerHeight - height, window.innerWidth - width];
        let [top, left] = [below <= maxTop ? below : above, anchor.left];
        if (top < 0) {
            top = anchor.top;
            left = right <= maxLeft ? right : anchor.left - MARGIN - width;
        }
        style.top = `${Math.max(0, Math.min(top, maxTop))}px`;
        style.left = `${Math.max(0, Math.min(left, maxLeft))}px`;
    });
    return (
        <div ref={root} role="tooltip" className="pointer-events-none fixed top-0 left-0 z-10 w-max max-w-[calc(100vw-0.5rem)] rounded-lg border border-line bg-surface p-3 shadow-lg">
            {children}
        </div>
    );
}

/**
 * What each key can do in a sector.
 * @param {string[]} props.groups Access conditions, see decodeAccess
 * @param {string} props.keys Keys to emphasize: 'A', 'B' or 'AB'
 * @param {boolean} [props.compact] Short column names, for narrow places
 */
export function AccessTable({ groups, first, count, keys, compact }) {
    const { t } = useApp();
    const trailer = permissions(groups, 3);
    const perGroup = (count - 1) / 3;
    const cell = (allowed, key) => <td key={key} className="px-2 py-0.5 text-center"><KeyBadges allowed={allowed} keys={keys} /></td>;
    const heading = (operation) => <th key={operation} className="px-2 font-normal text-muted">{compact ? <abbr className="no-underline" title={t(`access.${operation}`)}>{t(`access.short.${operation}`)}</abbr> : t(`access.${operation}`)}</th>;
    return (
        <>
            <table>
                <thead><tr><th className="text-left font-normal text-muted">{t('access.block')}</th>{OPERATIONS.map(heading)}</tr></thead>
                <tbody>
                    {[0, 1, 2].map((group) => {
                        const from = first + group * perGroup;
                        const rules = permissions(groups, group, from === 0);
                        return (
                            <tr key={group}>
                                <th className="pr-3 text-left font-normal">{perGroup === 1 ? from : `${from}–${from + perGroup - 1}`}</th>
                                {OPERATIONS.map((operation) => cell(rules[operation], operation))}
                            </tr>
                        );
                    })}
                    {TRAILER_FIELDS.map(([field, read, write], index) => (
                        <tr key={field} className={index ? '' : '*:border-t *:border-line'}>
                            <th className="pr-3 text-left font-normal">{t(`field.${field}`)}</th>
                            {cell(read ? trailer[read] : '', 'read')}
                            {cell(trailer[write], 'write')}
                            <td colSpan={2} />
                        </tr>
                    ))}
                </tbody>
            </table>
            <AccessNotes groups={groups} manufacturer={first === 0} />
        </>
    );
}

/** What each key can do with one group of data blocks. */
export function BlockRules({ groups, group }) {
    const { t } = useApp();
    const rules = permissions(groups, group);
    return (
        <dl className="mt-2 flex w-fit gap-x-4">
            {OPERATIONS.map((operation) => <div key={operation}><dt className="text-muted">{t(`access.${operation === 'decrement' ? 'decrementOnly' : operation}`)}</dt><dd><KeyBadges allowed={rules[operation]} keys="AB" /></dd></div>)}
        </dl>
    );
}

/** Consequences of the access bits that the table does not show. */
export function AccessNotes({ groups, manufacturer = false }) {
    const { t } = useApp();
    const notes = [!keyBUsable(groups) && 'keyBReadable', isPermanent(groups) && 'permanent', manufacturer && 'manufacturer'].filter(Boolean);
    return notes.map((note) => <p key={note} className="mt-2 max-w-(--notes,24rem) text-sm text-muted">{t(`access.${note}`)}</p>);
}

/** Lines from describeField, translated. */
export function Details({ lines }) {
    const { t } = useApp();
    return lines.map(([key, vars]) => <p key={key} className="max-w-96">{t(`detail.${key}`, vars)}</p>);
}

export function KeyBadges({ allowed, keys }) {
    if (!allowed) return <span className="text-muted">–</span>;
    return [...allowed].map((key) => (
        <span key={key} className={`field mx-0.5 inline-block! px-1.5 ${keys.includes(key) ? 'font-bold' : 'opacity-35'}`} data-kind={`key${key}`}>{key}</span>
    ));
}
