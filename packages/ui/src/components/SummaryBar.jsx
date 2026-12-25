import { toHex } from '@mifarelab/core/bytes';
import { fieldLabel } from '@mifarelab/core/details';
import { getSummary } from '@mifarelab/core/dump';
import { FORMATS } from '@mifarelab/core/formats';
import { NFC_FORMAT } from '@mifarelab/core/reading';
import { useApp } from '../state/useApp';
import Icon from './Icon';
import InfoButton from './InfoButton';

const format = (bytes) => (bytes ? Array.from(bytes, toHex).join(' ') : '--');

/** Card type and identifiers of the open file. */
export default function SummaryBar({ dump }) {
    const { t } = useApp();
    const { uid, atqa, sak, bccValid, unknownBytes } = getSummary(dump);
    const items = [
        [t('summary.card'), dump.card.name, dump.card.topic],
        [t(`field.${fieldLabel(dump, 'uid')}`), format(uid), 'uid'],
        // Only cards that say how they answer over the air have these.
        ...(dump.card.sak || atqa || sak !== null ? [['ATQA', format(atqa), 'atqa'], ['SAK', sak === null ? '--' : toHex(sak), 'sak']] : []),
        [t('summary.format'), FORMATS.find(({ id }) => id === dump.format)?.name ?? (dump.format === NFC_FORMAT ? 'NFC' : null) ?? t('nav.scripts'), 'formats'],
    ];
    return (
        <dl data-tour="summary" className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-5 py-2 max-phone:flex-nowrap low:flex-nowrap max-phone:gap-x-4 max-phone:overflow-x-auto low:overflow-x-auto max-phone:px-3 max-phone:py-1.5 low:py-1.5 max-phone:text-sm max-phone:whitespace-nowrap low:whitespace-nowrap [&::-webkit-scrollbar]:hidden">
            <dt className="sr-only">File</dt>
            <dd className="flex items-center gap-2 font-bold"><Icon name="card" className="h-5 w-5 text-accent" />{dump.name}</dd>
            {items.map(([label, value, topic]) => (
                <div key={label} className="flex items-center gap-2"><dt className="text-muted">{label}<InfoButton topic={topic} name={label} /></dt><dd>{value}</dd></div>
            ))}
            {bccValid === false && <dd className="flex items-center gap-1 text-danger"><Icon name="warning" className="h-4 w-4" />{t('summary.bccBad')}<InfoButton topic="bcc" /></dd>}
            {unknownBytes > 0 && <dd className="text-muted">{t('summary.unknown', { count: unknownBytes })}</dd>}
        </dl>
    );
}
