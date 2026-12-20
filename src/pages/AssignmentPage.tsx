import { useState } from 'react';
import { Eye, EyeOff, Lock, ExternalLink, AlertTriangle } from 'lucide-react';
import { formatCurrency, formatDate } from '../api.ts';
import type { AssignmentResponse } from '../types.ts';

interface AssignmentPageProps {
  assignment: AssignmentResponse | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const ENVELOPE_IMAGE = '/src/assets/images/gift_reveal_envelope_1797747110340.jpg';

export function AssignmentPage({
  assignment,
  loading,
  onRefresh,
}: AssignmentPageProps) {
  const [revealed, setRevealed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  if (loading && !assignment) {
    return (
      <div className="max-w-2xl stationery-surface rounded-2xl p-10 text-center text-sm text-ink-muted">
        Checking your sealed envelope...
      </div>
    );
  }

  if (!assignment || !assignment.ready) {
    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <p className="font-script text-2xl text-gold">Every name has a little secret</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">My Assignment</h1>
          <p className="mt-1.5 text-sm text-ink-muted flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-evergreen shrink-0" />
            <span>Strictly private to your account.</span>
          </p>
        </div>

        <div className="stationery-surface rounded-2xl p-10 text-center">
          <div className="max-w-xs mx-auto rounded-xl overflow-hidden border border-hairline mb-6">
            {!imgFailed ? (
              <img
                src={ENVELOPE_IMAGE}
                alt="Wax-sealed white envelope with a sprig of pine"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-44 object-cover"
              />
            ) : (
              <div className="w-full h-44 bg-gradient-to-br from-ivory to-beige" />
            )}
          </div>
          <h2 className="font-display text-2xl font-semibold text-ink">
            {assignment?.reason === 'withdrawn'
              ? 'You have withdrawn from this exchange'
              : assignment?.reason === 'pending_redraw'
                ? 'Awaiting safe redraw'
                : 'No match has been drawn yet'}
          </h2>
          <p className="mt-2 text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
            {assignment?.message ?? 'Once the organizer initiates the draw, your private recipient will wait inside this sealed envelope.'}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-6 px-4 py-2 text-sm font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg transition-colors"
          >
            Check again
          </button>
        </div>
      </div>
    );
  }

  const recipient = assignment.recipient!;
  const summary = assignment.exchangeSummary!;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-script text-2xl text-cranberry">Your Christmas mission awaits</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">My Assignment</h1>
          <p className="mt-1.5 text-sm text-ink-muted flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-evergreen shrink-0" />
            <span>Private to your account · Draw #{assignment.drawVersion}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRevealed((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-ink bg-snow border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          {revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          <span>{revealed ? 'Seal again' : 'Reveal match'}</span>
        </button>
      </div>

      {assignment.updatedByRedraw && (
        <div className="px-4 py-3.5 rounded-xl bg-gold-mist border border-gold/30 text-sm text-ink">
          <span className="font-semibold text-gold">Updated after a redraw:</span>{' '}
          Your pairing changed following an update to the exchange. Please check your current recipient before purchasing your gift.
        </div>
      )}

      {assignment.needsAttention && (
        <div className="px-4 py-3.5 rounded-xl bg-cranberry-mist border border-cranberry/25 text-sm text-cranberry flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            The organizer is reviewing a restriction change before updating this draw. Check back before purchasing if needed.
          </span>
        </div>
      )}

      {!revealed ? (
        <div className="stationery-surface rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div className="md:col-span-6 bg-beige relative min-h-[270px]">
            {!imgFailed ? (
              <img
                src={ENVELOPE_IMAGE}
                alt="Sealed ivory holiday envelope with a crimson wax seal and fresh pine sprig"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-ivory to-cranberry-mist" />
            )}
          </div>
          <div className="md:col-span-6 p-8 sm:p-10 flex flex-col justify-center">
            <p className="font-script text-2xl text-gold">Your Christmas mission is ready!</p>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-evergreen text-balance">
              Break the seal when you&apos;re alone.
            </h2>
            <p className="mt-3 text-sm text-ink-muted leading-relaxed">
              Only you can open this envelope. Nobody else — not even the organizer — sees who you are buying for.
            </p>
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="mt-6 w-fit inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-cranberry hover:bg-cranberry-deep rounded-lg transition-colors whitespace-nowrap"
            >
              <Eye className="w-4 h-4" />
              <span>Reveal my assignment</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl bg-evergreen text-ivory p-8 sm:p-10 text-center space-y-3">
            <p className="font-script text-2xl sm:text-3xl text-gold-soft">
              You&apos;re gifting to...
            </p>
            <h2 className="font-display text-4xl sm:text-6xl font-semibold tracking-tight">
              {recipient.displayName}
            </h2>
            <div className="pt-4 mt-4 border-t border-white/15 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-ivory/80 tabular-nums">
              <span>{summary.name}</span>
              <span aria-hidden="true">·</span>
              <span>Budget {formatCurrency(summary.budgetDollars, summary.currency)}</span>
              <span aria-hidden="true">·</span>
              <span>Date {formatDate(summary.exchangeDate)}</span>
            </div>
          </div>

          <div className="stationery-surface rounded-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-hairline">
              <h3 className="font-display text-xl font-semibold text-ink">
                {recipient.displayName}&apos;s wishlist
              </h3>
              <span className="text-xs tabular-nums text-ink-muted">
                {recipient.wishlist.length} {recipient.wishlist.length === 1 ? 'idea' : 'ideas'}
              </span>
            </div>

            {recipient.wishlist.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-muted">
                No gift ideas added yet — check back soon!
              </p>
            ) : (
              <ul className="divide-y divide-hairline">
                {recipient.wishlist.map((item) => (
                  <li key={item.id} className="py-4">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <p className="text-sm font-semibold text-ink">{item.title}</p>
                      {item.priceHint && (
                        <span className="text-xs tabular-nums text-gold font-medium">
                          {item.priceHint}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="mt-1 text-xs text-ink-muted leading-relaxed">{item.description}</p>
                    )}
                    {item.link && (
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-evergreen hover:underline"
                      >
                        <span>Open gift link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
