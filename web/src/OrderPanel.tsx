import { type FormEvent, useEffect, useState } from 'react';
import { get, type Item, post, type Trace } from './api.ts';
import { outcome } from './timeline.ts';

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const ICON = { good: '✓', bad: '✕', busy: '…' };

export function OrderPanel(props: {
  traces: Trace[];
  selectedId: string | undefined;
  onSelect: (correlationId: string) => void;
  onPlaced: () => void;
  locked: boolean;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [itemId, setItemId] = useState('keyboard');
  const [customer, setCustomer] = useState('Asha');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // Keep asking until the order service answers once. After that we have the list.
  useEffect(() => {
    if (items.length > 0) return;
    const load = () => get<Item[]>('/api/items').then(setItems, () => {});
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [items.length]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const started = performance.now();
    try {
      await post('/api/orders', { customer, itemId, quantity: 1 });
      setMessage({ text: `✓ Order accepted in ${Math.round(performance.now() - started)} ms`, ok: true });
      props.onPlaced();
    } catch (error) {
      setMessage({ text: `✕ ${(error as Error).message}`, ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h3>Place an order</h3>
      <form onSubmit={submit}>
        <label>
          Customer
          <input value={customer} maxLength={40} required onChange={(e) => setCustomer(e.target.value)} />
        </label>
        <label>
          Item
          <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
            {items.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.name}, {rupees(item.pricePaise)}
                {item.note && ` (${item.note})`}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy || props.locked || items.length === 0}>
          Place order
        </button>
        {message && <p className={message.ok ? 'message' : 'message bad'}>{message.text}</p>}
      </form>

      <h3>Latest orders</h3>
      <ul className="orders">
        {props.traces.slice(0, 5).map((trace) => {
          const { text, tone } = outcome(trace);
          return (
            <li key={trace.correlationId}>
              <button
                className={trace.correlationId === props.selectedId ? 'order selected' : 'order'}
                onClick={() => props.onSelect(trace.correlationId)}
              >
                <span>{trace.events[0]?.data.customer ?? trace.correlationId.slice(0, 8)}</span>
                <span className={`tone ${tone}`}>
                  {ICON[tone]} {text}
                </span>
              </button>
            </li>
          );
        })}
        {props.traces.length === 0 && <li className="empty">No orders yet</li>}
      </ul>
    </section>
  );
}
