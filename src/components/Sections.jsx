import { getSections } from '../core/dump';
import { useApp } from '../state/useApp';
import InfoButton from './InfoButton';

/** Lists the sectors (or the pages) of a card, with a heading for each. */
export default function Sections({ dump, children }) {
    const { t } = useApp();
    return getSections(dump).map((section) => (
        <section key={section.first} className="mb-5 w-fit border-b border-line pb-5 last:border-0">
            <h2 className="mb-2 flex items-center gap-2 text-xl font-bold">{section.sector === null ? t('pages') : `${t('sector')} ${section.sector}`}<InfoButton topic={section.sector === null ? (dump.card.ntag ? 'ntag' : 'ultralight') : 'sector'} /></h2>
            {children(section)}
        </section>
    ));
}
