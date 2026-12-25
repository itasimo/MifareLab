import { useEffect } from 'react';
import { useApp } from '../state/useApp';
import Icon from './Icon';

const INFO_TIME = 8000;

/** Result of the last action: an error or a confirmation. It floats, so the page below never moves. */
export default function Notice() {
    const { t, notice, dismissNotice } = useApp();
    const isInfo = notice?.kind === 'info' && !notice.keep;
    useEffect(() => {
        if (!isInfo) return undefined;
        const timer = setTimeout(dismissNotice, INFO_TIME);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- restarts only with a new notice
    }, [notice]);
    if (!notice) return null;
    const error = notice.kind === 'error';
    return (
        <div role={error ? 'alert' : 'status'} className={`fixed bottom-4 max-phone:bottom-19 left-1/2 z-30 flex w-max max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-lg border bg-surface px-4 py-2 shadow-lg ${error ? 'border-danger text-danger' : 'border-line'}`}>
            <Icon name={error ? 'warning' : 'check'} />
            <p>{t(notice.key, notice.vars)} {notice.detail && <span className="text-muted">({notice.detail})</span>}</p>
            {notice.action && <button className="button active" onClick={() => { dismissNotice(); notice.action.run(); }}>{t(notice.action.key)}</button>}
            <button className="button ml-auto" aria-label={t('dismiss')} onClick={dismissNotice}><Icon name="close" className="h-4 w-4" /></button>
        </div>
    );
}
