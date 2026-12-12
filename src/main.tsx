import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { currentLayout, type Layout } from './backend/windows';
import { isDesktop } from './backend/transport';
import { useStore } from './state/store';
import { TriageView } from './views/TriageView';
import { StripView } from './views/StripView';
import { TaskMenuHost } from './components/TaskMenu';
import './styles/quickadd.css';
import './styles/app.css';

function App() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const start = useStore((s) => s.start);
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
      {layout === 'strip' ? <StripView /> : <TriageView />}
      <TaskMenuHost />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
