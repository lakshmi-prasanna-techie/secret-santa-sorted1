import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home,
  PlusCircle,
  KeyRound,
  FileText,
  Users,
  Gift,
  ShieldBan,
  Shuffle,
  Mail,
  Bell,
  Settings,
  User,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { apiFetch, getAuthToken, setAuthToken } from './api.ts';
import { Snowfall } from './components/Snowfall.tsx';
import { AssignmentPage } from './pages/AssignmentPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { CreateExchangePage } from './pages/CreateExchangePage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { DrawPage } from './pages/DrawPage.tsx';
import { ExchangeDetailsPage } from './pages/ExchangeDetailsPage.tsx';
import { JoinExchangePage } from './pages/JoinExchangePage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { ManageExchangePage } from './pages/ManageExchangePage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { ParticipantsPage } from './pages/ParticipantsPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { RestrictionsPage } from './pages/RestrictionsPage.tsx';
import { WishlistPage } from './pages/WishlistPage.tsx';
import type {
  AssignmentResponse,
  DrawStatusResponse,
  ExchangeDetail,
  ExchangeListItem,
  ExchangeOverviewResponse,
  FeasibilitySummary,
  NotificationItem,
  PageId,
  ParticipantItem,
  RestrictionItem,
  UserInfo,
  WishlistItem,
} from './types.ts';

interface NavEntry {
  id: PageId;
  label: string;
  icon: typeof Home;
}

const GENERAL_NAV: NavEntry[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'create', label: 'Create Exchange', icon: PlusCircle },
  { id: 'join', label: 'Join Exchange', icon: KeyRound },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profile & Account', icon: User },
];

const EXCHANGE_NAV: NavEntry[] = [
  { id: 'details', label: 'Exchange Details', icon: FileText },
  { id: 'participants', label: 'Participants', icon: Users },
  { id: 'wishlist', label: 'My Wishlist', icon: Gift },
  { id: 'restrictions', label: "People I Don't Want to Draw", icon: ShieldBan },
  { id: 'draw', label: 'Secret Santa Draw', icon: Shuffle },
  { id: 'assignment', label: 'My Assignment', icon: Mail },
  { id: 'manage', label: 'Manage Exchange', icon: Settings },
];

const ALL_NAV = [...GENERAL_NAV, ...EXCHANGE_NAV];

export default function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [unauthPage, setUnauthPage] = useState<'landing' | 'login' | 'signup'>('landing');
  const [authIntent, setAuthIntent] = useState<'create' | 'join' | null>(null);

  const [exchanges, setExchanges] = useState<ExchangeListItem[]>([]);
  const [activeExchangeId, setActiveExchangeId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<ExchangeOverviewResponse | null>(null);
  const [participants, setParticipants] = useState<ParticipantItem[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [restrictions, setRestrictions] = useState<RestrictionItem[]>([]);
  const [feasibility, setFeasibility] = useState<FeasibilitySummary>({ feasible: true });
  const [drawStatus, setDrawStatus] = useState<DrawStatusResponse | null>(null);
  const [assignment, setAssignment] = useState<AssignmentResponse | null>(null);
  const [globalNotifications, setGlobalNotifications] = useState<NotificationItem[]>([]);
  const [loadingExchange, setLoadingExchange] = useState(false);

  // Monotonic session epoch + AbortController guarantee stale requests from a prior account never overwrite the current user's state.
  const sessionEpochRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const abortPendingFetches = useCallback(() => {
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
  }, []);

  const clearExchangeData = useCallback(() => {
    setOverview(null);
    setParticipants([]);
    setWishlist([]);
    setRestrictions([]);
    setFeasibility({ feasible: true });
    setDrawStatus(null);
    setAssignment(null);
  }, []);

  const refreshGlobal = useCallback(async () => {
    const epoch = sessionEpochRef.current;
    const token = getAuthToken();
    const [exListRes, notifRes] = await Promise.all([
      apiFetch<{ exchanges: ExchangeListItem[] }>('/api/exchanges'),
      apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
    ]);
    if (epoch !== sessionEpochRef.current || getAuthToken() !== token) return;
    setExchanges(exListRes.exchanges);
    setGlobalNotifications(notifRes.notifications);
  }, []);

  const refreshExchangeData = useCallback(
    async (exchangeId: string | null) => {
      const epoch = sessionEpochRef.current;
      const token = getAuthToken();

      abortPendingFetches();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const { signal } = controller;

      try {
        const [exListRes, notifRes] = await Promise.all([
          apiFetch<{ exchanges: ExchangeListItem[] }>('/api/exchanges', { signal }),
          apiFetch<{ notifications: NotificationItem[] }>('/api/notifications', { signal }),
        ]);
        if (epoch !== sessionEpochRef.current || signal.aborted || getAuthToken() !== token) return;
        setExchanges(exListRes.exchanges);
        setGlobalNotifications(notifRes.notifications);

        if (!exchangeId) {
          clearExchangeData();
          return;
        }

        setLoadingExchange(true);
        const [overviewRes, partRes, wishRes, restRes, drawRes, assignRes] = await Promise.all([
          apiFetch<ExchangeOverviewResponse>(`/api/exchanges/${exchangeId}`, { signal }),
          apiFetch<{ participants: ParticipantItem[] }>(`/api/exchanges/${exchangeId}/participants`, { signal }),
          apiFetch<{ items: WishlistItem[] }>(`/api/exchanges/${exchangeId}/wishlists/mine`, { signal }),
          apiFetch<{ restrictions: RestrictionItem[]; feasibility: FeasibilitySummary }>(
            `/api/exchanges/${exchangeId}/restrictions`,
            { signal },
          ),
          apiFetch<DrawStatusResponse>(`/api/exchanges/${exchangeId}/draw-status`, { signal }),
          apiFetch<AssignmentResponse>(`/api/exchanges/${exchangeId}/my-assignment`, { signal }),
        ]);

        if (epoch !== sessionEpochRef.current || signal.aborted || getAuthToken() !== token) return;
        setOverview(overviewRes);
        setParticipants(partRes.participants);
        setWishlist(wishRes.items);
        setRestrictions(restRes.restrictions);
        setFeasibility(restRes.feasibility);
        setDrawStatus(drawRes);
        setAssignment(assignRes);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (epoch !== sessionEpochRef.current) return;
        // Only clear exchange data if the exchange itself is unavailable or unauthorized.
        if (err && typeof err === 'object' && 'status' in err && (err.status === 401 || err.status === 404)) {
          clearExchangeData();
        }
      } finally {
        if (epoch === sessionEpochRef.current && !signal.aborted) {
          setLoadingExchange(false);
        }
      }
    },
    [abortPendingFetches, clearExchangeData],
  );

  // Restore active HttpOnly cookie session on initial page load / browser restart
  useEffect(() => {
    const startEpoch = sessionEpochRef.current;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ user: UserInfo; exchanges: ExchangeListItem[] }>('/api/auth/me', {
          skipAuth: true,
        });
        if (cancelled || startEpoch !== sessionEpochRef.current || !res.user?.id) return;
        setUser(res.user);
        setExchanges(res.exchanges ?? []);
        setActiveExchangeId(res.exchanges?.[0]?.id ?? null);
      } catch {
        // No active session cookie — stay on landing page
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void refreshExchangeData(activeExchangeId);
    }
    return () => {
      abortPendingFetches();
    };
  }, [user?.id, activeExchangeId, refreshExchangeData, abortPendingFetches]);

  // Refresh latest participants, exclusions, and assignments when the user returns to this tab.
  useEffect(() => {
    if (!user) return;
    const onFocus = () => {
      void refreshExchangeData(activeExchangeId);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [user?.id, activeExchangeId, refreshExchangeData]);

  function handleAuthenticated(nextUser: UserInfo, nextExchanges: ExchangeListItem[]) {
    // Advance epoch and wipe all previous account data before binding the newly authenticated user.
    sessionEpochRef.current += 1;
    abortPendingFetches();
    clearExchangeData();
    setGlobalNotifications([]);
    setLoadingExchange(false);

    setUser(nextUser);
    setExchanges(nextExchanges);
    const chosenId = nextExchanges[0]?.id ?? null;
    setActiveExchangeId(chosenId);

    if (authIntent === 'create') {
      setActivePage('create');
    } else if (authIntent === 'join') {
      setActivePage('join');
    } else {
      setActivePage('dashboard');
    }
    setAuthIntent(null);
  }

  async function handleLogout() {
    const previousToken = getAuthToken();
    // Immediately invalidate client session and wipe all state before awaiting network revocation.
    sessionEpochRef.current += 1;
    abortPendingFetches();
    setAuthToken(null);
    setUser(null);
    setUnauthPage('landing');
    setAuthIntent(null);
    setExchanges([]);
    setGlobalNotifications([]);
    setActiveExchangeId(null);
    setActivePage('dashboard');
    setLoadingExchange(false);
    clearExchangeData();

    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        tokenOverride: previousToken,
      });
    } catch {
      // ignore network/expired token errors
    }
  }

  function handleCreatedOrJoined(exchange: ExchangeDetail, nextExchanges: ExchangeListItem[]) {
    setExchanges(nextExchanges);
    setActiveExchangeId(exchange.id);
    void refreshExchangeData(exchange.id);
  }

  function handleDeleted(nextExchanges: ExchangeListItem[]) {
    setExchanges(nextExchanges);
    const nextId = nextExchanges[0]?.id ?? null;
    setActiveExchangeId(nextId);
    if (!nextId) clearExchangeData();
    setActivePage('dashboard');
    void refreshGlobal();
  }

  function navigate(page: PageId) {
    setActivePage(page);
    setMobileMenuOpen(false);
    // Pull fresh server state when switching views so newly joined participants appear right away.
    if (user && activeExchangeId && ['dashboard', 'details', 'participants', 'wishlist', 'restrictions', 'draw', 'assignment', 'manage'].includes(page)) {
      void refreshExchangeData(activeExchangeId);
    } else if (user && page === 'dashboard') {
      void refreshGlobal();
    }
  }

  const refreshActive = useCallback(async () => {
    await refreshExchangeData(activeExchangeId);
  }, [activeExchangeId, refreshExchangeData]);

  // --- SESSION RESTORE ---
  if (authChecking) {
    return (
      <div className="min-h-screen bg-ivory flex items-center justify-center relative">
        <Snowfall />
        <p className="relative z-10 font-display text-lg text-evergreen/80">
          Secret Santa, Sorted
        </p>
      </div>
    );
  }

  // --- UNAUTHENTICATED ROUTES (Landing, Login, Sign Up) ---
  if (!user) {
    return (
      <>
        <Snowfall zIndexClass={unauthPage === 'landing' ? 'z-[45]' : 'z-0'} />
        {unauthPage === 'landing' ? (
          <LandingPage
            onNavigateLogin={() => {
              setAuthIntent(null);
              setUnauthPage('login');
            }}
            onNavigateSignup={() => {
              setAuthIntent(null);
              setUnauthPage('signup');
            }}
            onStartCreate={() => {
              setAuthIntent('create');
              setUnauthPage('signup');
            }}
            onStartJoin={() => {
              setAuthIntent('join');
              setUnauthPage('signup');
            }}
          />
        ) : (
          <AuthPage
            mode={unauthPage}
            intentHint={authIntent}
            onSwitchMode={(m) => setUnauthPage(m)}
            onBackToLanding={() => {
              setAuthIntent(null);
              setUnauthPage('landing');
            }}
            onAuthenticated={handleAuthenticated}
          />
        )}
      </>
    );
  }

  const unreadCount = globalNotifications.filter((n) => !n.isRead).length;
  const currentNavLabel = ALL_NAV.find((n) => n.id === activePage)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen flex bg-ivory text-ink relative">
      <Snowfall />

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#16372B]/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Editorial deep evergreen sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[262px] shrink-0 bg-evergreen text-ivory flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="font-display text-lg font-semibold tracking-tight text-ivory whitespace-nowrap text-left"
          >
            Secret Santa, Sorted
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-ivory/75 hover:text-ivory"
            aria-label="Close navigation menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary navigation">
          <div className="space-y-0.5">
            <p className="px-3 pb-1.5 text-[11px] font-medium text-ivory/45 tracking-wide">
              Personal
            </p>
            {GENERAL_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              const showBadge = item.id === 'notifications' && unreadCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-white/15 text-ivory font-medium'
                      : 'text-ivory/75 hover:text-ivory hover:bg-white/8'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {showBadge && (
                    <span className="text-[11px] tabular-nums px-1.5 py-0.5 rounded bg-cranberry text-white font-medium">
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="space-y-0.5 pt-3 border-t border-white/10">
            <p className="px-3 pb-1.5 text-[11px] font-medium text-ivory/45 tracking-wide truncate">
              {overview?.exchange.name ?? 'Active exchange'}
            </p>
            {EXCHANGE_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 text-[13px] rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-white/15 text-ivory font-medium'
                      : 'text-ivory/75 hover:text-ivory hover:bg-white/8'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="min-w-0 text-left hover:opacity-90"
            >
              <p className="text-xs font-medium text-ivory truncate">{user.name}</p>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="p-1.5 text-ivory/70 hover:text-ivory rounded-md hover:bg-white/10 transition-colors shrink-0"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main viewport */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-ivory/92 backdrop-blur-md border-b border-hairline px-5 sm:px-8 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-ink hover:bg-beige/40 rounded-md"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-ink-muted truncate max-w-[180px] sm:max-w-xs">
                {overview?.exchange.name ?? 'My Account'}
              </span>
              <span className="text-hairline" aria-hidden="true">/</span>
              <span className="font-medium text-ink whitespace-nowrap shrink-0">
                {currentNavLabel}
              </span>
            </div>
          </div>

          {overview?.myParticipant.hasAssignment && (
            <button
              type="button"
              onClick={() => navigate('assignment')}
              className="px-4 py-1.5 text-xs font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              My assignment
            </button>
          )}
        </header>

        <main className="flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 py-8 sm:py-10">
          {activePage === 'dashboard' && (
            <DashboardPage
              key={`dashboard:${user.id}`}
              user={user}
              exchanges={exchanges}
              overview={overview}
              notifications={globalNotifications}
              onSelectExchange={(id) => setActiveExchangeId(id)}
              onNavigate={navigate}
            />
          )}

          {activePage === 'create' && (
            <CreateExchangePage
              key={`create:${user.id}`}
              user={user}
              onCreated={handleCreatedOrJoined}
              onGoToDetails={() => navigate('details')}
            />
          )}

          {activePage === 'join' && (
            <JoinExchangePage
              key={`join:${user.id}`}
              user={user}
              onJoined={handleCreatedOrJoined}
              onGoToWishlist={() => navigate('wishlist')}
            />
          )}

          {activePage === 'notifications' && (
            <NotificationsPage
              key={`notifs:${user.id}`}
              notifications={globalNotifications}
              onRefresh={refreshGlobal}
              onOpenExchangePage={(exchangeId, page) => {
                setActiveExchangeId(exchangeId);
                setActivePage(page);
              }}
            />
          )}

          {activePage === 'profile' && (
            <ProfilePage
              key={`profile:${user.id}`}
              user={user}
              onUserUpdated={(updated) => setUser(updated)}
              onLogout={handleLogout}
            />
          )}

          {activePage === 'manage' && (
            <ManageExchangePage
              key={`manage:${user.id}:${overview?.exchange.id ?? 'none'}`}
              overview={overview}
              exchanges={exchanges}
              onSelectExchange={(id) => {
                setActiveExchangeId(id);
                setActivePage('details');
              }}
              onRefresh={refreshActive}
              onDeleted={handleDeleted}
            />
          )}

          {['details', 'participants', 'wishlist', 'restrictions', 'draw', 'assignment'].includes(
            activePage,
          ) &&
            !overview && (
              <div className="max-w-xl stationery-surface rounded-2xl p-10 text-center">
                <p className="font-script text-2xl text-gold">No exchange selected yet</p>
                <h1 className="mt-1 font-display text-2xl font-semibold text-ink">
                  Create or join an exchange first
                </h1>
                <p className="mt-2 text-sm text-ink-muted leading-relaxed">
                  {loadingExchange
                    ? 'Loading exchange details...'
                    : 'Start your own Christmas exchange or join one using an invitation code from your organizer.'}
                </p>
                {!loadingExchange && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('create')}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg whitespace-nowrap"
                    >
                      Create an Exchange
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('join')}
                      className="px-5 py-2.5 text-sm font-medium text-evergreen bg-white border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap"
                    >
                      Join an Exchange
                    </button>
                  </div>
                )}
              </div>
            )}

          {activePage === 'details' && overview && (
            <ExchangeDetailsPage
              key={`details:${user.id}:${overview.exchange.id}`}
              overview={overview}
              onNavigate={navigate}
            />
          )}

          {activePage === 'participants' && overview && (
            <ParticipantsPage
              key={`participants:${user.id}:${overview.exchange.id}`}
              overview={overview}
              participants={participants}
              onRefresh={refreshActive}
            />
          )}

          {activePage === 'wishlist' && overview && (
            <WishlistPage
              key={`wishlist:${user.id}:${overview.exchange.id}`}
              overview={overview}
              items={wishlist}
              onRefresh={refreshActive}
            />
          )}

          {activePage === 'restrictions' && overview && (
            <RestrictionsPage
              key={`restrictions:${user.id}:${overview.exchange.id}`}
              overview={overview}
              participants={participants}
              restrictions={restrictions}
              feasibility={feasibility}
              onRefresh={refreshActive}
            />
          )}

          {activePage === 'draw' && overview && (
            <DrawPage
              key={`draw:${user.id}:${overview.exchange.id}`}
              overview={overview}
              drawStatus={drawStatus}
              onRefresh={refreshActive}
              onNavigate={navigate}
            />
          )}

          {activePage === 'assignment' && overview && (
            <AssignmentPage
              key={`assignment:${user.id}:${overview.exchange.id}`}
              assignment={assignment}
              loading={loadingExchange}
              onRefresh={refreshActive}
            />
          )}
        </main>
      </div>
    </div>
  );
}
