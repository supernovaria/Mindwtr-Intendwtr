import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { currentLayout, type Layout } from './backend/windows';
import { isDesktop } from './backend/transport';
import { useStore } from './state/store';
import { TriageView } from './views/TriageView';
import { StripView } from './views/StripView';
import { ReviewView } from './views/ReviewView';
import { IckView } from './views/IckView';
import { WayPrompt } from './components/WayPrompt';
import { FloodHost } from './components/ick/Goop';
import { CheerHost } from './components/ick/Cheer';
import { ConnectCalendar } from './components/ConnectCalendar';
import { useOverlay } from './state/overlay';
import { PlacePickerHost } from './components/PlacePicker';
import { TaskMenuHost } from './components/TaskMenu';
import { UndoKeys } from './components/UndoKeys';
import { useSettings } from './state/settings';
import './styles/quickadd.css';
import './styles/app.css';
import './styles/review.css';
import './styles/ick.css';

/** Triage, and what can lie over it: the review, the ick view, "What's in the way?". */
function TriageWindow() {
  const overlay = useOverlay((s) => s.overlay);
  const asked = useStore((s) => s.tasks.find((t) => t.id === s.asking));
  return (
    <>
      <div className="under" inert={Boolean(overlay || asked)}>
        <TriageView />
      </div>
      {!overlay && asked && <WayPrompt key={asked.id} task={asked} />}
      {overlay?.kind === 'review' && <ReviewView key="review" date={overlay.date} />}
      {overlay?.kind === 'ick' && <IckView key={overlay.taskId} taskId={overlay.taskId} />}
      {overlay?.kind === 'calendar' && <ConnectCalendar />}
      <PlacePickerHost />
      <FloodHost />
      <CheerHost />
    </>
  );
}

function App() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const start = useStore((s) => s.start);
  // Times everywhere are formatted from this setting: redraw when it changes.
  useSettings((s) => s.clock);
  useEffect(() => {
    void currentLayout().then((l) => {
      setLayout(l);
      document.documentElement.classList.add(`layout-${l}`);
      if (!isDesktop) document.documentElement.classList.add('web');
    });
  }, []);
  useEffect(() => start(), [start]);
  if (!layout) return null;
  return (
    <>
      {layout === 'strip' ? <StripView /> : <TriageWindow />}
      <TaskMenuHost />
      <UndoKeys />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
