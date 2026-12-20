import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Copy, Check, RefreshCw, Trash2 } from 'lucide-react';
import { apiFetch } from '../api.ts';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import type { ExchangeListItem, ExchangeOverviewResponse } from '../types.ts';

interface ManageExchangePageProps {
  overview: ExchangeOverviewResponse | null;
  exchanges: ExchangeListItem[];
  onSelectExchange: (id: string) => void;
  onRefresh: () => Promise<void>;
  onDeleted: (nextExchanges: ExchangeListItem[]) => void;
}

export function ManageExchangePage({
  overview,
  exchanges,
  onSelectExchange,
  onRefresh,
  onDeleted,
}: ManageExchangePageProps) {
  const exchange = overview?.exchange;
  const isOrganizer = overview?.myParticipant.role === 'organizer';

  const [name, setName] = useState(exchange?.name ?? '');
  const [budgetDollars, setBudgetDollars] = useState(String(exchange?.budgetDollars ?? 50));
  const [currency, setCurrency] = useState(exchange?.currency ?? 'USD');
  const [exchangeDate, setExchangeDate] = useState(exchange?.exchangeDate ?? '2026-12-25');
  const [notes, setNotes] = useState(exchange?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (exchange) {
      setName(exchange.name);
      setBudgetDollars(String(exchange.budgetDollars));
      setCurrency(exchange.currency);
      setExchangeDate(exchange.exchangeDate);
      setNotes(exchange.notes);
    }
  }, [exchange?.id, exchange?.name, exchange?.budgetDollars, exchange?.currency, exchange?.exchangeDate, exchange?.notes]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!exchange) return;
    setFeedback(null);
    setSaving(true);
    try {
      await apiFetch(`/api/exchanges/${exchange.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          budgetDollars: Number(budgetDollars),
          currency,
          exchangeDate,
          notes,
        }),
      });
      setFeedback({
        type: 'success',
        message: 'Exchange details saved. Participants are notified if the budget or date changed.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateCode() {
    if (!exchange) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ inviteCode: string }>(
        `/api/exchanges/${exchange.id}/regenerate-code`,
        { method: 'POST' },
      );
      setFeedback({ type: 'success', message: `New invitation code created: ${res.inviteCode}` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to regenerate code.' });
    }
  }

  async function handleCopy() {
    if (!exchange) return;
    try {
      await navigator.clipboard.writeText(exchange.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  async function handleDeleteExchange() {
    if (!exchange) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ exchanges: ExchangeListItem[] }>(
        `/api/exchanges/${exchange.id}`,
        { method: 'DELETE' },
      );
      setConfirmDelete(false);
      onDeleted(res.exchanges);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Could not delete exchange.' });
      setConfirmDelete(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <p className="font-script text-2xl text-gold">Organizer desk</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Manage Exchange</h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Switch between your exchanges, manage invitation codes, or update exchange details.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3.5 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-evergreen-mist border-evergreen/20 text-evergreen'
              : 'bg-cranberry-mist border-cranberry/20 text-cranberry'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {exchanges.length > 0 && (
        <section className="stationery-surface rounded-2xl p-6">
          <h2 className="font-display text-xl font-semibold text-ink pb-3 border-b border-hairline">
            Your exchanges
          </h2>
          <ul className="divide-y divide-hairline">
            {exchanges.map((item) => {
              const selected = exchange?.id === item.id;
              return (
                <li key={item.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{item.name}</p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {item.role === 'organizer' ? 'Organizer' : 'Participant'} · {item.active_count} active · Code {item.invite_code}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectExchange(item.id)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-evergreen text-white'
                        : 'text-ink bg-white border border-hairline hover:bg-beige/40'
                    }`}
                  >
                    {selected ? 'Active' : 'Select'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {exchange && (
        <section className="stationery-surface rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-hairline">
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">Invitation code</h2>
              <p className="mt-1 text-xl font-semibold text-evergreen tracking-widest tabular-nums">
                {exchange.inviteCode}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-evergreen" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              {isOrganizer && (
                <button
                  type="button"
                  onClick={handleRegenerateCode}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Regenerate</span>
                </button>
              )}
            </div>
          </div>

          {isOrganizer ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label htmlFor="mng-name" className="block text-xs font-medium text-ink mb-1">
                  Exchange name
                </label>
                <input
                  id="mng-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="mng-budget" className="block text-xs font-medium text-ink mb-1">
                    Budget
                  </label>
                  <input
                    id="mng-budget"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={budgetDollars}
                    onChange={(e) => setBudgetDollars(e.target.value)}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                  />
                </div>
                <div>
                  <label htmlFor="mng-currency" className="block text-xs font-medium text-ink mb-1">
                    Currency
                  </label>
                  <select
                    id="mng-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                    <option value="AUD">AUD</option>
                    <option value="INR">INR</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="mng-date" className="block text-xs font-medium text-ink mb-1">
                    Exchange date
                  </label>
                  <input
                    id="mng-date"
                    type="date"
                    required
                    value={exchangeDate}
                    onChange={(e) => setExchangeDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="mng-notes" className="block text-xs font-medium text-ink mb-1">
                  Description &amp; notes
                </label>
                <textarea
                  id="mng-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20 resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-cranberry hover:bg-cranberry-mist rounded-lg whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete exchange</span>
                </button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-ink-muted">
              Only the exchange organizer can edit details, regenerate the invitation code, or delete this exchange.
            </p>
          )}
        </section>
      )}

      <ConfirmModal
        open={confirmDelete}
        title="Delete this exchange?"
        description="Permanently removes this exchange, its participants, wishlists, restrictions, and draw history."
        confirmLabel="Delete exchange"
        destructive
        busy={saving}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDeleteExchange}
      />
    </div>
  );
}
