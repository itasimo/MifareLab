import { useState } from 'react';
import Icon from '../components/Icon';
import { Panel } from '../components/Resizer';
import TopicArticle from '../components/TopicArticle';
import { GROUPS, TOPICS } from '../guide';
import { useApp } from '../state/useApp';
import { usePhone } from '../state/usePhone';

const PARTS = ['title', 'what', 'defines', 'detail', 'note'];

/** Everything the app can explain, by subject. */
export default function Guide() {
    const { t } = useApp();
    const [topic, setTopic] = useState(TOPICS[0]);
    const [query, setQuery] = useState('');
    // On a phone there is no room for both: the list first, then the subject over it.
    const phone = usePhone();
    const [reading, setReading] = useState(false);
    const wanted = query.trim().toLowerCase();
    const matches = (id) => !wanted || PARTS.some((part) => t(`topic.${id}.${part}`).toLowerCase().includes(wanted));
    const groups = GROUPS.map((group) => ({ ...group, topics: group.topics.filter(matches) })).filter(({ topics }) => topics.length);
    return (
        <div className="flex h-full">
            <Panel as="nav" id="guide-list" edge="right" min={180} reserve={320} className={`w-72 shrink-0 border-r border-line max-phone:w-full max-phone:border-r-0 ${phone && reading ? 'hidden!' : ''}`} inner="flex-col gap-4 overflow-auto p-3" aria-label={t('nav.guide')}>
                <label className="flex items-center gap-2 rounded-md border border-line bg-surface px-2 py-1">
                    <Icon name="search" className="h-4 w-4 text-muted" />
                    <input className="min-w-0 flex-1 bg-transparent outline-none" value={query} placeholder={t('guide.search')} aria-label={t('guide.search')} onChange={(event) => setQuery(event.target.value)} />
                </label>
                {groups.map(({ id, icon, topics }) => (
                    <div key={id} className="flex flex-col">
                        <h2 className="mb-1 flex items-center gap-2 text-sm text-muted"><Icon name={icon} className="h-4 w-4" />{t(`guide.group.${id}`)}</h2>
                        {topics.map((entry) => (
                            <button key={entry} className={`button text-left ${entry === topic ? 'active' : ''}`} aria-current={entry === topic ? 'page' : undefined} onClick={() => { setTopic(entry); setReading(true); }}>{t(`topic.${entry}.title`)}</button>
                        ))}
                    </div>
                ))}
                {!groups.length && <p className="text-muted">{t('guide.none')}</p>}
            </Panel>
            <article key={topic} className={`min-w-0 flex-1 overflow-auto p-6 max-phone:p-4 select-text ${phone && !reading ? 'hidden' : ''}`}>
                <div className="flex max-w-2xl flex-col gap-5">
                    {phone && <button className="button flex items-center gap-1.5 self-start" onClick={() => setReading(false)}><Icon name="back" className="h-4 w-4" />{t('guide.back')}</button>}
                    <h1 className="text-2xl font-bold">{t(`topic.${topic}.title`)}</h1>
                    <TopicArticle topic={topic} onOpen={setTopic} />
                </div>
            </article>
        </div>
    );
}
