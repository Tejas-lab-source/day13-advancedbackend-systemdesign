import { useState } from 'react';
import { type DemoState, post } from './api.ts';

const ICON = { running: '…', done: '✓', failed: '✕' };
const TITLES = { 'catch-up': 'Notifications down, then catch up', crash: 'Crash between save and send' };

export function FailureDemo({ demo, onStart }: { demo: DemoState; onStart: () => void }) {
  const [error, setError] = useState('');
  const running = demo.status === 'running';

  const start = (name: 'catch-up' | 'crash') => {
    setError('');
    onStart();
    post(`/api/demo/${name}`).catch((e: Error) => setError(e.message));
  };

  return (
    <section className="panel">
      <h3>Failure demo</h3>
      <div className="demo-buttons">
        <button className="primary" disabled={running} onClick={() => start('catch-up')}>
          1. Stop notifications
        </button>
        <button className="primary" disabled={running} onClick={() => start('crash')}>
          2. Crash order service
        </button>
      </div>
      {error && <p className="message bad">✕ {error}</p>}
      {demo.name ? (
        <p className="demo-title">{TITLES[demo.name]}</p>
      ) : (
        <p className="empty">These buttons stop and kill real containers.</p>
      )}
      <ol className="steps">
        {demo.steps.map((step) => (
          <li key={step.title} className={step.status}>
            <i>{ICON[step.status]}</i>
            <div>
              <b>{step.title}</b>
              {step.detail && <span>{step.detail}</span>}
            </div>
          </li>
        ))}
      </ol>
      {demo.status === 'passed' && <p className="result good">✓ PASSED: no event was lost</p>}
      {demo.status === 'failed' && <p className="result bad">✕ FAILED: see the last step</p>}
    </section>
  );
}
