import { useState } from 'react';
import { ArrowRight, Bell, Calendar, Gift, Mail, PlusCircle, KeyRound } from 'lucide-react';
import { formatCurrency, formatDate, formatRelativeTime } from '../api.ts';
import type {
  ExchangeListItem,
  ExchangeOverviewResponse,
  NotificationItem,
  PageId,
  UserInfo,
} from '../types.ts';

interface DashboardPageProps {
  user: UserInfo;
  exchanges: ExchangeListItem[];
  overview: ExchangeOverviewResponse | null;
  notifications: NotificationItem[];
  onSelectExchange: (exchangeId: string) => void;
  onNavigate: (page: PageId) => void;
}

const STATIONERY_IMG = '/src/assets/images/stationery_pine_card_1797748176487.jpg';

export function DashboardPage({
  user,
  exchanges,
  overview,
  notifications,
  onSelectExchange,
  onNavigate,
}: DashboardPageProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const unreadNotifs = notifications.filter((n) => !n.isRead);

  return (
    <div className="space-y-8">
      {/* Editorial greeting */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-hairline">
        <div>
          <p className="font-script text-2xl text-cranberry">Season&apos;s greetings, {user.name.split(' ')[0]}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink text-balance leading-tight">
            Your Holiday Gatherings
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('join')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-evergreen bg-snow border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4" />
            <span>Join exchange</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Create exchange</span>
          </button>
        </div>
      </section>

      {exchanges.length === 0 ? (
        <section className="stationery-surface rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center">
            <p className="font-script text-2xl text-gold">A blank sheet of stationery</p>
            <h2 className="mt-1 font-display text-3xl font-semibold text-ink text-balance">
              No exchanges yet — let&apos;s begin one.
            </h2>
            <p className="mt-3 text-sm text-ink-muted leading-relaxed max-w-lg">
              Start your own Christmas exchange and invite family or friends with a unique code, or join an exchange someone has already organized for you.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('create')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Create an Exchange</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('join')}
                className="px-5 py-2.5 text-sm font-medium text-evergreen bg-white border border-hairline hover:bg-beige/40 rounded-lg transition-colors whitespace-nowrap"
              >
                Join with Invitation Code
              </button>
            </div>
          </div>
          <div className="lg:col-span-5 min-h-[240px] bg-beige">
            {!imgFailed ? (
              <img
                src={STATIONERY_IMG}
                alt="Ivory deckle-edge card beside fresh cedar twig and champagne gold bell"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-beige to-evergreen-mist" />
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Exchanges grid */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-ink">Active exchanges</h2>
              <span className="text-xs text-ink-muted tabular-nums">
                {exchanges.length} {exchanges.length === 1 ? 'exchange' : 'exchanges'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {exchanges.map((ex) => {
                const isSelected = overview?.exchange.id === ex.id;
                const drawLabel =
                  ex.status === 'drawn'
                    ? `Draw #${ex.draw_version} ready`
                    : ex.status === 'needs_attention'
                      ? 'Needs redraw'
                      : 'Gathering names';
                return (
                  <div
                    key={ex.id}
                    className={`stationery-surface rounded-2xl p-6 flex flex-col justify-between transition-all ${
                      isSelected ? 'ring-1 ring-evergreen/35' : ''
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                        <span className="capitalize font-medium text-evergreen">{ex.role}</span>
                        <span>
                          {drawLabel}
                          {ex.participant_status === 'withdrawn' ? ' · Withdrawn' : ''}
                        </span>
                      </div>

                      <h3 className="mt-2 font-display text-2xl font-semibold text-ink">
                        {ex.name}
                      </h3>

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-gold" />
                          {formatDate(ex.exchange_date)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatCurrency(ex.budget_cents / 100, ex.currency)} budget</span>
                        <span aria-hidden="true">·</span>
                        <span>{ex.active_count} active</span>
                      </div>
                    </div>

                    <div className="mt-5 pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectExchange(ex.id);
                          onNavigate('details');
                        }}
                        className="text-sm font-medium text-evergreen hover:underline underline-offset-4 whitespace-nowrap"
                      >
                        Open exchange details
                      </button>

                      {ex.has_assignment === 1 && ex.participant_status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectExchange(ex.id);
                            onNavigate('assignment');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-cranberry hover:bg-cranberry-deep rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Open my match</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectExchange(ex.id);
                            onNavigate('wishlist');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-ink bg-ivory border border-hairline hover:bg-beige/60 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          <span>My wishlist</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Lower two-column: Personal status + Notifications */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {overview && (
              <div className="lg:col-span-5 stationery-surface rounded-2xl p-6 space-y-4">
                <p className="font-script text-xl text-gold">Selected exchange</p>
                <h2 className="font-display text-xl font-semibold text-ink">
                  {overview.exchange.name}
                </h2>
                <div className="divide-y divide-hairline text-sm">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-ink-muted">Your status</span>
                    <span className="font-medium capitalize text-ink">
                      {overview.myParticipant.status} · {overview.myParticipant.role}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-ink-muted">My wishlist</span>
                    <span className="font-medium tabular-nums text-ink">
                      {overview.myParticipant.wishlistCount} gift {overview.myParticipant.wishlistCount === 1 ? 'idea' : 'ideas'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-ink-muted">Private assignment</span>
                    <span className="font-medium text-ink">
                      {overview.myParticipant.hasAssignment
                        ? 'Ready to reveal'
                        : overview.myParticipant.status === 'withdrawn'
                          ? 'Withdrawn'
                          : 'Waiting for draw'}
                    </span>
                  </div>
                </div>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate(overview.myParticipant.hasAssignment ? 'assignment' : 'details')}
                    className="px-4 py-2 text-xs font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg whitespace-nowrap"
                  >
                    {overview.myParticipant.hasAssignment ? 'Reveal my match' : 'View details'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('wishlist')}
                    className="px-4 py-2 text-xs font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap"
                  >
                    Edit wishlist
                  </button>
                </div>
              </div>
            )}

            <div className={`${overview ? 'lg:col-span-7' : 'lg:col-span-12'} stationery-surface rounded-2xl p-6`}>
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-hairline">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-evergreen" />
                  <h2 className="font-display text-lg font-semibold text-ink">Recent notifications</h2>
                  {unreadNotifs.length > 0 && (
                    <span className="text-xs font-medium text-cranberry tabular-nums">
                      {unreadNotifs.length} new
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('notifications')}
                  className="text-xs font-medium text-evergreen hover:underline underline-offset-4 whitespace-nowrap"
                >
                  View all
                </button>
              </div>

              {notifications.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-sm font-medium text-ink">All quiet for now</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Notifications appear here when you join an exchange, when the draw completes, when details change, or if your assignment is updated after a dropout.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-hairline">
                  {notifications.slice(0, 4).map((n) => (
                    <li key={n.id} className="py-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium text-ink">
                          {!n.isRead && <span className="text-cranberry mr-1.5">•</span>}
                          {n.title}
                        </p>
                        <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap shrink-0">
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                        {n.exchangeName ? `${n.exchangeName} · ` : ''}
                        {n.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
