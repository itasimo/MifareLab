import { useApp } from '../state/useApp';
import Icon from './Icon';

/** Result of the last action: an error or a confirmation. */
export default function Notice() {
    const { t, notice, dismissNotice } = useApp();
    if (!notice) return null;
    const error = notice.kind === 'error';
    return (
        <div role={error ? 'alert' : 'status'} className={`flex items-center gap-3 border-b px-4 py-2 ${error ? 'border-danger text-danger' : 'border-line'}`}>
            <Icon name={error ? 'warning' : 'check'} />
            <p>{t(notice.key, notice.vars)} {notice.detail && <span className="text-muted">({notice.detail})</span>}</p>
            {notice.action && <button className="button active" onClick={() => { dismissNotice(); notice.action.run(); }}>{t(notice.action.key)}</button>}
            <button className="button ml-auto" aria-label={t('dismiss')} onClick={dismissNotice}><Icon name="close" className="h-4 w-4" /></button>
        </div>
    );
}
