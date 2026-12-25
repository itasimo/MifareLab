import { useApp } from '../state/useApp';
import Icon from './Icon';

/** Chooses the folder whose new dumps enter the project by themselves. */
export default function WatchPanel() {
    const { t, watch: { canWatch, folder, failed, chooseFolder, leaveFolder } } = useApp();
    if (!canWatch) return <span className="text-sm text-muted">{t('watch.desktopOnly')}</span>;
    return (
        <span className="flex max-w-full min-w-0 items-center gap-1.5">
            {folder && <span className={`max-w-72 truncate ${failed ? 'text-danger' : 'text-accent'}`} title={folder}>{failed ? t('watch.failed', { folder }) : folder}</span>}
            <button className="button flex shrink-0 items-center gap-1.5" onClick={chooseFolder}><Icon name="folder" className="h-4 w-4" />{t(folder ? 'watch.change' : 'watch.choose')}</button>
            {folder && <button className="button shrink-0" onClick={leaveFolder}>{t('watch.stop')}</button>}
        </span>
    );
}
