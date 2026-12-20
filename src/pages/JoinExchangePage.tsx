import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatCurrency, formatDate } from '../api.ts';
import type { ExchangeDetail, ExchangeListItem, UserInfo } from '../types.ts';

interface JoinExchangePageProps {
  user: UserInfo;
  onJoined: (exchange: ExchangeDetail, exchanges: ExchangeListItem[]) => void;
  onGoToWishlist: () => void;
}

export function JoinExchangePage({
  user,
  onJoined,
  onGoToWishlist,
}: JoinExchangePageProps) {
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState(user.name);
  useEffect(() => {
    setDisplayName(user.name);
  }, [user.id, user.name]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinedExchange, setJoinedExchange] = useState<ExchangeDetail | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        exchange: ExchangeDetail;
        exchanges: ExchangeListItem[];
      }>('/api/exchanges/join', {
        method: 'POST',
        body: JSON.stringify({
          inviteCode: inviteCode.trim().toUpperCase(),
          displayName: displayName.trim() || user.name,
        }),
      });
      setJoinedExchange(res.exchange);
      onJoined(res.exchange, res.exchanges);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join exchange.');
    } finally {
      setSubmitting(false);
    }
  }

  if (joinedExchange) {
    return (
      <div className="max-w-xl stationery-surface rounded-2xl p-8 sm:p-10">
        <div className="flex items-center gap-2 text-evergreen mb-2">
          <CheckCircle2 className="w-5 h-5" />
          <span className="font-script text-2xl">Welcome to the circle</span>
        </div>
        <h1 className="font-display text-3xl font-semibold text-ink">{joinedExchange.name}</h1>
        <p className="mt-2 text-sm text-ink-muted tabular-nums">
          Budget {formatCurrency(joinedExchange.budgetDollars, joinedExchange.currency)} · Date {formatDate(joinedExchange.exchangeDate)}
        </p>
        <p className="mt-4 text-sm text-ink-muted leading-relaxed">
          A little wish goes a long way. Head to your private wishlist next so your Secret Santa has thoughtful ideas to choose from.
        </p>
        <button
          type="button"
          onClick={onGoToWishlist}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
        >
          <span>Add my wishlist</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <p className="font-script text-2xl text-gold">You&apos;re invited</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Join an Exchange</h1>
        <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
          Enter the unique invitation code shared by your organizer to join their private gift exchange.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="stationery-surface rounded-2xl p-6 sm:p-8 space-y-5">
        <div>
          <label htmlFor="join-code" className="block text-xs font-medium text-ink mb-1.5">
            Invitation code
          </label>
          <input
            id="join-code"
            type="text"
            required
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX"
            className="w-full px-3.5 py-2.5 text-base font-medium uppercase tracking-widest bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/40 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
          />
        </div>

        <div>
          <label htmlFor="join-display" className="block text-xs font-medium text-ink mb-1.5">
            Your display name
          </label>
          <input
            id="join-display"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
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
          {submitting ? 'Joining...' : 'Join exchange'}
        </button>
      </form>
    </div>
  );
}
