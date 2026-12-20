import { useState } from 'react';
import { Search, UserMinus, RotateCcw, Copy, Check, RefreshCw } from 'lucide-react';
import { apiFetch, formatDate } from '../api.ts';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import type { ExchangeOverviewResponse, ParticipantItem } from '../types.ts';

interface ParticipantsPageProps {
  overview: ExchangeOverviewResponse;
  participants: ParticipantItem[];
  onRefresh: () => Promise<void>;
}

const PAGE_SIZE = 25;

export function ParticipantsPage({
  overview,
  participants,
  onRefresh,
}: ParticipantsPageProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'withdrawn'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [targetWithdraw, setTargetWithdraw] = useState<ParticipantItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const isOrganizer = overview.myParticipant.role === 'organizer';
  const filtered = participants.filter((p) => {
    if (filter !== 'all' && p.status !== filter) return false;
    if (search.trim() && !p.displayName.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleParticipants = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const activeTotal = participants.filter((p) => p.status === 'active').length;
  const withdrawnTotal = participants.length - activeTotal;

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(overview.exchange.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  async function confirmWithdraw() {
    if (!targetWithdraw) return;
    setBusyId(targetWithdraw.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        withdrawnName: string;
        redrawAttempted: boolean;
        redrawSucceeded: boolean;
        drawVersion?: number;
        changedCount: number;
        preservedCount: number;
        issue?: { reason: string };
      }>(`/api/exchanges/${overview.exchange.id}/participants/${targetWithdraw.id}/withdraw`, {
        method: 'POST',
      });

      if (!res.redrawAttempted) {
        setFeedback({
          type: 'success',
          message: `${res.withdrawnName} has been marked as withdrawn before the draw.`,
        });
      } else if (res.redrawSucceeded) {
        setFeedback({
          type: 'success',
          message: `${res.withdrawnName} withdrew. Replacement draw #${res.drawVersion} completed cleanly: ${res.changedCount} assignment${res.changedCount === 1 ? '' : 's'} updated and ${res.preservedCount} unchanged. Only affected participants were notified.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: `${res.withdrawnName} was marked withdrawn, but a valid replacement draw could not be generated yet: ${res.issue?.reason ?? 'No valid arrangement exists.'} Your previous valid draw remains preserved.`,
        });
      }

      setTargetWithdraw(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to withdraw participant.',
      });
      setTargetWithdraw(null);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReinstate(p: ParticipantItem) {
    setBusyId(p.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/exchanges/${overview.exchange.id}/participants/${p.id}/reinstate`, {
        method: 'POST',
      });
      setFeedback({
        type: 'success',
        message: `${p.displayName} is active again.${overview.exchange.drawVersion > 0 ? ' Run a safe redraw on the Draw page to include them.' : ''}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to reinstate participant.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-script text-2xl text-gold">The guest list</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Participants</h1>
          <p className="mt-1.5 text-sm text-ink-muted tabular-nums">
            {activeTotal} active · {withdrawnTotal} withdrawn · {participants.length} total
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-muted hover:text-evergreen bg-snow border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap"
            aria-label="Refresh participants list"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-ink bg-snow border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-evergreen" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="tracking-wider font-semibold text-evergreen">{overview.exchange.inviteCode}</span>
            <span>{copied ? 'Copied' : 'Copy invite'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3.5 rounded-xl border text-sm leading-relaxed ${
            feedback.type === 'success'
              ? 'bg-evergreen-mist border-evergreen/20 text-evergreen'
              : 'bg-cranberry-mist border-cranberry/25 text-cranberry'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Find a participant..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-snow border border-hairline rounded-lg text-ink placeholder:text-ink-muted/60 focus:outline-none focus:ring-2 focus:ring-evergreen/20"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-snow border border-hairline rounded-lg w-fit">
          {(['all', 'active', 'withdrawn'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setFilter(tab);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap ${
                filter === tab
                  ? 'bg-evergreen text-white'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="stationery-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-hairline text-xs font-medium text-ink-muted">
                <th className="py-3.5 px-6">Name</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Joined</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {visibleParticipants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-6 text-center text-sm text-ink-muted">
                    No participants match your search.
                  </td>
                </tr>
              ) : (
                visibleParticipants.map((p) => (
                  <tr key={p.id} className="hover:bg-ivory/70 transition-colors">
                    <td className="py-4 px-6 font-medium text-ink">
                      {p.displayName}
                      {p.isMe && <span className="ml-2 text-xs font-normal text-ink-muted">(You)</span>}
                    </td>
                    <td className="py-4 px-4 text-ink-muted capitalize">
                      {p.role === 'organizer' ? 'Organizer' : 'Participant'}
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`text-xs font-medium ${
                          p.status === 'active' ? 'text-evergreen' : 'text-cranberry'
                        }`}
                      >
                        {p.status === 'active' ? 'Participating' : 'Withdrawn'}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                      {formatDate(p.joinedAt)}
                    </td>
                    <td className="py-4 px-6 text-right whitespace-nowrap">
                      {p.status === 'active' && (isOrganizer || p.isMe) && (
                        <button
                          type="button"
                          onClick={() => setTargetWithdraw(p)}
                          disabled={busyId === p.id}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-cranberry hover:underline disabled:opacity-50"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          <span>{p.isMe ? 'Withdraw' : 'Mark withdrawn'}</span>
                        </button>
                      )}
                      {p.status === 'withdrawn' && isOrganizer && (
                        <button
                          type="button"
                          onClick={() => handleReinstate(p)}
                          disabled={busyId === p.id}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-evergreen hover:underline disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reinstate</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-6 py-3.5 border-t border-hairline flex items-center justify-between gap-4 text-xs text-ink-muted">
            <span className="tabular-nums">
              Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-md border border-hairline bg-white text-ink hover:bg-beige/40 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="tabular-nums font-medium text-ink">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-md border border-hairline bg-white text-ink hover:bg-beige/40 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {participants.length === 1 && (
        <p className="text-sm text-ink-muted text-center">
          Share your invitation code (<span className="font-semibold text-evergreen tracking-wider">{overview.exchange.inviteCode}</span>) to invite participants.
        </p>
      )}

      <ConfirmModal
        open={Boolean(targetWithdraw)}
        title={
          targetWithdraw?.isMe
            ? 'Withdraw from this exchange?'
            : `Mark ${targetWithdraw?.displayName ?? ''} as withdrawn?`
        }
        description={
          overview.exchange.drawVersion > 0
            ? "Plans changed? We'll quietly update the draw, keep all your pairing rules intact, and let only the people whose match changes know."
            : 'This removes the participant from the upcoming draw. The organizer can add them back anytime before drawing.'
        }
        confirmLabel="Confirm withdrawal"
        destructive
        busy={Boolean(busyId)}
        onCancel={() => setTargetWithdraw(null)}
        onConfirm={confirmWithdraw}
      />
    </div>
  );
}
