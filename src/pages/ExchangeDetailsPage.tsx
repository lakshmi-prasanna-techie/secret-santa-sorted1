import { useState } from 'react';
import {
  Copy,
  Check,
  Calendar,
  Users,
  Gift,
  ShieldBan,
  Mail,
  Shuffle,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency, formatDate } from '../api.ts';
import type { ExchangeOverviewResponse, PageId } from '../types.ts';

interface ExchangeDetailsPageProps {
  overview: ExchangeOverviewResponse;
  onNavigate: (page: PageId) => void;
}

const STATIONERY_IMG = '/src/assets/images/stationery_pine_card_1797748176487.jpg';

export function ExchangeDetailsPage({ overview, onNavigate }: ExchangeDetailsPageProps) {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const { exchange, myParticipant, stats, feasibility } = overview;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(exchange.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // silent fallback
    }
  }

  const statusText =
    exchange.status === 'drawn'
      ? `Draw #${exchange.drawVersion} complete`
      : exchange.status === 'needs_attention'
        ? 'Needs redraw attention'
        : 'Gathering participants';

  return (
    <div className="space-y-8">
      {/* Editorial stationery header card */}
      <section className="stationery-surface rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-between">
          <div>
            <p className="font-script text-2xl text-gold">Exchange invitation</p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-evergreen leading-tight text-balance">
              {exchange.name}
            </h1>
            {exchange.notes && (
              <p className="mt-3 text-sm leading-relaxed text-ink-muted max-w-xl">
                {exchange.notes}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
              <span className="font-medium text-evergreen">{statusText}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{myParticipant.role}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{myParticipant.status}</span>
            </div>
          </div>

          <div className="mt-7 pt-6 border-t border-hairline flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-ink-muted">Shareable invitation code</p>
              <div className="mt-1 flex items-center gap-2.5">
                <span className="text-xl font-semibold tracking-widest text-evergreen tabular-nums">
                  {exchange.inviteCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-md transition-colors whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-evergreen" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy code'}</span>
                </button>
              </div>
            </div>

            {myParticipant.hasAssignment ? (
              <button
                type="button"
                onClick={() => onNavigate('assignment')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-cranberry hover:bg-cranberry-deep rounded-lg transition-colors whitespace-nowrap"
              >
                <Mail className="w-4 h-4" />
                <span>Open my assignment</span>
              </button>
            ) : myParticipant.role === 'organizer' ? (
              <button
                type="button"
                onClick={() => onNavigate('draw')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4" />
                <span>Go to Secret Santa draw</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('wishlist')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
              >
                <Gift className="w-4 h-4" />
                <span>Add to my wishlist</span>
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-beige">
          {!imgFailed ? (
            <img
              src={STATIONERY_IMG}
              alt="Deckle-edge warm ivory stationery card with cedar twig and muted cranberry velvet ribbon"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-beige to-evergreen-mist" />
          )}
        </div>
      </section>

      {/* Four editorial summary items */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="stationery-surface rounded-xl p-5 flex flex-col items-start justify-start text-left h-full">
          <div className="h-5 flex items-center gap-1.5 text-xs leading-5 text-ink-muted">
            <span>Exchange date</span>
            <Calendar className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-lg sm:text-xl font-semibold leading-7 text-ink tabular-nums lining-nums whitespace-nowrap">
            {formatDate(exchange.exchangeDate)}
          </p>
        </div>

        <div className="stationery-surface rounded-xl p-5 flex flex-col items-start justify-start text-left h-full">
          <div className="h-5 flex items-center text-xs leading-5 text-ink-muted">
            <span>Gift budget</span>
          </div>
          <p className="mt-2 font-display text-lg sm:text-xl font-semibold leading-7 text-ink tabular-nums lining-nums whitespace-nowrap">
            {formatCurrency(exchange.budgetDollars, exchange.currency)}
          </p>
        </div>

        <div className="stationery-surface rounded-xl p-5 flex flex-col items-start justify-start text-left h-full">
          <div className="h-5 flex items-center text-xs leading-5 text-ink-muted">
            <span>Participants</span>
          </div>
          <p className="mt-2 font-display text-lg sm:text-xl font-semibold leading-7 text-ink tabular-nums lining-nums whitespace-nowrap">
            {stats.activeParticipants} active
          </p>
          {stats.withdrawnParticipants > 0 && (
            <p className="mt-1.5 text-xs leading-4 text-ink-muted tabular-nums lining-nums">
              {stats.withdrawnParticipants} withdrawn
            </p>
          )}
        </div>

        <div className="stationery-surface rounded-xl p-5 flex flex-col items-start justify-start text-left h-full">
          <div className="h-5 flex items-center text-xs leading-5 text-ink-muted">
            <span>My exclusions</span>
          </div>
          <p className="mt-2 font-display text-lg sm:text-xl font-semibold leading-7 text-ink tabular-nums lining-nums whitespace-nowrap">
            {stats.restrictionCount} saved
          </p>
          <p className="mt-1.5 text-xs leading-4 text-ink-muted">
            {feasibility.feasible ? 'Ready to match' : 'Needs attention'}
          </p>
        </div>
      </section>

      {(exchange.status === 'needs_attention' || (!feasibility.feasible && stats.activeParticipants >= 2)) && (
        <div className="px-5 py-4 rounded-xl bg-cranberry-mist border border-cranberry/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-cranberry shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-cranberry">
                {exchange.status === 'needs_attention'
                  ? 'Redraw needs attention'
                  : 'A valid draw is not possible right now'}
              </p>
              <p className="mt-1 text-xs text-ink leading-relaxed">
                {exchange.lastIssueReason || feasibility.failure?.reason}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('restrictions')}
            className="px-4 py-2 text-xs font-medium text-white bg-cranberry hover:bg-cranberry-deep rounded-lg whitespace-nowrap shrink-0"
          >
            Review my exclusions
          </button>
        </div>
      )}

      {/* Navigation cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('participants')}
          className="stationery-surface rounded-xl p-6 text-left hover:border-evergreen/40 transition-colors flex flex-col justify-between gap-4"
        >
          <div>
            <Users className="w-4 h-4 text-evergreen" />
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">Participants</h2>
            <p className="mt-1 text-xs text-ink-muted leading-relaxed">
              See who has joined, check participation status, and manage withdrawals safely.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-evergreen">
            Open roster <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('wishlist')}
          className="stationery-surface rounded-xl p-6 text-left hover:border-evergreen/40 transition-colors flex flex-col justify-between gap-4"
        >
          <div>
            <Gift className="w-4 h-4 text-evergreen" />
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">My Wishlist</h2>
            <p className="mt-1 text-xs text-ink-muted leading-relaxed">
              A little wish goes a long way. Save private gift ideas and links for your Secret Santa.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-evergreen">
            Edit wishlist ({myParticipant.wishlistCount}) <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('restrictions')}
          className="stationery-surface rounded-xl p-6 text-left hover:border-evergreen/40 transition-colors flex flex-col justify-between gap-4"
        >
          <div>
            <ShieldBan className="w-4 h-4 text-evergreen" />
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">Exclusions</h2>
            <p className="mt-1 text-xs text-ink-muted leading-relaxed">
              Privately choose anyone you prefer not to draw. Only you can see your list.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-evergreen">
            Open my list ({stats.restrictionCount}) <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </section>
    </div>
  );
}
