import { unitSize } from '@mifarelab/core/dump';
import { useApp } from '../../state/useApp';

const KINDS = ['text', 'plain', 'dense', 'fixed', 'empty', 'trailer', 'unread'];

/** How varied each sector is, and which blocks are equal. */
export default function CardMap({ dump, map, onSelect }) {
    const { t } = useApp();
    const size = unitSize(dump);
    const go = (unit) => onSelect({ start: unit * size, end: (unit + 1) * size });
    const measured = map.sections.filter(({ entropy }) => entropy !== null);
    return (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
            <ul className="flex w-40 flex-col">{KINDS.filter((kind) => map.kinds.includes(kind)).map((kind) => <li key={kind} className="flex items-center gap-2"><span className="map-cell h-3 w-3 rounded-sm" data-map={kind} />{t(`structure.map.${kind}`)}<span className="ml-auto text-muted">{map.kinds.filter((other) => other === kind).length}</span></li>)}</ul>
            <div className="min-w-64 flex-1">
                <p className="text-muted">{t('structure.entropy')}</p>
                {measured.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4">{measured.map(({ sector, entropy }) => (
                    <li key={sector ?? 'pages'} className="flex items-center gap-2"><span className="w-8 text-right text-muted">{sector ?? ''}</span><span className="h-2 flex-1 rounded-full bg-surface"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round(entropy * 100)}%` }} /></span><span className="w-10 text-right">{Math.round(entropy * 100)}%</span></li>
                ))}</ul> : <p>–</p>}
            </div>
            <div className="min-w-48 flex-1">
                <p className="text-muted">{t('structure.duplicates')}</p>
                {map.duplicates.length ? <ul>{map.duplicates.map((units) => <li key={units[0]} className="flex flex-wrap items-center gap-x-1">{units.map((unit, i) => <span key={unit}>{i > 0 && '= '}<button className="button py-0!" onClick={() => go(unit)}>{unit}</button></span>)}</li>)}</ul> : <p>–</p>}
            </div>
        </div>
    );
}
