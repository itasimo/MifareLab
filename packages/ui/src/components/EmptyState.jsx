import { platform } from '../platform';
import { useApp } from '../state/useApp';
import Icon from './Icon';

/** Shown when no file is open. */
export default function EmptyState({ onNavigate }) {
    const { t, pickFiles } = useApp();
    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 overflow-auto p-4 text-center low:gap-1.5 low:p-2">
            <Icon name="card" className="h-16 w-16 shrink-0 text-muted low:hidden" />
            <h1 className="text-2xl font-bold">{t('empty.title')}</h1>
            <p className="text-muted">{t(platform.cardReader && !platform.cardReader.isUsb ? 'reader.empty' : 'empty.text')}</p>
            {platform.cardReader && <button className="button active flex items-center gap-2 px-6! py-3! text-lg" onClick={() => onNavigate('reader')}><Icon name="waves" />{t('nav.reader')}</button>}
            <button className={`button flex items-center gap-2 px-4! ${platform.cardReader ? '' : 'active'}`} onClick={() => pickFiles()}><Icon name="folder" />{t('empty.open')}</button>
            <div className="mt-4 flex flex-col items-center gap-3 low:mt-0 low:flex-row">
            <button className="button flex items-center gap-2" onClick={() => onNavigate('demos')}><Icon name="card" className="h-5 w-5 text-accent" />{t('empty.demo')}</button>
            <button className="button flex items-center gap-2" onClick={() => onNavigate('guide')}><Icon name="book" className="h-5 w-5 text-accent" />{t('empty.learn')}</button>
            </div>
        </div>
    );
}
