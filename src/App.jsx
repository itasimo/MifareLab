import { useEffect, useState } from 'react';
import EmptyState from './components/EmptyState';
import GuidePanel from './components/GuidePanel';
import NavRail from './components/NavRail';
import Notice from './components/Notice';
import SummaryBar from './components/SummaryBar';
import TitleBar from './components/TitleBar';
import TutorialPanel from './components/TutorialPanel';
import Access from './pages/Access';
import Analyze from './pages/Analyze';
import Content from './pages/Content';
import Demos from './pages/Demos';
import Diff from './pages/Diff';
import Guide from './pages/Guide';
import Settings from './pages/Settings';
import Tutorial from './pages/Tutorial';
import View from './pages/View';
import { readFiles } from './platform';
import { useApp } from './state/useApp';

const DUMP_PAGES = { view: View, analyze: Analyze, content: Content, diff: Diff };
const OTHER_PAGES = { access: Access, demos: Demos, guide: Guide, settings: Settings, tutorial: Tutorial };

/** Window layout and page switching. */
export default function App() {
    const { dumps, loadFiles, pickFiles, guide, tutorial, closeTutorial } = useApp();
    const [ownPage, setPage] = useState('view');
    const [main] = dumps;
    // A lesson points at bytes, so it always runs beside the hex view; then the page opened before comes back.
    const lesson = tutorial && main;
    const page = lesson ? 'view' : ownPage;
    const leaveTo = (next) => {
        closeTutorial();
        setPage(next);
    };

    useEffect(() => {
        const allowDrop = (event) => event.preventDefault();
        const drop = async (event) => {
            event.preventDefault();
            const files = await readFiles(event.dataTransfer.files);
            loadFiles(files, page === 'diff' && dumps.length > 0);
        };
        window.addEventListener('dragover', allowDrop);
        window.addEventListener('drop', drop);
        return () => {
            window.removeEventListener('dragover', allowDrop);
            window.removeEventListener('drop', drop);
        };
    }, [loadFiles, page, dumps.length]);

    const DumpPage = DUMP_PAGES[page];
    const OtherPage = OTHER_PAGES[page];
    return (
        <div className="flex h-screen flex-col bg-base font-inconsolata text-ink">
            <TitleBar onOpenFile={() => { if (OtherPage) setPage('view'); pickFiles(); }} />
            <div className="flex min-h-0 flex-1">
                <NavRail page={page} onNavigate={leaveTo} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <Notice />
                    {DumpPage && main && page !== 'diff' && <SummaryBar dump={main} />}
                    <div className="flex min-h-0 flex-1">
                        <main className="min-w-0 flex-1">
                            {OtherPage ? <OtherPage onNavigate={setPage} /> : main ? <DumpPage key={main.key} dump={main} /> : <EmptyState onNavigate={setPage} />}
                        </main>
                        {guide.length > 0 && page !== 'guide' ? <GuidePanel /> : lesson && <TutorialPanel dump={main} onNavigate={setPage} />}
                    </div>
                </div>
            </div>
        </div>
    );
}
