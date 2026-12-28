import { useState } from 'react';
import { post, type Trace } from './api.ts';
import { type Bar, buildTimeline } from './timeline.ts';

const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const clock = (time: string) => {
  const date = new Date(time);
  return `${date.toLocaleTimeString('en-GB')}.${String(date.getMilliseconds()).padStart(3, '0')}`;
};

export function TraceTimeline({ trace }: { trace: Trace | undefined }) {
  const [hovered, setHovered] = useState<Bar | null>(null);
  const [error, setError] = useState('');

  if (!trace) {
    return (
      <section className="panel">
        <h3>Trace timeline</h3>
        <p className="empty">Place an order to see its journey here.</p>
      </section>
    );
  }

  const { rows, totalMs } = buildTimeline(trace);
  const percent = (ms: number) => `${(ms / totalMs) * 100}%`;
  const resend = () => {
    setError('');
    post(`/api/events/${trace.events[0]?.eventId}/resend`).catch((e: Error) => setError(e.message));
  };

  return (
    <section className="panel">
      <div className="trace-head">
        <h3>Trace timeline</h3>
        <span className="corr">
          Correlation ID <code>{trace.correlationId.slice(0, 8)}</code>
        </span>
        {rows.length > 0 && <b className="total">{seconds(totalMs)} in total</b>}
        {trace.events.length > 0 && (
          <button className="quiet small" onClick={resend}>
            Send {trace.events[0]!.type} again
          </button>
        )}
      </div>
      {error && <p className="message bad">✕ {error}</p>}

      {rows.length === 0 ? (
        <p className="big-empty">
          The order is saved.
          <br />
          <b>0 events sent so far.</b>
        </p>
      ) : (
        <>
          <div className="legend">
            <span><i className="work" /> Working</span>
            <span><i className="queue" /> Waiting in queue</span>
            <span><i className="outbox" /> Waiting in outbox</span>
            <span className="hover-text">{hovered && `${hovered.label}: ${seconds(hovered.endMs - hovered.startMs)}`}</span>
          </div>
          <div className="gantt">
            {rows.map((row) => (
              <div className="gantt-row" key={row.service}>
                <span className="gantt-name">{row.service}</span>
                <div className="gantt-track">
                  {row.bars.map((bar) => (
                    <i
                      key={`${bar.kind}${bar.label}`}
                      className={bar.kind}
                      title={`${bar.label}: ${seconds(bar.endMs - bar.startMs)}`}
                      style={{ left: percent(bar.startMs), width: percent(bar.endMs - bar.startMs) }}
                      onMouseEnter={() => setHovered(bar)}
                      onMouseLeave={() => setHovered(null)}
                    />
                  ))}
                </div>
              </div>
            ))}
            <div className="gantt-axis">
              <span>order saved</span>
              <span>{seconds(totalMs / 2)}</span>
              <span>{seconds(totalMs)}</span>
            </div>
          </div>
          <table>
            <thead>
              <tr><th>Sent at</th><th>Event</th><th>Announced by</th><th>Handled by</th></tr>
            </thead>
            <tbody>
              {trace.events.map((event) => (
                <tr key={event.eventId}>
                  <td>{clock(event.publishedAt)}</td>
                  <td><b>{event.type}</b> <small>v{event.version}</small></td>
                  <td>{event.producer}</td>
                  <td>
                    {trace.work
                      .filter((work) => work.eventId === event.eventId && work.outcome === 'handled')
                      .map((work) => work.service)
                      .join(', ') || '…'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
