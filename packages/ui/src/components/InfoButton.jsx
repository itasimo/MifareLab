import { RowNumber } from './Bytes';
import { useApp } from '../state/useApp';

/** Makes the heading or label around it open its explanation. It shows nothing of its own. */
export default function InfoButton({ topic, name }) {
    const { t, showGuide } = useApp();
    const label = t('guide.about', { name: name ?? t(`topic.${topic}.title`) });
    return <button type="button" className="info" aria-label={label} title={label} onClick={() => showGuide({ topic })} />;
}

/**
 * Number of a row that also explains it. Plain, so long lists stay fast: the list handles the click with `unitOfInfo`.
 */
export const RowInfo = ({ unit, number = unit, size, label }) => <button type="button" className="row-info" data-info={unit} aria-label={`${label}: ${number}`} title={label}><RowNumber value={unit} number={number} size={size} /></button>;
