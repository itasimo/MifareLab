import { useApp } from '../state/useApp';

/** Question mark that explains a topic in the guide panel. */
export default function InfoButton({ topic, name }) {
    const { t, showGuide } = useApp();
    const label = t('guide.about', { name: name ?? t(`topic.${topic}.title`) });
    return <button type="button" className="info" aria-label={label} title={label} onClick={() => showGuide({ topic })}>?</button>;
}

/** Question mark at the end of a row. Plain, so long lists stay fast: the list handles the click with `unitOfInfo`. */
export const RowInfo = ({ unit, label }) => <button type="button" className="info row-info" data-info={unit} aria-label={label} title={label}>?</button>;
