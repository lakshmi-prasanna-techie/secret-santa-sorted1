import { useState } from 'react';
import type { FormEvent } from 'react';
import { Lock, Trash2, AlertTriangle, Search, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api.ts';
import type {
  ExchangeOverviewResponse,
  FeasibilitySummary,
  ParticipantItem,
  RestrictionItem,
} from '../types.ts';

interface RestrictionsPageProps {
  overview: ExchangeOverviewResponse;
  participants: ParticipantItem[];
  restrictions: RestrictionItem[];
  feasibility: FeasibilitySummary;
  onRefresh: () => Promise<void>;
}

export function RestrictionsPage({
  overview,
  participants,
  restrictions,
  feasibility,
  onRefresh,
}: RestrictionsPageProps) {
  const myId = overview.myParticipant.id;
  const otherActivePeople = participants.filter(
    (p) => p.status === 'active' && p.id !== myId && !p.isMe,
  );
  const excludedIds = new Set(restrictions.map((r) => r.receiverParticipantId));
  const eligiblePeople = otherActivePeople.filter((p) => !excludedIds.has(p.id));

  const [selectedPersonId, setSelectedPersonId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const MAX_EXCLUSIONS = 1;
  const limitReached = restrictions.length >= MAX_EXCLUSIONS;

  const filteredEligible = searchQuery.trim()
    ? eligiblePeople.filter((p) => p.displayName.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : eligiblePeople;

  const effectiveSelectedId =
    !limitReached && filteredEligible.some((p) => p.id === selectedPersonId)
      ? selectedPersonId
      : '';

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (limitReached) {
      setError('You can exclude up to 1 person. Remove your current exclusion to pick someone else.');
      return;
    }

    if (!effectiveSelectedId) {
      setError('Choose a person to add to your list.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ feasibility: FeasibilitySummary }>(
        `/api/exchanges/${overview.exchange.id}/restrictions`,
        {
          method: 'POST',
          body: JSON.stringify({
            receiverParticipantId: effectiveSelectedId,
          }),
        },
      );
      setSelectedPersonId('');
      setSearchQuery('');
      setSuccess(
        res.feasibility.feasible
          ? 'Saved to your private list.'
          : 'Saved. Right now a valid draw is not possible — you may want to remove an exclusion or invite another person.',
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save exclusion.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(id: string) {
    setError(null);
    setSuccess(null);
    setRemovingId(id);
    try {
      await apiFetch(`/api/exchanges/${overview.exchange.id}/restrictions/${id}`, {
        method: 'DELETE',
      });
      setSuccess('Removed from your private list.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove exclusion.');
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-script text-2xl text-gold">Private preferences</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">
            People I don&apos;t want to draw
          </h1>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-ink-muted">
            <Lock className="w-3.5 h-3.5 text-evergreen shrink-0" />
            <span>Only you can see this list.</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-muted hover:text-evergreen bg-snow border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          aria-label="Refresh participants list"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {!feasibility.feasible && participants.filter((p) => p.status === 'active').length >= 2 && (
        <div className="px-4 py-3.5 rounded-xl border bg-cranberry-mist border-cranberry/25 text-cranberry flex items-start gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-ink leading-relaxed">
            {feasibility.failure?.reason ??
              'A valid draw is not possible right now. Removing an exclusion or inviting another person can help.'}
          </p>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="text-sm text-cranberry bg-cranberry-mist border border-cranberry/20 rounded-xl px-4 py-3"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          role="status"
          className="text-sm text-evergreen bg-evergreen-mist border border-evergreen/20 rounded-xl px-4 py-3"
        >
          {success}
        </p>
      )}

      <form onSubmit={handleAdd} className="stationery-surface rounded-2xl p-6 space-y-4">
        <label htmlFor="exclude-person" className="block text-sm font-medium text-ink">
          Choose someone you prefer not to draw
        </label>
        {eligiblePeople.length > 6 && !limitReached && (
          <div className="relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search participants..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/60 focus:outline-none focus:ring-2 focus:ring-evergreen/20"
            />
          </div>
        )}
        <div className="flex flex-col sm:flex-row gap-3">
          <select
            id="exclude-person"
            value={effectiveSelectedId}
            onChange={(e) => setSelectedPersonId(e.target.value)}
            disabled={limitReached || filteredEligible.length === 0}
            className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink disabled:bg-beige/40 disabled:text-ink-muted disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-evergreen/20"
          >
            <option value="">
              {limitReached
                ? 'Exclusion limit reached'
                : filteredEligible.length === 0
                  ? otherActivePeople.length === 0
                    ? 'Waiting for other participants to join this exchange'
                    : eligiblePeople.length === 0
                      ? 'You have already added all other participants'
                      : 'No matching participants'
                  : 'Select a participant...'}
            </option>
            {filteredEligible.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={limitReached || submitting || !effectiveSelectedId}
            className="px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? 'Adding...' : 'Add exclusion'}
          </button>
        </div>
        {limitReached && (
          <p className="text-xs text-ink-muted">
            You can exclude up to 1 person. Remove your current exclusion to pick someone else.
          </p>
        )}
      </form>

      <div className="stationery-surface rounded-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-hairline">
          <h2 className="font-display text-xl font-semibold text-ink">Your exclusions</h2>
          <span className="text-xs tabular-nums text-ink-muted">
            {restrictions.length} / {MAX_EXCLUSIONS}
          </span>
        </div>

        {restrictions.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">
            You haven&apos;t added anyone yet.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {restrictions.map((r) => (
              <li key={r.id} className="py-3.5 flex items-center justify-between gap-4">
                <span className="text-sm font-medium text-ink">{r.receiverName}</span>
                <button
                  type="button"
                  onClick={() => void handleRemove(r.id)}
                  disabled={removingId === r.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cranberry hover:bg-cranberry-mist rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  aria-label={`Remove ${r.receiverName}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{removingId === r.id ? 'Removing...' : 'Remove'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
