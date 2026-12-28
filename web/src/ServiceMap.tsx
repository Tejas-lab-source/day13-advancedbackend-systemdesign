import { useState } from 'react';
import { type Activity, post, type ServiceStatus } from './api.ts';

const STATE_TEXT = { up: '● Running', starting: '◐ Starting', down: '■ Stopped' };

/** The broker as a bar on top, and every service hanging from it. Services never touch each other. */
export function ServiceMap(props: { services: ServiceStatus[]; activity: Activity[]; locked: boolean }) {
  const published = props.activity.filter((a) => a.kind === 'published').slice(0, 5);
  return (
    <section className="map">
      <div className="bus">
        <strong>RabbitMQ</strong>
        <span className="bus-hint">{published.length ? 'newest event first' : 'waiting for the first event'}</span>
        {published.map((event) => (
          <span key={event.id} className="pill">
            {event.eventType}
          </span>
        ))}
      </div>
      <div className="cards">
        {props.services.map((service) => (
          <ServiceCard key={service.name} service={service} activity={props.activity} locked={props.locked} />
        ))}
      </div>
    </section>
  );
}

function ServiceCard({ service, activity, locked }: { service: ServiceStatus; activity: Activity[]; locked: boolean }) {
  const [error, setError] = useState('');
  const mine = activity.filter((a) => a.service === service.name);
  const heard = mine.find((a) => a.kind === 'handled' || a.kind === 'duplicate');
  const said = mine.find((a) => a.kind === 'published');
  const newest = mine[0];
  const waiting = service.queueWaiting ?? 0;
  const action = service.state === 'down' ? 'start' : 'stop';

  const flip = () => {
    setError('');
    post(`/api/services/${service.name}/${action}`).catch((e: Error) => setError(e.message));
  };

  return (
    <article className={`card ${service.state}`}>
      {/* A new key restarts the flash animation each time something happens. */}
      {newest && <i key={`${newest.kind}${newest.id}`} className="flash" />}
      <div className="card-top">
        <h2>{service.name}</h2>
        <button className="quiet small" disabled={locked} onClick={flip} aria-label={`${action} ${service.name}`}>
          {action === 'start' ? 'Start' : 'Stop'}
        </button>
      </div>
      <div className={`state ${service.state}`}>{STATE_TEXT[service.state]}</div>
      <div className="numbers">
        <div className={waiting > 0 ? 'number waiting' : 'number'}>
          <b>{service.queueWaiting ?? '–'}</b>
          <span>Waiting in queue</span>
        </div>
        {service.stats.map((stat) => (
          <div className="number" key={stat.label}>
            <b>{stat.value}</b>
            <span>{stat.label}</span>
          </div>
        ))}
      </div>
      <dl>
        <dt>Heard</dt>
        <dd>{heard ? `${heard.eventType}${heard.kind === 'duplicate' ? ' (duplicate, skipped)' : ''}` : '–'}</dd>
        <dt>Announced</dt>
        <dd>{said?.eventType ?? '–'}</dd>
      </dl>
      {service.duplicatesSkipped > 0 && <p className="note">Duplicates skipped: {service.duplicatesSkipped}</p>}
      {service.deadLetters > 0 && <p className="note bad">▲ Dead letters: {service.deadLetters}</p>}
      {error && <p className="note bad">▲ {error}</p>}
    </article>
  );
}
