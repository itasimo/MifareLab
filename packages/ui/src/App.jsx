import { useCallback, useEffect, useState } from 'react';
import EmptyState from './components/EmptyState';
import GuidePanel from './components/GuidePanel';
import Menu, { LearnTabs } from './components/Menu';
import Notice from './components/Notice';
import SummaryBar from './components/SummaryBar';
import TitleBar from './components/TitleBar';
import Tour from './components/Tour';
import TutorialPanel from './components/TutorialPanel';
import Welcome from './components/Welcome';
import { DEMOS, demoFiles } from './demo';
import { isLearning } from './guide';
import { LANGUAGES } from './lang';
import Access from './pages/Access';
import Analyze from './pages/Analyze';
import Audit from './pages/Audit';
import Content from './pages/Content';
import Create from './pages/Create';
import Demos from './pages/Demos';
import Diff from './pages/Diff';
import Guide from './pages/Guide';
import Project from './pages/Project';
import Reader from './pages/Reader';
import Scripts from './pages/Scripts';
import Settings from './pages/Settings';
import Simulate from './pages/Simulate';
import Structure from './pages/Structure';
import Tutorial from './pages/Tutorial';
import View from './pages/View';
import { readFiles } from './platform/web';
import { useApp } from './state/useApp';
import { useBack } from './state/useBack';
import { useLow, usePhone } from './state/usePhone';

const DUMP_PAGES = { view: View, analyze: Analyze, content: Content, diff: Diff, structure: Structure, audit: Audit, simulate: Simulate };
/**
 * A link that ends in `?demo` opens an example at once, for those who come from a post and want to see the app before
 * setting it up. `?demo=<id>` picks the example, and `&page=<page>` the page of the file where it opens. Read once, then taken off the address.
 */
function takeDemoLink() {
    const query = new URLSearchParams(window.location.search);
    if (!query.has('demo')) return null;
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    const chosen = DEMOS.find(({ id }) => id === query.get('demo'));
    const demo = chosen ?? DEMOS.find(({ id }) => id === 'transit');
    const page = query.get('page');
    return { demo, page: Object.hasOwn(DUMP_PAGES, page) ? page : chosen ? demo.page : 'structure' };
}
let demoLink = takeDemoLink();

const OTHER_PAGES = { access: Access, create: Create, scripts: Scripts, demos: Demos, guide: Guide, project: Project, reader: Reader, settings: Settings, tutorial: Tutorial };

/** Window layout and page switching. */
export default function App() {
    const { dumps, loadFiles, pickFiles, guide, tutorial, closeTutorial, closeGuide, settings, updateSettings, goal, exportDump, undoEdit, redoEdit, tour, startTour, endTour } = useApp();
    const [{ page: ownPage, at }, setPlace] = useState({ page: demoLink?.page ?? settings.startPage });
    useEffect(() => {
        if (!demoLink) return;
        const { demo } = demoLink;
        demoLink = null;
        // The first choices are skipped: the language of the browser, the rest as they come. No lesson covers the example.
        if (!settings.welcomed) {
            const lang = navigator.language?.slice(0, 2);
            updateSettings({ welcomed: true, ...(Object.hasOwn(LANGUAGES, lang) && { lang }) });
        }
        loadFiles(demoFiles(demo), false, false, []);
    }, [settings.welcomed, updateSettings, loadFiles]);
    const [phone, low] = [usePhone(), useLow()];
    /** `at` is a byte the next page should show. */
    const setPage = (next, byte) => setPlace({ page: next, at: byte });
    const [main] = dumps;
    // Something outside the pages, such as a message, asked for one of them.
    useEffect(() => { if (goal) setPlace({ page: goal.page }); }, [goal]);
    useEffect(() => {
        const press = (event) => {
            const key = event.key.toLowerCase();
            if (!(event.ctrlKey || event.metaKey) || event.altKey || !['s', 'z', 'y'].includes(key)) return;
            // Text being written has its own undo.
            if (key !== 's' && event.target.closest?.('textarea, select, input:not([type=checkbox], [type=radio])')) return;
            event.preventDefault();
            if (!main || tour) return;
            if (key === 's') exportDump(main);
            else if (key === 'y' || event.shiftKey) redoEdit(main);
            else undoEdit(main);
        };
        window.addEventListener('keydown', press);
        return () => window.removeEventListener('keydown', press);
    }, [main, tour, exportDump, undoEdit, redoEdit]);
    // A lesson points at bytes, so it always runs beside the hex view; then the page opened before comes back.
    const lesson = tutorial && main;
    const page = tour ? tour.step.page : lesson ? 'view' : ownPage;
    const leaveTour = useCallback(() => {
        endTour();
        setPlace({ page: 'view' });
    }, [endTour]);
    const leaveTo = (next, byte) => {
        closeTutorial();
        setPage(next, byte);
    };

    useEffect(() => {
        const allowDrop = (event) => event.preventDefault();
        const drop = async (event) => {
            event.preventDefault();
            if (tour || !settings.welcomed) return;
            const files = await readFiles(event.dataTransfer.files);
            loadFiles(files, page === 'diff' && dumps.length > 0);
        };
        window.addEventListener('dragover', allowDrop);
        window.addEventListener('drop', drop);
        return () => {
            window.removeEventListener('dragover', allowDrop);
            window.removeEventListener('drop', drop);
        };
    }, [loadFiles, page, dumps.length, tour, settings.welcomed]);

    const home = settings.startPage;
    useBack(tour ? leaveTour : guide.length ? closeGuide : lesson ? closeTutorial : settings.welcomed && page !== home ? () => setPage(home) : null);

    if (!settings.welcomed) {
        return (
            <div className="flex h-screen flex-col bg-base font-inconsolata text-ink">
                <TitleBar />
                <Notice />
                <Welcome onTour={startTour} />
            </div>
        );
    }
    const DumpPage = DUMP_PAGES[page];
    const OtherPage = OTHER_PAGES[page];
    return (
        <div className="flex h-screen flex-col bg-base font-inconsolata text-ink">
            <TitleBar page={page} onOpenFile={() => { if (OtherPage) setPage(settings.startPage); pickFiles(); }} />
            <div className={`flex min-h-0 flex-1 ${phone || (settings.layout === 'tabs' && !low) ? 'flex-col' : ''}`} inert={Boolean(tour)}>
                <Menu page={page} onNavigate={leaveTo} />
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {isLearning(page) && <LearnTabs page={page} onNavigate={leaveTo} />}
                    {DumpPage && main && page !== 'diff' && <SummaryBar dump={main} />}
                    <div className="@container/window flex min-h-0 flex-1 max-phone:flex-col">
                        <main className="min-h-0 min-w-0 flex-1">
                            {OtherPage ? <OtherPage at={at} onNavigate={leaveTo} /> : main ? <DumpPage key={main.key} dump={main} at={at} onNavigate={leaveTo} /> : <EmptyState onNavigate={setPage} />}
                        </main>
                        {guide.length > 0 && page !== 'guide' ? <GuidePanel /> : lesson && <TutorialPanel dump={main} onNavigate={setPage} />}
                    </div>
                </div>
            </div>
            <Notice />
            {tour && <Tour onEnd={leaveTour} />}
        </div>
    );
}
