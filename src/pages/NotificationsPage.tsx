import { useState } from 'react';
import { Bell, CheckCheck, ArrowRight } from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../api.ts';
import type { NotificationItem, PageId } from '../types.ts';

interface NotificationsPageProps {
  notifications: NotificationItem[];
  onRefresh: () => Promise<void>;
  onOpenExchangePage: (exchangeId: string, page: PageId) => void;
}

export function NotificationsPage({
  notifications,
  onRefresh,
  onOpenExchangePage,
}: NotificationsPageProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busy, setBusy] = useState(false);

  const visible =
    filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  async function handleMarkAllRead() {
    setBusy(true);
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkOne(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
      await onRefresh();
    } catch {
      // ignore
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-script text-2xl text-gold">Personal correspondence</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">Notifications</h1>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="flex items-center gap-1 p-1 bg-snow border border-hairline rounded-lg">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'all' ? 'bg-evergreen text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'unread' ? 'bg-evergreen text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-evergreen bg-snow border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </div>

      <div className="stationery-surface rounded-2xl p-6">
        {visible.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Bell className="w-6 h-6 text-gold mx-auto" />
            <p className="font-display text-lg font-semibold text-ink">
              {filter === 'unread' ? 'No unread notifications' : 'Your inbox is peaceful and quiet'}
            </p>
            <p className="text-xs text-ink-muted max-w-sm mx-auto leading-relaxed">
              You will be notified here when you join an exchange, when details like date or budget change, when a draw completes, or if your assignment changes after a late dropout.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-hairline">
            {visible.map((n) => {
              const targetPage: PageId =
                n.type === 'draw_ready' || n.type === 'assignment_changed'
                  ? 'assignment'
                  : n.type === 'redraw_failed'
                    ? 'draw'
                    : 'details';
              return (
                <li key={n.id} className={`py-4 flex flex-col gap-2 ${n.isRead ? 'opacity-75' : ''}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {!n.isRead && <span className="text-cranberry mr-1.5">•</span>}
                        {n.title}
                      </p>
                      {n.exchangeName && (
                        <p className="text-xs text-gold font-medium mt-0.5">{n.exchangeName}</p>
                      )}
                    </div>
                    <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">{n.message}</p>

                  <div className="pt-1 flex flex-wrap items-center gap-4">
                    {n.exchangeId && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.isRead) void handleMarkOne(n.id);
                          onOpenExchangePage(n.exchangeId!, targetPage);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-evergreen hover:underline underline-offset-4"
                      >
                        <span>
                          {targetPage === 'assignment'
                            ? 'Open my assignment'
                            : targetPage === 'draw'
                              ? 'Review draw'
                              : 'View exchange'}
                        </span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void handleMarkOne(n.id)}
                        className="text-xs text-ink-muted hover:text-ink"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
