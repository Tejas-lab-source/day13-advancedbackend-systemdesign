import { useCallback, useEffect, useState } from 'react';
import { type Activity, type DemoState, get, type ServiceStatus, type Trace } from './api.ts';
import { FailureDemo } from './FailureDemo.tsx';
import { OrderPanel } from './OrderPanel.tsx';
import { ServiceMap } from './ServiceMap.tsx';
import { TraceTimeline } from './TraceTimeline.tsx';

const startTheme = () =>
  localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export function App() {
  const [theme, setTheme] = useState(startTheme);
  const [connected, setConnected] = useState(false);
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [demo, setDemo] = useState<DemoState>({ name: null, status: 'idle', steps: [] });
  const [traces, setTraces] = useState<Trace[]>([]);
  // null means "always show the newest order", which is what we want during a recording.
  const [pinnedId, setPinnedId] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  const refreshTraces = useCallback(() => {
    get<Trace[]>('/api/traces').then(setTraces, () => {});
  }, []);

  useEffect(() => {
    let seq = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const live = new EventSource('/api/live'); // the browser reconnects by itself
    live.onopen = () => {
      setConnected(true);
      refreshTraces();
    };
    live.onerror = () => setConnected(false);
    live.addEventListener('services', (e) => setServices(JSON.parse(e.data)));
    live.addEventListener('demo', (e) => setDemo(JSON.parse(e.data)));
    live.addEventListener('activity', (e) => {
      seq += 1;
      const newest: Activity = { ...JSON.parse(e.data), seq };
      setActivity((old) => [newest, ...old].slice(0, 40));
      // Several events can arrive together. Reload once for all of them.
      clearTimeout(timer);
      timer = setTimeout(refreshTraces, 80);
    });
    return () => {
      clearTimeout(timer);
      live.close();
    };
  }, [refreshTraces]);

  const selected = traces.find((trace) => trace.correlationId === pinnedId) ?? traces[0];
  const demoRunning = demo.status === 'running';

  return (
    <div className="page">
      <header>
        <div>
          <h1>Event-Driven Order Pipeline</h1>
          <p>Services announce what happened. Others react. Nobody calls each other directly.</p>
        </div>
        <div className="header-right">
          <span className="simulated">Products, payment, shipping and messages are SIMULATED</span>
          <span className={connected ? 'live on' : 'live'}>{connected ? '● Live' : '○ Reconnecting'}</span>
          <button className="quiet" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </header>

      <ServiceMap services={services} activity={activity} locked={demoRunning} />

      <main>
        <OrderPanel
          traces={traces}
          selectedId={selected?.correlationId}
          onSelect={setPinnedId}
          onPlaced={() => setPinnedId(null)}
          locked={demoRunning}
        />
        <FailureDemo demo={demo} onStart={() => setPinnedId(null)} />
        <TraceTimeline trace={selected} />
      </main>
    </div>
  );
}
