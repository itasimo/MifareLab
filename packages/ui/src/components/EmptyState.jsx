import { platform } from '../platform';
import { useApp } from '../state/useApp';
import Icon from './Icon';

/** Shown when no file is open. */
export default function EmptyState({ onNavigate }) {
    const { t, pickFiles } = useApp();
    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <Icon name="card" className="h-16 w-16 text-muted" />
            <h1 className="text-2xl font-bold">{t('empty.title')}</h1>
            <p className="text-muted">{t(platform.cardReader ? 'reader.empty' : 'empty.text')}</p>
            {platform.cardReader && <button className="button active flex items-center gap-2 px-6! py-3! text-lg" onClick={() => onNavigate('reader')}><Icon name="waves" />{t('nav.reader')}</button>}
            <button className={`button flex items-center gap-2 px-4! ${platform.cardReader ? '' : 'active'}`} onClick={() => pickFiles()}><Icon name="folder" />{t('empty.open')}</button>
            <button className="button mt-4 flex items-center gap-2" onClick={() => onNavigate('demos')}><Icon name="card" className="h-5 w-5 text-accent" />{t('empty.demo')}</button>
            <button className="button flex items-center gap-2" onClick={() => onNavigate('guide')}><Icon name="book" className="h-5 w-5 text-accent" />{t('empty.learn')}</button>
        </div>
    );
}
