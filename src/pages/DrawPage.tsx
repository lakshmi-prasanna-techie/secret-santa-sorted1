import { useState } from 'react';
import {
  Shuffle,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Lock,
  ArrowRight,
} from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../api.ts';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import type {
  DrawStatusResponse,
  ExchangeOverviewResponse,
  PageId,
} from '../types.ts';

interface DrawPageProps {
  overview: ExchangeOverviewResponse;
  drawStatus: DrawStatusResponse | null;
  onRefresh: () => Promise<void>;
  onNavigate: (page: PageId) => void;
}

export function DrawPage({
  overview,
  drawStatus,
  onRefresh,
  onNavigate,
}: DrawPageProps) {
  const isOrganizer = overview.myParticipant.role === 'organizer';
  const [busy, setBusy] = useState(false);
  const [confirmRedrawOpen, setConfirmRedrawOpen] = useState(false);
  const [confirmFreshOpen, setConfirmFreshOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  async function handleRunFreshDraw(forceFresh = false) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        drawVersion: number;
        participantCount: number;
        message: string;
      }>(`/api/exchanges/${overview.exchange.id}/draw`, {
        method: 'POST',
        body: JSON.stringify({ forceFresh }),
      });
      setFeedback({ type: 'success', message: res.message });
      setConfirmFreshOpen(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to generate draw.',
      });
      setConfirmFreshOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleSafeRedraw() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        drawVersion: number;
        changedCount: number;
        preservedCount: number;
      }>(`/api/exchanges/${overview.exchange.id}/redraw`, {
        method: 'POST',
      });
      setFeedback({
        type: 'success',
        message: `Safe redraw #${res.drawVersion} completed. ${res.changedCount} assignment${res.changedCount === 1 ? '' : 's'} updated and ${res.preservedCount} unchanged. Only updated participants were notified.`,
      });
      setConfirmRedrawOpen(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to recalculate assignments.',
      });
      setConfirmRedrawOpen(false);
    } finally {
      setBusy(false);
    }
  }

  const feasible = drawStatus?.feasibility.feasible ?? overview.feasibility.feasible;
  const failure = drawStatus?.feasibility.failure ?? overview.feasibility.failure;
  const drawVersion = drawStatus?.drawVersion ?? overview.exchange.drawVersion;
  const status = drawStatus?.status ?? overview.exchange.status;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-script text-2xl text-cranberry">Let the merry matching begin</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Secret Santa Draw</h1>
          <p className="mt-1.5 text-sm text-ink-muted max-w-2xl leading-relaxed">
            When everyone is ready, draw names with one click. Nobody sees anyone else&apos;s match — not even the organizer.
          </p>
        </div>

        {drawVersion > 0 && overview.myParticipant.status === 'active' && (
          <button
            type="button"
            onClick={() => onNavigate('assignment')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-cranberry hover:bg-cranberry-deep rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <span>Open my assignment</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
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

      <div className="stationery-surface rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-6 border-b border-hairline">
          <div>
            <p className="text-xs text-ink-muted">Active participants</p>
            <p className="mt-1 font-display text-3xl font-semibold text-ink tabular-nums">
              {drawStatus?.activeParticipantCount ?? overview.stats.activeParticipants}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">My exclusions</p>
            <p className="mt-1 font-display text-3xl font-semibold text-ink tabular-nums">
              {drawStatus?.restrictionCount ?? overview.stats.restrictionCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Current draw</p>
            <p className="mt-1 font-display text-3xl font-semibold text-ink tabular-nums">
              {drawVersion > 0 ? `#${drawVersion}` : 'Not yet'}
            </p>
          </div>
        </div>

        <div
          className={`p-4 rounded-xl border flex items-start gap-3 ${
            status === 'needs_attention' || !feasible
              ? 'bg-cranberry-mist border-cranberry/25'
              : 'bg-evergreen-mist border-evergreen/20'
          }`}
        >
          {feasible && status !== 'needs_attention' ? (
            <CheckCircle2 className="w-5 h-5 text-evergreen shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-cranberry shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p
              className={`text-sm font-semibold ${
                feasible && status !== 'needs_attention' ? 'text-evergreen' : 'text-cranberry'
              }`}
            >
              {status === 'needs_attention'
                ? 'Exchange needs a safe redraw'
                : feasible
                  ? 'Ready — everyone can be matched cleanly'
                  : 'A valid draw is not possible right now'}
            </p>
            {status === 'needs_attention' && drawStatus?.lastIssueReason && (
              <p className="mt-1 text-sm text-ink leading-relaxed">{drawStatus.lastIssueReason}</p>
            )}
            {!feasible && failure && (
              <p className="mt-1.5 text-sm text-ink leading-relaxed">
                A valid Secret Santa match cannot be created with the current participants and exclusions. Don&apos;t worry, no assignments have been made yet. You can invite more participants or ask members to review their exclusions. Once the conditions allow a valid match, try the draw again!
              </p>
            )}
            {feasible && status !== 'needs_attention' && (
              <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                Everyone gives and receives once, nobody draws themselves, and all private exclusions are quietly respected.
              </p>
            )}
          </div>
        </div>

        {isOrganizer ? (
          <div className="flex flex-wrap items-center gap-3">
            {drawVersion === 0 ? (
              <button
                type="button"
                onClick={() => void handleRunFreshDraw(false)}
                disabled={busy || !feasible}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Shuffle className="w-4 h-4" />
                <span>{busy ? 'Drawing names...' : 'Generate Secret Santa draw'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmRedrawOpen(true)}
                  disabled={busy || !feasible}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{busy ? 'Recalculating...' : 'Run safe minimal-change redraw'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmFreshOpen(true)}
                  disabled={busy || !feasible}
                  className="px-4 py-2.5 text-sm font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Start fresh draw
                </button>
              </>
            )}

            {!feasible && (
              <button
                type="button"
                onClick={() => onNavigate('restrictions')}
                className="px-4 py-2.5 text-sm font-medium text-cranberry hover:bg-cranberry-mist rounded-lg transition-colors whitespace-nowrap"
              >
                Review my exclusions
              </button>
            )}
          </div>
        ) : (
          <p className="text-xs text-ink-muted flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-evergreen shrink-0" />
            <span>Only the organizer can start the draw or trigger a safe redraw.</span>
          </p>
        )}
      </div>

      {/* Aggregate history */}
      <div className="stationery-surface rounded-2xl p-6">
        <div className="flex items-center justify-between pb-4 border-b border-hairline">
          <h2 className="font-display text-xl font-semibold text-ink">Exchange activity</h2>
          <span className="text-xs text-ink-muted">No pairings exposed</span>
        </div>

        {!drawStatus || drawStatus.events.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-muted">No activity recorded yet.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {drawStatus.events.map((ev) => (
              <li key={ev.id} className="py-3.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                <p className="text-sm text-ink">{ev.summary}</p>
                <span className="text-xs tabular-nums text-ink-muted whitespace-nowrap shrink-0">
                  {formatRelativeTime(ev.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmModal
        open={confirmRedrawOpen}
        title="Run a safe minimal-change redraw?"
        description="Preserves as many valid existing assignments as possible while updating gaps after withdrawals or rule changes. Only participants whose own assignment changes receive a notification."
        confirmLabel="Run safe redraw"
        busy={busy}
        onCancel={() => setConfirmRedrawOpen(false)}
        onConfirm={handleSafeRedraw}
      />

      <ConfirmModal
        open={confirmFreshOpen}
        title="Generate a brand-new draw?"
        description="This replaces the current assignments with a freshly shuffled valid draw for all active participants. Everyone will be notified to check their updated match."
        confirmLabel="Start fresh draw"
        destructive
        busy={busy}
        onCancel={() => setConfirmFreshOpen(false)}
        onConfirm={() => void handleRunFreshDraw(true)}
      />
    </div>
  );
}
