export type PageId =
  | 'landing'
  | 'login'
  | 'signup'
  | 'dashboard'
  | 'create'
  | 'join'
  | 'details'
  | 'participants'
  | 'wishlist'
  | 'restrictions'
  | 'draw'
  | 'assignment'
  | 'notifications'
  | 'manage'
  | 'profile';

export interface UserInfo {
  id: string;
  username: string;
  name: string;
  createdAt?: string;
}

export interface ExchangeListItem {
  id: string;
  name: string;
  budget_cents: number;
  currency: string;
  exchange_date: string;
  invite_code: string;
  status: 'draft' | 'drawn' | 'needs_attention';
  draw_version: number;
  last_draw_at: string | null;
  participant_id: string;
  role: 'organizer' | 'participant';
  participant_status: 'active' | 'withdrawn';
  display_name: string;
  active_count: number;
  unread_count: number;
  has_assignment: number;
}

export interface ExchangeDetail {
  id: string;
  name: string;
  budgetCents: number;
  budgetDollars: number;
  currency: string;
  exchangeDate: string;
  inviteCode: string;
  organizerId: string;
  status: 'draft' | 'drawn' | 'needs_attention';
  drawVersion: number;
  lastDrawAt: string | null;
  lastIssueReason: string | null;
  notes: string;
  createdAt: string;
}

export interface FeasibilityFailure {
  ok: false;
  code: string;
  reason: string;
  suggestions: string[];
  blockedParticipantIds: string[];
}

export interface FeasibilitySummary {
  feasible: boolean;
  failure?: FeasibilityFailure;
}

export interface ExchangeOverviewResponse {
  exchange: ExchangeDetail;
  myParticipant: {
    id: string;
    displayName: string;
    role: 'organizer' | 'participant';
    status: 'active' | 'withdrawn';
    joinedAt: string;
    withdrawnAt: string | null;
    wishlistCount: number;
    hasAssignment: boolean;
  };
  stats: {
    activeParticipants: number;
    withdrawnParticipants: number;
    restrictionCount: number;
    unreadNotifications: number;
  };
  feasibility: FeasibilitySummary;
}

export interface ParticipantItem {
  id: string;
  displayName: string;
  role: 'organizer' | 'participant';
  status: 'active' | 'withdrawn';
  joinedAt: string;
  withdrawnAt: string | null;
  wishlistCount: number;
  isMe: boolean;
}

export interface WishlistItem {
  id: string;
  title: string;
  description: string;
  link: string | null;
  priceHint: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RestrictionItem {
  id: string;
  giverParticipantId: string;
  giverName: string;
  receiverParticipantId: string;
  receiverName: string;
  isMutual: boolean;
  reason: string;
  canDelete: boolean;
  createdAt: string;
}

export interface ExchangeEventItem {
  id: string;
  eventType: string;
  summary: string;
  drawVersion: number | null;
  affectedCount: number | null;
  createdAt: string;
}

export interface DrawStatusResponse {
  status: 'draft' | 'drawn' | 'needs_attention';
  drawVersion: number;
  lastDrawAt: string | null;
  lastIssueReason: string | null;
  activeParticipantCount: number;
  restrictionCount: number;
  feasibility: FeasibilitySummary;
  events: ExchangeEventItem[];
}

export interface AssignmentResponse {
  ready: boolean;
  reason?: 'withdrawn' | 'not_drawn' | 'pending_redraw';
  message?: string;
  drawVersion?: number;
  needsAttention?: boolean;
  updatedByRedraw?: boolean;
  assignedAt?: string;
  recipient?: {
    participantId: string;
    displayName: string;
    wishlist: WishlistItem[];
  };
  exchangeSummary?: {
    name: string;
    budgetDollars: number;
    currency: string;
    exchangeDate: string;
  };
}

export interface NotificationItem {
  id: string;
  exchangeId?: string;
  exchangeName?: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}
