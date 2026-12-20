import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, ArrowRight } from 'lucide-react';
import { apiFetch } from '../api.ts';
import type { ExchangeDetail, ExchangeListItem, UserInfo } from '../types.ts';

interface CreateExchangePageProps {
  user: UserInfo;
  onCreated: (exchange: ExchangeDetail, exchanges: ExchangeListItem[]) => void;
  onGoToDetails: () => void;
}

export function CreateExchangePage({
  user,
  onCreated,
  onGoToDetails,
}: CreateExchangePageProps) {
  const [name, setName] = useState('');
  const [budgetDollars, setBudgetDollars] = useState('50');
  const [currency, setCurrency] = useState('USD');
  const [exchangeDate, setExchangeDate] = useState('2026-12-25');
  const [displayName, setDisplayName] = useState(user.name);
  useEffect(() => {
    setDisplayName(user.name);
  }, [user.id, user.name]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdExchange, setCreatedExchange] = useState<ExchangeDetail | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const numericBudget = Number(budgetDollars);
    if (!Number.isFinite(numericBudget) || numericBudget <= 0) {
      setError('Enter a valid gift budget greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        exchange: ExchangeDetail;
        exchanges: ExchangeListItem[];
      }>('/api/exchanges', {
        method: 'POST',
        body: JSON.stringify({
          name,
          budgetDollars: numericBudget,
          currency,
          exchangeDate,
          displayName: displayName.trim() || user.name,
          notes,
        }),
      });
      setCreatedExchange(res.exchange);
      onCreated(res.exchange, res.exchanges);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exchange.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!createdExchange) return;
    try {
      await navigator.clipboard.writeText(createdExchange.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  if (createdExchange) {
    return (
      <div className="max-w-2xl stationery-surface rounded-2xl p-8 sm:p-10">
        <p className="font-script text-2xl text-gold">Your exchange is ready</p>
        <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-evergreen">
          {createdExchange.name}
        </h1>
        <p className="mt-3 text-sm text-ink-muted leading-relaxed">
          Share this invitation code with friends and family. Each person creates their own account, joins your exchange, and saves a private wishlist.
        </p>

        <div className="mt-6 p-6 bg-ivory border border-hairline rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-ink-muted">Unique invitation code</p>
            <p className="mt-1 text-2xl font-semibold tracking-widest text-evergreen tabular-nums">
              {createdExchange.inviteCode}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 text-evergreen" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy code'}</span>
          </button>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onGoToDetails}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
          >
            <span>Open exchange details</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatedExchange(null);
              setName('');
              setNotes('');
            }}
            className="px-4 py-2.5 text-sm font-medium text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
          >
            Create another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <p className="font-script text-2xl text-cranberry">Bring your favourite people together</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Create an Exchange</h1>
        <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
          Set your exchange name, date, and gift budget. You will receive a unique invitation code to share.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="stationery-surface rounded-2xl p-6 sm:p-8 space-y-5">
        <div>
          <label htmlFor="ex-name" className="block text-xs font-medium text-ink mb-1.5">
            Exchange name
          </label>
          <input
            id="ex-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Christmas Together 2026"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ex-budget" className="block text-xs font-medium text-ink mb-1.5">
              Gift budget
            </label>
            <input
              id="ex-budget"
              type="number"
              min="1"
              step="0.01"
              required
              value={budgetDollars}
              onChange={(e) => setBudgetDollars(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
            />
          </div>

          <div>
            <label htmlFor="ex-currency" className="block text-xs font-medium text-ink mb-1.5">
              Currency
            </label>
            <select
              id="ex-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="CAD">CAD (CA$)</option>
              <option value="AUD">AUD (A$)</option>
              <option value="INR">INR (₹)</option>
            </select>
          </div>

          <div>
            <label htmlFor="ex-date" className="block text-xs font-medium text-ink mb-1.5">
              Exchange date
            </label>
            <input
              id="ex-date"
              type="date"
              required
              value={exchangeDate}
              onChange={(e) => setExchangeDate(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ex-display-name" className="block text-xs font-medium text-ink mb-1.5">
            Your display name in this exchange
          </label>
          <input
            id="ex-display-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
          />
        </div>

        <div>
          <label htmlFor="ex-notes" className="block text-xs font-medium text-ink mb-1.5">
            Description &amp; notes <span className="text-ink-muted font-normal">(optional)</span>
          </label>
          <textarea
            id="ex-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Shipping deadlines, wrapping notes, or when everyone will open gifts..."
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen resize-none"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-cranberry bg-cranberry-mist border border-cranberry/20 rounded-lg px-3.5 py-2.5">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
        >
          {submitting ? 'Creating...' : 'Create exchange & generate code'}
        </button>
      </form>
    </div>
  );
}
