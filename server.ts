import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getDb } from './server/db.ts';
import { ensureDemoExchange, isDemoEmail } from './server/demo.ts';
import { checkFeasibility, solveSecretSanta } from './server/matcher.ts';
import type { MatcherParticipant, MatcherRestriction } from './server/matcher.ts';
import {
  createSessionToken,
  generateId,
  generateInviteCode,
  hashPassword,
  hashToken,
  sanitizeExternalUrl,
  verifyPassword,
} from './server/security.ts';

interface AuthUser {
  id: string;
  username: string;
  name: string;
  email: string;
}

interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

interface ParticipantRow {
  id: string;
  exchange_id: string;
  user_id: string;
  display_name: string;
  role: 'organizer' | 'participant';
  status: 'active' | 'withdrawn';
  withdrawn_at: string | null;
  joined_at: string;
}

interface ExchangeRow {
  id: string;
  name: string;
  budget_cents: number;
  currency: string;
  exchange_date: string;
  invite_code: string;
  organizer_id: string;
  status: 'draft' | 'drawn' | 'needs_attention';
  draw_version: number;
  last_draw_at: string | null;
  last_issue_reason: string | null;
  notes: string;
  is_demo: number;
  created_at: string;
}

interface RestrictionRow {
  id: string;
  exchange_id: string;
  giver_participant_id: string;
  receiver_participant_id: string;
  is_mutual: number;
  reason: string;
  created_by_user_id: string;
  created_at: string;
}

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;
const REMEMBER_ME_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters.')
  .max(30, 'Username must be 30 characters or fewer.')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only use letters, numbers, dots, underscores, or hyphens.');

const registerSchema = z
  .object({
    username: usernameSchema,
    name: z.string().trim().min(2).max(80).optional(),
    password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username.'),
  password: z.string().min(1, 'Enter your password.'),
  rememberMe: z.boolean().optional().default(false),
});

const createExchangeSchema = z.object({
  name: z.string().trim().min(2, 'Exchange name is required.').max(100),
  budgetDollars: z.number().finite().positive('Budget must be greater than zero.').max(100000),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR']).default('USD'),
  exchangeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.'),
  notes: z.string().trim().max(500).optional().default(''),
  displayName: z.string().trim().min(2).max(80).optional(),
});

const updateExchangeSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  budgetDollars: z.number().finite().positive().max(100000).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR']).optional(),
  exchangeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional(),
});

const joinExchangeSchema = z.object({
  inviteCode: z.string().trim().min(4, 'Enter a valid invitation code.').max(32),
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters.').max(80).optional(),
});

const wishlistItemSchema = z.object({
  title: z.string().trim().min(2, 'Gift idea title is required.').max(120),
  description: z.string().trim().max(500).optional().default(''),
  link: z.string().trim().max(500).optional().nullable(),
  priceHint: z.string().trim().max(40).optional().default(''),
});

const restrictionSchema = z.object({
  giverParticipantId: z.string().min(1).optional(),
  receiverParticipantId: z.string().min(1),
  isMutual: z.boolean().optional().default(false),
  reason: z.string().trim().max(120).optional().default(''),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters.').max(128),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password to confirm account deletion.'),
});

const forgotPasswordSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username.'),
});

const SESSION_COOKIE_NAME = 'ss_session';

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function getRequestTokens(req: Request): string[] {
  const tokens: string[] = [];
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const raw = header.slice('Bearer '.length).trim();
    if (raw) tokens.push(raw);
  }
  const cookieToken = parseCookies(req)[SESSION_COOKIE_NAME];
  if (cookieToken && !tokens.includes(cookieToken)) {
    tokens.push(cookieToken);
  }
  return tokens;
}

function getRawSessionToken(req: Request): string | null {
  const tokens = getRequestTokens(req);
  return tokens[0] ?? null;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-proto'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return Boolean(req.secure);
}

function setSessionCookie(req: Request, res: Response, rawToken: string, rememberMe = false): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'HttpOnly',
    'Path=/',
  ];
  if (rememberMe) {
    const maxAgeSeconds = Math.floor(REMEMBER_ME_DURATION_MS / 1000);
    parts.push(`Max-Age=${maxAgeSeconds}`);
  }
  if (isHttpsRequest(req)) {
    parts.push('SameSite=None', 'Secure');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('SameSite=None', 'Secure');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function serializeUser(row: {
  id: string;
  username?: string | null;
  name: string;
  email: string;
  created_at?: string | null;
}) {
  return {
    id: row.id,
    username: (row.username && row.username.trim()) || row.email.split('@')[0] || row.name,
    name: row.name,
    isDemoUser: isDemoEmail(row.email),
    createdAt: row.created_at ?? undefined,
  };
}

const switchDemoSchema = z.object({
  exchangeId: z.string().min(1),
  participantId: z.string().min(1),
});

function createUserSession(userId: string, rememberMe = false): string {
  const db = getDb();
  const { rawToken, tokenHash } = createSessionToken();
  const now = new Date();
  const ttl = rememberMe ? REMEMBER_ME_DURATION_MS : SESSION_DURATION_MS;
  const expires = new Date(now.getTime() + ttl);
  db.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`).run(
    tokenHash,
    userId,
    now.toISOString(),
    expires.toISOString(),
  );
  return rawToken;
}

function listUserExchanges(userId: string) {
  const db = getDb();
  const user = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as { email: string } | undefined;
  const allowDemo = user ? isDemoEmail(user.email) : false;

  return db
    .prepare(
      `SELECT e.id, e.name, e.budget_cents, e.currency, e.exchange_date, e.invite_code, e.status,
              e.draw_version, e.last_draw_at, p.id AS participant_id, p.role, p.status AS participant_status,
              p.display_name,
              (SELECT COUNT(*) FROM participants p2 WHERE p2.exchange_id = e.id AND p2.status = 'active') AS active_count,
              (SELECT COUNT(*) FROM notifications n WHERE n.exchange_id = e.id AND n.participant_id = p.id AND n.is_read = 0) AS unread_count,
              CASE WHEN e.draw_version > 0 AND p.status = 'active' AND EXISTS (
                SELECT 1 FROM assignments a WHERE a.exchange_id = e.id AND a.draw_version = e.draw_version AND a.giver_participant_id = p.id
              ) THEN 1 ELSE 0 END AS has_assignment
       FROM exchanges e
       INNER JOIN participants p ON p.exchange_id = e.id AND p.user_id = ?
       WHERE (? = 1 OR e.is_demo = 0)
       ORDER BY e.created_at DESC`,
    )
    .all(userId, allowDemo ? 1 : 0) as Array<Record<string, unknown>>;
}

function getMembership(exchangeId: string, userId: string): { exchange: ExchangeRow; participant: ParticipantRow } | null {
  const db = getDb();
  const exchange = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(exchangeId) as ExchangeRow | undefined;
  if (!exchange) return null;
  const user = db.prepare(`SELECT id, email FROM users WHERE id = ?`).get(userId) as
    | { id: string; email: string }
    | undefined;
  if (!user) return null;
  // Never mix real users with demo exchanges or demo users with real exchanges.
  if (exchange.is_demo === 1 && !isDemoEmail(user.email)) return null;
  if (exchange.is_demo === 0 && isDemoEmail(user.email)) return null;
  const participant = db
    .prepare(`SELECT * FROM participants WHERE exchange_id = ? AND user_id = ?`)
    .get(exchangeId, userId) as ParticipantRow | undefined;
  if (!participant) return null;
  return { exchange, participant };
}

function loadMatcherState(exchangeId: string) {
  const db = getDb();
  const allParticipants = db
    .prepare(`SELECT * FROM participants WHERE exchange_id = ? ORDER BY joined_at ASC`)
    .all(exchangeId) as ParticipantRow[];
  const activeRows = allParticipants.filter((p) => p.status === 'active');
  const matcherParticipants: MatcherParticipant[] = activeRows.map((p) => ({
    id: p.id,
    name: p.display_name,
  }));

  const restrictionRows = db
    .prepare(`SELECT * FROM restrictions WHERE exchange_id = ? ORDER BY created_at ASC`)
    .all(exchangeId) as RestrictionRow[];
  const matcherRestrictions: MatcherRestriction[] = restrictionRows.map((r) => ({
    giverId: r.giver_participant_id,
    receiverId: r.receiver_participant_id,
    isMutual: r.is_mutual === 1,
    reason: r.reason,
  }));

  return { allParticipants, activeRows, matcherParticipants, restrictionRows, matcherRestrictions };
}

function formatExchangeSummary(e: ExchangeRow) {
  return {
    id: e.id,
    name: e.name,
    budgetCents: e.budget_cents,
    budgetDollars: e.budget_cents / 100,
    currency: e.currency,
    exchangeDate: e.exchange_date,
    inviteCode: e.invite_code,
    organizerId: e.organizer_id,
    status: e.status,
    drawVersion: e.draw_version,
    lastDrawAt: e.last_draw_at,
    lastIssueReason: e.last_issue_reason,
    notes: e.notes,
    isDemo: e.is_demo === 1,
    createdAt: e.created_at,
  };
}

const PRIVATE_DRAW_BLOCKED_REASON =
  'A valid draw is not possible with the current private exclusions. Ask participants to review their list or invite another person.';

const PRIVATE_DRAW_BLOCKED_SUGGESTIONS = [
  'Invite at least one more participant to open up more matching options.',
  'Ask participants who added exclusions to remove one if they feel comfortable.',
];

function sanitizeMatchFailure(failure: { ok: false; code: string; reason: string; suggestions: string[]; blockedParticipantIds: string[] }) {
  if (failure.code === 'TOO_FEW_PARTICIPANTS') {
    return {
      ok: false as const,
      code: failure.code,
      reason: 'Add at least 2 active participants before drawing names.',
      suggestions: ['Share the invitation code so more people can join.'],
      blockedParticipantIds: [] as string[],
    };
  }
  return {
    ok: false as const,
    code: failure.code,
    reason: PRIVATE_DRAW_BLOCKED_REASON,
    suggestions: PRIVATE_DRAW_BLOCKED_SUGGESTIONS,
    blockedParticipantIds: [] as string[],
  };
}

function sanitizeFeasibility(feasibility: ReturnType<typeof checkFeasibility>) {
  if (feasibility.feasible || !feasibility.failure) {
    return { feasible: true };
  }
  return {
    feasible: false,
    failure: sanitizeMatchFailure(feasibility.failure),
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const rawToken = getRawSessionToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.name, u.email, s.expires_at
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as
    | {
        id: string;
        username: string | null;
        name: string;
        email: string;
        expires_at: string;
      }
    | undefined;

  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    if (row) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  req.user = {
    id: row.id,
    username: (row.username && row.username.trim()) || row.email.split('@')[0] || row.name,
    name: row.name,
    email: row.email,
  };
  req.sessionTokenHash = tokenHash;
  next();
}

function getPreviousAssignmentMap(exchangeId: string, drawVersion: number): Record<string, string> {
  if (drawVersion <= 0) return {};
  const db = getDb();
  const rows = db
    .prepare(`SELECT giver_participant_id, receiver_participant_id FROM assignments WHERE exchange_id = ? AND draw_version = ?`)
    .all(exchangeId, drawVersion) as Array<{ giver_participant_id: string; receiver_participant_id: string }>;
  const map: Record<string, string> = {};
  for (const row of rows) {
    map[row.giver_participant_id] = row.receiver_participant_id;
  }
  return map;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Minimal security headers + strict no-cache on API responses so accounts never share cached data
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Vary', 'Authorization, Cookie');
    }
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    getDb();
    res.json({ ok: true, service: 'secret-santa-sorted', database: 'sqlite-local' });
  });

  // Helper to revoke any prior Bearer or cookie session token when logging in or registering a new account.
  function revokeIncomingSession(req: Request): void {
    const tokens = getRequestTokens(req);
    if (tokens.length === 0) return;
    const db = getDb();
    const stmt = db.prepare(`DELETE FROM sessions WHERE token_hash = ?`);
    for (const rawToken of tokens) {
      stmt.run(hashToken(rawToken));
    }
  }

  // --- AUTH (Username & Password only, bcrypt hashed, HttpOnly server-side sessions) ---
  app.post('/api/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }

    const rawUsername = parsed.data.username.trim();
    const normalizedUsername = rawUsername.toLowerCase();
    if (normalizedUsername.startsWith('demo-')) {
      res.status(400).json({ error: 'Please choose a different username.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare(`SELECT id FROM users WHERE LOWER(username) = ?`).get(normalizedUsername);
    if (existing) {
      res.status(409).json({ error: 'That username is already taken. Please choose another.' });
      return;
    }

    revokeIncomingSession(req);

    const userId = generateId();
    const now = new Date().toISOString();
    const displayName = (parsed.data.name || rawUsername).trim();
    // Internal non-personal unique placeholder satisfies legacy email UNIQUE NOT NULL column without dropping existing user data.
    const internalEmail = `${normalizedUsername}.${userId.slice(0, 8)}@user.local`;
    db.prepare(
      `INSERT INTO users (id, username, name, email, password_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(userId, rawUsername, displayName, internalEmail, hashPassword(parsed.data.password), now);

    const token = createUserSession(userId, true);
    setSessionCookie(req, res, token, true);
    res.status(201).json({
      token,
      user: serializeUser({ id: userId, username: rawUsername, name: displayName, email: internalEmail, created_at: now }),
      exchanges: [],
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login credentials.' });
      return;
    }

    const normalizedUsername = parsed.data.username.trim().toLowerCase();
    const rememberMe = Boolean(parsed.data.rememberMe);
    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, username, name, email, password_hash, created_at
         FROM users WHERE LOWER(username) = ?`,
      )
      .get(normalizedUsername) as
      | {
          id: string;
          username: string | null;
          name: string;
          email: string;
          password_hash: string;
          created_at: string;
        }
      | undefined;

    if (!user || isDemoEmail(user.email) || !verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    // Never reuse any prior session token when switching accounts.
    revokeIncomingSession(req);

    const token = createUserSession(user.id, rememberMe);
    setSessionCookie(req, res, token, rememberMe);
    res.json({
      token,
      user: serializeUser(user),
      exchanges: listUserExchanges(user.id),
    });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Enter your username.' });
      return;
    }
    res.json({
      ok: true,
      message: 'Please ask your exchange organizer if you need help accessing your account.',
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    revokeIncomingSession(req);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const db = getDb();
    const full = db
      .prepare(`SELECT id, username, name, email, created_at FROM users WHERE id = ?`)
      .get(user.id) as { id: string; username: string | null; name: string; email: string; created_at: string } | undefined;
    if (!full) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    res.json({
      user: serializeUser(full),
      exchanges: listUserExchanges(full.id),
    });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile update.' });
      return;
    }

    const db = getDb();
    db.prepare(`UPDATE users SET name = ? WHERE id = ?`).run(parsed.data.name, req.user!.id);
    res.json({
      user: {
        id: req.user!.id,
        username: req.user!.username,
        name: parsed.data.name,
      },
    });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password input.' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(req.user!.id) as { password_hash: string } | undefined;

    if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const newHash = hashPassword(parsed.data.newPassword);
    db.transaction(() => {
      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, req.user!.id);
      if (req.sessionTokenHash) {
        db.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`).run(
          req.user!.id,
          req.sessionTokenHash,
        );
      }
    })();

    res.json({ ok: true, message: 'Password updated and other active sessions signed out.' });
  });

  app.post('/api/auth/delete-account', requireAuth, (req: AuthedRequest, res) => {
    const parsed = deleteAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Enter your password to confirm.' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(req.user!.id) as { password_hash: string } | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: 'Password is incorrect.' });
      return;
    }

    db.prepare(`DELETE FROM users WHERE id = ?`).run(req.user!.id);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Global notifications across all exchanges belonging to the authenticated user
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT n.id, n.exchange_id, e.name AS exchange_name, n.type, n.title, n.message, n.is_read, n.created_at
         FROM notifications n
         INNER JOIN participants p ON p.id = n.participant_id
         INNER JOIN exchanges e ON e.id = n.exchange_id
         WHERE p.user_id = ? AND e.is_demo = 0
         ORDER BY n.created_at DESC
         LIMIT 50`,
      )
      .all(req.user!.id) as Array<{
      id: string;
      exchange_id: string;
      exchange_name: string;
      type: string;
      title: string;
      message: string;
      is_read: number;
      created_at: string;
    }>;

    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        exchangeId: n.exchange_id,
        exchangeName: n.exchange_name,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.is_read === 1,
        createdAt: n.created_at,
      })),
    });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare(
      `UPDATE notifications SET is_read = 1
       WHERE participant_id IN (SELECT id FROM participants WHERE user_id = ?)
         AND exchange_id IN (SELECT id FROM exchanges WHERE is_demo = 0)`,
    ).run(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/:notifId/read', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare(
      `UPDATE notifications SET is_read = 1
       WHERE id = ? AND participant_id IN (SELECT id FROM participants WHERE user_id = ?)
         AND exchange_id IN (SELECT id FROM exchanges WHERE is_demo = 0)`,
    ).run(req.params.notifId, req.user!.id);
    res.json({ ok: true });
  });

  // --- OPTIONAL DEMO DATA (STRICTLY SCOPED TO is_demo = 1, never mixed with real users) ---
  app.post('/api/demo/setup', requireAuth, (req: AuthedRequest, res) => {
    if (!isDemoEmail(req.user!.email)) {
      res.status(403).json({ error: 'Demo exchanges are isolated from real user accounts.' });
      return;
    }
    const db = getDb();
    const reset = Boolean(req.body?.reset);
    const seeded = ensureDemoExchange(db, { reset });
    const organizer = db
      .prepare(`SELECT id, name, email FROM users WHERE id = ?`)
      .get(seeded.organizerUserId) as { id: string; name: string; email: string };
    if (req.sessionTokenHash) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
    }
    const token = createUserSession(organizer.id);

    res.json({
      token,
      user: { id: organizer.id, name: organizer.name, email: organizer.email, isDemoUser: true },
      exchangeId: seeded.exchangeId,
      inviteCode: seeded.inviteCode,
      exchanges: listUserExchanges(organizer.id),
    });
  });

  app.get('/api/demo/accounts', requireAuth, (req: AuthedRequest, res) => {
    if (!isDemoEmail(req.user!.email)) {
      res.status(403).json({ error: 'Demo accounts are isolated from real user accounts.' });
      return;
    }
    const db = getDb();
    const demoExchange = db
      .prepare(`SELECT id, name, invite_code, status, draw_version FROM exchanges WHERE is_demo = 1 LIMIT 1`)
      .get() as { id: string; name: string; invite_code: string; status: string; draw_version: number } | undefined;

    if (!demoExchange) {
      res.json({ available: false, accounts: [] });
      return;
    }

    const accounts = db
      .prepare(
        `SELECT p.id AS participant_id, p.display_name, p.role, p.status, u.email,
                (SELECT COUNT(*) FROM notifications n WHERE n.exchange_id = p.exchange_id AND n.participant_id = p.id AND n.is_read = 0) AS unread_count
         FROM participants p
         INNER JOIN users u ON u.id = p.user_id
         WHERE p.exchange_id = ?
         ORDER BY p.role DESC, p.joined_at ASC`,
      )
      .all(demoExchange.id) as Array<{
      participant_id: string;
      display_name: string;
      role: string;
      status: string;
      email: string;
      unread_count: number;
    }>;

    res.json({
      available: true,
      exchangeId: demoExchange.id,
      exchangeName: demoExchange.name,
      accounts: accounts
        .filter((a) => isDemoEmail(a.email))
        .map((a) => ({
          participantId: a.participant_id,
          displayName: a.display_name,
          role: a.role,
          status: a.status,
          unreadCount: a.unread_count,
        })),
    });
  });

  app.post('/api/demo/switch', requireAuth, (req: AuthedRequest, res) => {
    if (!isDemoEmail(req.user!.email)) {
      res.status(403).json({ error: 'Account switching is restricted strictly to demo accounts.' });
      return;
    }
    const parsed = switchDemoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo switch request.' });
      return;
    }

    const db = getDb();
    const exchange = db
      .prepare(`SELECT id, is_demo FROM exchanges WHERE id = ?`)
      .get(parsed.data.exchangeId) as { id: string; is_demo: number } | undefined;

    if (!exchange || exchange.is_demo !== 1) {
      res.status(403).json({ error: 'Account switching is restricted strictly to optional demo exchanges.' });
      return;
    }

    const target = db
      .prepare(
        `SELECT u.id, u.name, u.email
         FROM participants p
         INNER JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND p.exchange_id = ?`,
      )
      .get(parsed.data.participantId, exchange.id) as { id: string; name: string; email: string } | undefined;

    if (!target || !isDemoEmail(target.email)) {
      res.status(403).json({ error: 'Cannot switch to a non-demo user account.' });
      return;
    }

    if (req.sessionTokenHash) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
    }

    const token = createUserSession(target.id);
    res.json({
      token,
      user: { id: target.id, name: target.name, email: target.email, isDemoUser: true },
      exchanges: listUserExchanges(target.id),
    });
  });

  app.post('/api/demo/reset', requireAuth, (req: AuthedRequest, res) => {
    if (!isDemoEmail(req.user!.email)) {
      res.status(403).json({ error: 'Demo reset is isolated from real user accounts.' });
      return;
    }
    const db = getDb();
    const seeded = ensureDemoExchange(db, { reset: true });
    const organizer = db
      .prepare(`SELECT id, name, email FROM users WHERE id = ?`)
      .get(seeded.organizerUserId) as { id: string; name: string; email: string };
    if (req.sessionTokenHash) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
    }
    const token = createUserSession(organizer.id);

    res.json({
      token,
      user: { id: organizer.id, name: organizer.name, email: organizer.email, isDemoUser: true },
      exchangeId: seeded.exchangeId,
      exchanges: listUserExchanges(organizer.id),
    });
  });

  // --- EXCHANGES ---
  app.get('/api/exchanges', requireAuth, (req: AuthedRequest, res) => {
    res.json({ exchanges: listUserExchanges(req.user!.id) });
  });

  app.post('/api/exchanges', requireAuth, (req: AuthedRequest, res) => {
    const parsed = createExchangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid exchange details.' });
      return;
    }

    const db = getDb();
    const user = req.user!;
    const now = new Date().toISOString();
    const exchangeId = generateId();
    const participantId = generateId();

    let inviteCode = generateInviteCode();
    for (let i = 0; i < 10; i++) {
      const exists = db.prepare(`SELECT 1 FROM exchanges WHERE invite_code = ?`).get(inviteCode);
      if (!exists) break;
      inviteCode = generateInviteCode();
    }

    const createTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO exchanges (id, name, budget_cents, currency, exchange_date, invite_code, organizer_id, status, draw_version, notes, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, 0, ?)`,
      ).run(
        exchangeId,
        parsed.data.name,
        Math.round(parsed.data.budgetDollars * 100),
        parsed.data.currency,
        parsed.data.exchangeDate,
        inviteCode,
        user.id,
        parsed.data.notes ?? '',
        now,
      );

      db.prepare(
        `INSERT INTO participants (id, exchange_id, user_id, display_name, role, status, joined_at)
         VALUES (?, ?, ?, ?, 'organizer', 'active', ?)`,
      ).run(participantId, exchangeId, user.id, parsed.data.displayName || user.name, now);

      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'exchange_created', ?, 0, 1, ?)`,
      ).run(generateId(), exchangeId, `Exchange "${parsed.data.name}" created.`, now);
    });

    createTx();

    const exchange = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(exchangeId) as ExchangeRow;
    res.status(201).json({
      exchange: formatExchangeSummary(exchange),
      participantId,
      exchanges: listUserExchanges(user.id),
    });
  });

  app.post('/api/exchanges/join', requireAuth, (req: AuthedRequest, res) => {
    const parsed = joinExchangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Enter a valid invitation code.' });
      return;
    }

    const normalizedCode = parsed.data.inviteCode.trim().toUpperCase();
    const db = getDb();
    const exchange = db
      .prepare(`SELECT * FROM exchanges WHERE UPPER(invite_code) = ?`)
      .get(normalizedCode) as ExchangeRow | undefined;

    if (!exchange) {
      res.status(404).json({ error: 'Invalid invitation code. Please double-check with your organizer.' });
      return;
    }

    const user = req.user!;
    // Keep demo exchanges strictly isolated from real user accounts.
    if (exchange.is_demo === 1 && !isDemoEmail(user.email)) {
      res.status(404).json({ error: 'Invalid invitation code. Please double-check with your organizer.' });
      return;
    }
    if (exchange.is_demo === 0 && isDemoEmail(user.email)) {
      res.status(403).json({ error: 'Demo accounts cannot join real exchanges.' });
      return;
    }
    const existingMember = db
      .prepare(`SELECT id, status FROM participants WHERE exchange_id = ? AND user_id = ?`)
      .get(exchange.id, user.id) as { id: string; status: string } | undefined;

    if (existingMember) {
      res.status(409).json({
        error: 'You have already joined this exchange.',
        exchangeId: exchange.id,
      });
      return;
    }

    const participantId = generateId();
    const now = new Date().toISOString();
    const displayName = parsed.data.displayName || user.name;

    db.transaction(() => {
      db.prepare(
        `INSERT INTO participants (id, exchange_id, user_id, display_name, role, status, joined_at)
         VALUES (?, ?, ?, ?, 'participant', 'active', ?)`,
      ).run(participantId, exchange.id, user.id, displayName, now);

      db.prepare(
        `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
         VALUES (?, ?, ?, 'exchange_joined', ?, ?, 0, ?)`,
      ).run(
        generateId(),
        exchange.id,
        participantId,
        `Welcome to ${exchange.name}`,
        'You successfully joined the exchange. Add a few gift ideas to your private wishlist while everyone gathers.',
        now,
      );

      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'participant_joined', ?, ?, 1, ?)`,
      ).run(
        generateId(),
        exchange.id,
        `${displayName} joined the exchange.`,
        exchange.draw_version,
        now,
      );
    })();

    res.status(201).json({
      exchange: formatExchangeSummary(exchange),
      participantId,
      exchanges: listUserExchanges(user.id),
    });
  });

  app.get('/api/exchanges/:id', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found or you are not a participant.' });
      return;
    }

    const db = getDb();
    const { exchange, participant } = membership;
    const { allParticipants, activeRows, matcherParticipants, restrictionRows, matcherRestrictions } =
      loadMatcherState(exchange.id);

    const feasibility = sanitizeFeasibility(checkFeasibility(matcherParticipants, matcherRestrictions));
    const myWishlistCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM wishlists WHERE participant_id = ?`).get(participant.id) as { cnt: number }
    ).cnt;

    const unreadNotifications = (
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE exchange_id = ? AND participant_id = ? AND is_read = 0`)
        .get(exchange.id, participant.id) as { cnt: number }
    ).cnt;

    const hasAssignment =
      exchange.draw_version > 0 &&
      participant.status === 'active' &&
      Boolean(
        db
          .prepare(
            `SELECT 1 FROM assignments WHERE exchange_id = ? AND draw_version = ? AND giver_participant_id = ?`,
          )
          .get(exchange.id, exchange.draw_version, participant.id),
      );

    res.json({
      exchange: formatExchangeSummary(exchange),
      myParticipant: {
        id: participant.id,
        displayName: participant.display_name,
        role: participant.role,
        status: participant.status,
        joinedAt: participant.joined_at,
        withdrawnAt: participant.withdrawn_at,
        wishlistCount: myWishlistCount,
        hasAssignment,
      },
      stats: {
        activeParticipants: activeRows.length,
        withdrawnParticipants: allParticipants.length - activeRows.length,
        restrictionCount: restrictionRows.filter(
          (r) => r.created_by_user_id === req.user!.id && r.giver_participant_id === participant.id,
        ).length,
        unreadNotifications,
      },
      feasibility,
    });
  });

  app.patch('/api/exchanges/:id', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can update exchange settings.' });
      return;
    }

    const parsed = updateExchangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid exchange update.' });
      return;
    }

    const db = getDb();
    const cur = membership.exchange;
    const nextName = parsed.data.name ?? cur.name;
    const nextBudget = parsed.data.budgetDollars !== undefined ? Math.round(parsed.data.budgetDollars * 100) : cur.budget_cents;
    const nextCurrency = parsed.data.currency ?? cur.currency;
    const nextDate = parsed.data.exchangeDate ?? cur.exchange_date;
    const nextNotes = parsed.data.notes ?? cur.notes;

    const dateChanged = nextDate !== cur.exchange_date;
    const budgetChanged = nextBudget !== cur.budget_cents || nextCurrency !== cur.currency;
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(
        `UPDATE exchanges SET name = ?, budget_cents = ?, currency = ?, exchange_date = ?, notes = ? WHERE id = ?`,
      ).run(nextName, nextBudget, nextCurrency, nextDate, nextNotes, cur.id);

      if (dateChanged || budgetChanged) {
        const changes: string[] = [];
        if (budgetChanged) changes.push(`budget to ${nextCurrency} ${(nextBudget / 100).toFixed(0)}`);
        if (dateChanged) changes.push(`exchange date to ${nextDate}`);
        const msg = `The organizer updated the ${changes.join(' and ')} for ${nextName}.`;
        const activeMembers = db
          .prepare(`SELECT id FROM participants WHERE exchange_id = ? AND status = 'active'`)
          .all(cur.id) as Array<{ id: string }>;
        const insertNotif = db.prepare(
          `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
           VALUES (?, ?, ?, 'exchange_updated', 'Exchange details updated', ?, 0, ?)`,
        );
        for (const m of activeMembers) {
          insertNotif.run(generateId(), cur.id, m.id, msg, now);
        }
        db.prepare(
          `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
           VALUES (?, ?, 'exchange_updated', ?, ?, ?, ?)`,
        ).run(generateId(), cur.id, msg, cur.draw_version, activeMembers.length, now);
      }
    })();

    const updated = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(cur.id) as ExchangeRow;
    res.json({ exchange: formatExchangeSummary(updated) });
  });

  app.post('/api/exchanges/:id/regenerate-code', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can regenerate the invitation code.' });
      return;
    }

    const db = getDb();
    let newCode = generateInviteCode();
    for (let i = 0; i < 10; i++) {
      const exists = db.prepare(`SELECT 1 FROM exchanges WHERE invite_code = ?`).get(newCode);
      if (!exists) break;
      newCode = generateInviteCode();
    }

    db.prepare(`UPDATE exchanges SET invite_code = ? WHERE id = ?`).run(newCode, membership.exchange.id);
    res.json({ inviteCode: newCode });
  });

  app.delete('/api/exchanges/:id', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can delete this exchange.' });
      return;
    }

    const db = getDb();
    db.prepare(`DELETE FROM exchanges WHERE id = ?`).run(membership.exchange.id);
    res.json({ ok: true, exchanges: listUserExchanges(req.user!.id) });
  });

  // --- PARTICIPANTS (NEVER exposes private wishlist contents or assignments) ---
  app.get('/api/exchanges/:id/participants', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    const rows = db
      .prepare(
        `SELECT p.id, p.user_id, p.display_name, p.role, p.status, p.joined_at, p.withdrawn_at, u.email,
                (SELECT COUNT(*) FROM wishlists w WHERE w.participant_id = p.id) AS wishlist_count
         FROM participants p
         INNER JOIN users u ON u.id = p.user_id
         WHERE p.exchange_id = ?
         ORDER BY p.status ASC, p.role DESC, p.joined_at ASC`,
      )
      .all(membership.exchange.id) as Array<{
      id: string;
      user_id: string;
      display_name: string;
      role: string;
      status: string;
      joined_at: string;
      withdrawn_at: string | null;
      email: string;
      wishlist_count: number;
    }>;

    // Never leak demo participants into real exchanges.
    const allRealRows =
      membership.exchange.is_demo === 0 ? rows.filter((r) => !isDemoEmail(r.email)) : rows;

    const totalCount = allRealRows.length;
    const activeCount = allRealRows.filter((r) => r.status === 'active').length;
    const withdrawnCount = totalCount - activeCount;

    const searchQuery = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';

    let filteredRows = allRealRows;
    if (statusFilter === 'active' || statusFilter === 'withdrawn') {
      filteredRows = filteredRows.filter((r) => r.status === statusFilter);
    }
    if (searchQuery) {
      filteredRows = filteredRows.filter((r) => r.display_name.toLowerCase().includes(searchQuery));
    }

    const filteredCount = filteredRows.length;
    const rawPage = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : NaN;
    const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : NaN;

    let pagedRows = filteredRows;
    let page = 1;
    let limit = Math.max(filteredCount, 1);
    let totalPages = 1;

    if (Number.isFinite(rawPage) && rawPage > 0 && Number.isFinite(rawLimit) && rawLimit > 0) {
      limit = Math.min(rawLimit, 200);
      totalPages = Math.max(1, Math.ceil(filteredCount / limit));
      page = Math.min(rawPage, totalPages);
      const start = (page - 1) * limit;
      pagedRows = filteredRows.slice(start, start + limit);
    }

    res.json({
      participants: pagedRows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        role: r.role,
        status: r.status,
        joinedAt: r.joined_at,
        withdrawnAt: r.withdrawn_at,
        wishlistCount: r.wishlist_count,
        isMe: r.user_id === req.user!.id,
      })),
      totalCount,
      activeCount,
      withdrawnCount,
      filteredCount,
      page,
      limit,
      totalPages,
    });
  });

  // --- LATE DROPOUT & SAFE ATOMIC REDRAW ---
  app.post('/api/exchanges/:id/participants/:participantId/withdraw', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const targetId = req.params.participantId;
    const isOrganizer = membership.participant.role === 'organizer';
    const isSelf = targetId === membership.participant.id;

    if (!isOrganizer && !isSelf) {
      res.status(403).json({ error: 'You can only withdraw yourself unless you are the organizer.' });
      return;
    }

    const db = getDb();
    const exchangeId = membership.exchange.id;

    const withdrawTx = db.transaction(() => {
      const target = db
        .prepare(`SELECT * FROM participants WHERE id = ? AND exchange_id = ?`)
        .get(targetId, exchangeId) as ParticipantRow | undefined;

      if (!target) {
        return { httpStatus: 404, body: { error: 'Participant not found.' } };
      }
      if (target.status === 'withdrawn') {
        return { httpStatus: 409, body: { error: 'This participant has already withdrawn.' } };
      }

      const freshExchange = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(exchangeId) as ExchangeRow;
      const now = new Date().toISOString();

      db.prepare(`UPDATE participants SET status = 'withdrawn', withdrawn_at = ? WHERE id = ?`).run(now, targetId);

      // If no draw has occurred yet, just record the withdrawal cleanly.
      if (freshExchange.draw_version === 0) {
        db.prepare(
          `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
           VALUES (?, ?, 'participant_withdrew', ?, 0, 1, ?)`,
        ).run(generateId(), exchangeId, `${target.display_name} withdrew before the draw.`, now);

        return {
          httpStatus: 200,
          body: {
            ok: true,
            withdrawnName: target.display_name,
            redrawAttempted: false,
            redrawSucceeded: true,
            changedCount: 0,
            preservedCount: 0,
          },
        };
      }

      // A draw already exists -> perform minimal-change safe redraw!
      const prevMap = getPreviousAssignmentMap(exchangeId, freshExchange.draw_version);
      const { activeRows, matcherParticipants, matcherRestrictions } = loadMatcherState(exchangeId);

      const matchResult = solveSecretSanta({
        participants: matcherParticipants,
        restrictions: matcherRestrictions,
        previousAssignments: prevMap,
      });

      if (!matchResult.ok) {
        const safeIssue = sanitizeMatchFailure(matchResult);
        // Keep the exchange safe: DO NOT write partial or duplicate assignments.
        // Mark exchange as needs_attention so the group can adjust exclusions and retry.
        db.prepare(`UPDATE exchanges SET status = 'needs_attention', last_issue_reason = ? WHERE id = ?`).run(
          safeIssue.reason,
          exchangeId,
        );

        const orgParticipant = db
          .prepare(`SELECT id FROM participants WHERE exchange_id = ? AND role = 'organizer' LIMIT 1`)
          .get(exchangeId) as { id: string } | undefined;

        if (orgParticipant) {
          db.prepare(
            `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
             VALUES (?, ?, ?, 'redraw_failed', 'Redraw needs attention', ?, 0, ?)`,
          ).run(
            generateId(),
            exchangeId,
            orgParticipant.id,
            `A participant withdrew, and a valid replacement draw could not be created yet. ${safeIssue.reason}`,
            now,
          );
        }

        db.prepare(
          `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
           VALUES (?, ?, 'redraw_blocked', ?, ?, 0, ?)`,
        ).run(
          generateId(),
          exchangeId,
          `${target.display_name} withdrew. Automatic redraw could not finish yet; previous valid assignments were left untouched.`,
          freshExchange.draw_version,
          now,
        );

        return {
          httpStatus: 200,
          body: {
            ok: true,
            withdrawnName: target.display_name,
            redrawAttempted: true,
            redrawSucceeded: false,
            changedCount: 0,
            preservedCount: 0,
            issue: safeIssue,
          },
        };
      }

      // Valid minimal-change redraw found! Commit atomically as draw_version + 1.
      const nextVersion = freshExchange.draw_version + 1;
      const insertAssignment = db.prepare(
        `INSERT INTO assignments (id, exchange_id, draw_version, giver_participant_id, receiver_participant_id, assigned_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );

      for (const [giverId, receiverId] of Object.entries(matchResult.assignments)) {
        insertAssignment.run(generateId(), exchangeId, nextVersion, giverId, receiverId, now);
      }

      db.prepare(
        `UPDATE exchanges SET status = 'drawn', draw_version = ?, last_draw_at = ?, last_issue_reason = NULL WHERE id = ?`,
      ).run(nextVersion, now, exchangeId);

      // Privacy invariant: notify ONLY participants whose own assignment actually changed.
      // Never disclose who the withdrawn person had or any other pair!
      const insertNotification = db.prepare(
        `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
         VALUES (?, ?, ?, 'assignment_changed', 'Your assignment has been updated', ?, 0, ?)`,
      );

      for (const changedGiverId of matchResult.changedGiverIds) {
        insertNotification.run(
          generateId(),
          exchangeId,
          changedGiverId,
          'Someone left the exchange, so your private Secret Santa assignment was safely updated. Open My Assignment to check who you are buying for.',
          now,
        );
      }

      // Aggregate-only audit event — zero pairings exposed.
      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'safe_redraw', ?, ?, ?, ?)`,
      ).run(
        generateId(),
        exchangeId,
        `${target.display_name} withdrew. Draw #${nextVersion} completed across ${activeRows.length} active participants (${matchResult.changedCount} updated, ${matchResult.preservedCount} unchanged).`,
        nextVersion,
        matchResult.changedCount,
        now,
      );

      return {
        httpStatus: 200,
        body: {
          ok: true,
          withdrawnName: target.display_name,
          redrawAttempted: true,
          redrawSucceeded: true,
          drawVersion: nextVersion,
          changedCount: matchResult.changedCount,
          preservedCount: matchResult.preservedCount,
          strategy: matchResult.strategy,
        },
      };
    });

    const outcome = withdrawTx();
    res.status(outcome.httpStatus).json(outcome.body);
  });

  app.post('/api/exchanges/:id/participants/:participantId/reinstate', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can reinstate a participant.' });
      return;
    }

    const db = getDb();
    const target = db
      .prepare(`SELECT * FROM participants WHERE id = ? AND exchange_id = ?`)
      .get(req.params.participantId, membership.exchange.id) as ParticipantRow | undefined;

    if (!target) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (target.status === 'active') {
      res.status(409).json({ error: 'Participant is already active.' });
      return;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`UPDATE participants SET status = 'active', withdrawn_at = NULL WHERE id = ?`).run(target.id);
      if (membership.exchange.draw_version > 0) {
        db.prepare(`UPDATE exchanges SET status = 'needs_attention', last_issue_reason = ? WHERE id = ?`).run(
          `${target.display_name} was reinstated. Run a safe redraw to include them in the gift assignments.`,
          membership.exchange.id,
        );
      }
      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'participant_reinstated', ?, ?, 1, ?)`,
      ).run(
        generateId(),
        membership.exchange.id,
        `${target.display_name} was reinstated as active.`,
        membership.exchange.draw_version,
        now,
      );
    })();

    res.json({ ok: true });
  });

  // --- WISHLISTS (Strictly Private) ---
  app.get('/api/exchanges/:id/wishlists/mine', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    const db = getDb();
    const items = db
      .prepare(
        `SELECT id, title, description, link, price_hint, created_at, updated_at
         FROM wishlists WHERE exchange_id = ? AND participant_id = ? ORDER BY created_at DESC`,
      )
      .all(membership.exchange.id, membership.participant.id) as Array<{
      id: string;
      title: string;
      description: string;
      link: string | null;
      price_hint: string;
      created_at: string;
      updated_at: string;
    }>;

    res.json({
      items: items.map((i) => ({
        id: i.id,
        title: i.title,
        description: i.description,
        link: i.link,
        priceHint: i.price_hint,
        createdAt: i.created_at,
        updatedAt: i.updated_at,
      })),
    });
  });

  app.get('/api/exchanges/:id/wishlists/:participantId', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const targetParticipantId = req.params.participantId;
    const isSelf = targetParticipantId === membership.participant.id;

    const db = getDb();
    let isAssignedGiver = false;
    if (!isSelf && membership.exchange.draw_version > 0 && membership.participant.status === 'active') {
      const assignment = db
        .prepare(
          `SELECT 1 FROM assignments
           WHERE exchange_id = ? AND draw_version = ? AND giver_participant_id = ? AND receiver_participant_id = ?`,
        )
        .get(
          membership.exchange.id,
          membership.exchange.draw_version,
          membership.participant.id,
          targetParticipantId,
        );
      isAssignedGiver = Boolean(assignment);
    }

    // Strict authorization: nobody else (not even the organizer) can read a private wishlist.
    if (!isSelf && !isAssignedGiver) {
      res.status(403).json({
        error: 'This wishlist is private. Only the participant and their assigned Secret Santa can view it.',
      });
      return;
    }

    const items = db
      .prepare(
        `SELECT id, title, description, link, price_hint, created_at, updated_at
         FROM wishlists WHERE exchange_id = ? AND participant_id = ? ORDER BY created_at DESC`,
      )
      .all(membership.exchange.id, targetParticipantId) as Array<{
      id: string;
      title: string;
      description: string;
      link: string | null;
      price_hint: string;
      created_at: string;
      updated_at: string;
    }>;

    res.json({
      items: items.map((i) => ({
        id: i.id,
        title: i.title,
        description: i.description,
        link: i.link,
        priceHint: i.price_hint,
        createdAt: i.created_at,
        updatedAt: i.updated_at,
      })),
    });
  });

  app.post('/api/exchanges/:id/wishlists', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const parsed = wishlistItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid wishlist item.' });
      return;
    }

    let safeLink: string | null = null;
    if (parsed.data.link && parsed.data.link.trim().length > 0) {
      safeLink = sanitizeExternalUrl(parsed.data.link);
      if (!safeLink) {
        res.status(400).json({ error: 'Gift links must start with http:// or https://.' });
        return;
      }
    }

    const db = getDb();
    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO wishlists (id, exchange_id, participant_id, title, description, link, price_hint, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      membership.exchange.id,
      membership.participant.id,
      parsed.data.title,
      parsed.data.description,
      safeLink,
      parsed.data.priceHint,
      now,
      now,
    );

    res.status(201).json({
      item: {
        id,
        title: parsed.data.title,
        description: parsed.data.description,
        link: safeLink,
        priceHint: parsed.data.priceHint,
        createdAt: now,
        updatedAt: now,
      },
    });
  });

  app.patch('/api/exchanges/:id/wishlists/:itemId', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const parsed = wishlistItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid wishlist item.' });
      return;
    }

    let safeLink: string | null = null;
    if (parsed.data.link && parsed.data.link.trim().length > 0) {
      safeLink = sanitizeExternalUrl(parsed.data.link);
      if (!safeLink) {
        res.status(400).json({ error: 'Gift links must start with http:// or https://.' });
        return;
      }
    }

    const db = getDb();
    const existing = db
      .prepare(`SELECT id, participant_id FROM wishlists WHERE id = ? AND exchange_id = ?`)
      .get(req.params.itemId, membership.exchange.id) as { id: string; participant_id: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Wishlist item not found.' });
      return;
    }
    if (existing.participant_id !== membership.participant.id) {
      res.status(403).json({ error: 'You can only edit your own wishlist items.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE wishlists SET title = ?, description = ?, link = ?, price_hint = ?, updated_at = ? WHERE id = ?`,
    ).run(parsed.data.title, parsed.data.description, safeLink, parsed.data.priceHint, now, existing.id);

    res.json({
      item: {
        id: existing.id,
        title: parsed.data.title,
        description: parsed.data.description,
        link: safeLink,
        priceHint: parsed.data.priceHint,
        updatedAt: now,
      },
    });
  });

  app.delete('/api/exchanges/:id/wishlists/:itemId', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(`SELECT id, participant_id FROM wishlists WHERE id = ? AND exchange_id = ?`)
      .get(req.params.itemId, membership.exchange.id) as { id: string; participant_id: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Wishlist item not found.' });
      return;
    }
    if (existing.participant_id !== membership.participant.id) {
      res.status(403).json({ error: 'You can only remove your own wishlist items.' });
      return;
    }

    db.prepare(`DELETE FROM wishlists WHERE id = ?`).run(existing.id);
    res.json({ ok: true });
  });

  // --- PRIVATE EXCLUSIONS ("People I don't want to draw") ---
  app.get('/api/exchanges/:id/restrictions', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const { allParticipants, matcherParticipants, restrictionRows, matcherRestrictions } = loadMatcherState(
      membership.exchange.id,
    );
    const nameMap = new Map(allParticipants.map((p) => [p.id, p.display_name]));

    // Strictly private: every user (including the organizer) sees ONLY exclusions they created for themselves.
    const mine = restrictionRows.filter(
      (r) => r.created_by_user_id === req.user!.id && r.giver_participant_id === membership.participant.id,
    );

    const feasibility = sanitizeFeasibility(checkFeasibility(matcherParticipants, matcherRestrictions));

    res.json({
      restrictions: mine.map((r) => ({
        id: r.id,
        giverParticipantId: r.giver_participant_id,
        giverName: nameMap.get(r.giver_participant_id) ?? 'Unknown',
        receiverParticipantId: r.receiver_participant_id,
        receiverName: nameMap.get(r.receiver_participant_id) ?? 'Unknown',
        isMutual: false,
        reason: '',
        canDelete: true,
        createdAt: r.created_at,
      })),
      feasibility,
    });
  });

  app.post('/api/exchanges/:id/restrictions', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const parsed = restrictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid exclusion.' });
      return;
    }

    const { giverParticipantId: requestedGiver, receiverParticipantId } = parsed.data;
    if (requestedGiver && requestedGiver !== membership.participant.id) {
      res.status(403).json({ error: 'You can only manage your own private exclusions.' });
      return;
    }

    const giverParticipantId = membership.participant.id;
    if (giverParticipantId === receiverParticipantId) {
      res.status(400).json({ error: 'You can never draw yourself — choose someone else.' });
      return;
    }

    const db = getDb();
    const g = db
      .prepare(`SELECT id, display_name FROM participants WHERE id = ? AND exchange_id = ?`)
      .get(giverParticipantId, membership.exchange.id) as { id: string; display_name: string } | undefined;
    const r = db
      .prepare(`SELECT id, display_name, status FROM participants WHERE id = ? AND exchange_id = ?`)
      .get(receiverParticipantId, membership.exchange.id) as
      | { id: string; display_name: string; status: string }
      | undefined;

    if (!g || !r) {
      res.status(404).json({ error: 'That participant does not belong to this exchange.' });
      return;
    }
    if (r.status !== 'active') {
      res.status(400).json({ error: 'Only active participants can be added to your exclusion list.' });
      return;
    }

    const id = generateId();
    const now = new Date().toISOString();
    // Enforce duplicate check and hard maximum of 1 exclusion per participant atomically.
    const insertResult = db.transaction((): 'duplicate' | 'limit' | 'ok' => {
      const duplicate = db
        .prepare(
          `SELECT id FROM restrictions
           WHERE exchange_id = ? AND giver_participant_id = ? AND receiver_participant_id = ?`,
        )
        .get(membership.exchange.id, giverParticipantId, receiverParticipantId) as { id: string } | undefined;

      if (duplicate) {
        return 'duplicate';
      }

      const existingCount = db
        .prepare(
          `SELECT COUNT(*) AS count FROM restrictions
           WHERE exchange_id = ? AND giver_participant_id = ?`,
        )
        .get(membership.exchange.id, giverParticipantId) as { count: number };

      if (existingCount.count >= 1) {
        return 'limit';
      }

      // Private exclusions are always personal & one-way (A won't draw B).
      db.prepare(
        `INSERT INTO restrictions (id, exchange_id, giver_participant_id, receiver_participant_id, is_mutual, reason, created_by_user_id, created_at)
         VALUES (?, ?, ?, ?, 0, '', ?, ?)`,
      ).run(id, membership.exchange.id, giverParticipantId, receiverParticipantId, req.user!.id, now);
      return 'ok';
    })();

    if (insertResult === 'duplicate') {
      res.status(409).json({ error: 'You have already added this person.' });
      return;
    }
    if (insertResult === 'limit') {
      res.status(409).json({
        error: 'You can exclude up to 1 person. Remove your current exclusion to pick someone else.',
      });
      return;
    }

    const { matcherParticipants, matcherRestrictions } = loadMatcherState(membership.exchange.id);
    const feasibility = sanitizeFeasibility(checkFeasibility(matcherParticipants, matcherRestrictions));

    res.status(201).json({
      restriction: {
        id,
        giverParticipantId,
        giverName: g.display_name,
        receiverParticipantId,
        receiverName: r.display_name,
        isMutual: false,
        reason: '',
        canDelete: true,
        createdAt: now,
      },
      feasibility,
    });
  });

  app.delete('/api/exchanges/:id/restrictions/:restrictionId', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(`SELECT * FROM restrictions WHERE id = ? AND exchange_id = ?`)
      .get(req.params.restrictionId, membership.exchange.id) as RestrictionRow | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Exclusion not found.' });
      return;
    }

    // Strictly private: even organizers cannot delete another participant's exclusion.
    if (existing.created_by_user_id !== req.user!.id || existing.giver_participant_id !== membership.participant.id) {
      res.status(403).json({ error: 'You can only remove your own exclusions.' });
      return;
    }

    db.prepare(`DELETE FROM restrictions WHERE id = ?`).run(existing.id);

    const { matcherParticipants, matcherRestrictions } = loadMatcherState(membership.exchange.id);
    const feasibility = sanitizeFeasibility(checkFeasibility(matcherParticipants, matcherRestrictions));

    res.json({ ok: true, feasibility });
  });

  // --- DRAW & REDRAW ---
  app.get('/api/exchanges/:id/draw-status', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    const { activeRows, restrictionRows, matcherParticipants, matcherRestrictions } = loadMatcherState(
      membership.exchange.id,
    );
    const feasibility = sanitizeFeasibility(checkFeasibility(matcherParticipants, matcherRestrictions));
    const events = db
      .prepare(
        `SELECT id, event_type, summary, draw_version, affected_count, created_at
         FROM exchange_events WHERE exchange_id = ? ORDER BY created_at DESC LIMIT 20`,
      )
      .all(membership.exchange.id) as Array<{
      id: string;
      event_type: string;
      summary: string;
      draw_version: number | null;
      affected_count: number | null;
      created_at: string;
    }>;

    res.json({
      status: membership.exchange.status,
      drawVersion: membership.exchange.draw_version,
      lastDrawAt: membership.exchange.last_draw_at,
      lastIssueReason: membership.exchange.last_issue_reason,
      activeParticipantCount: activeRows.length,
      restrictionCount: restrictionRows.filter(
        (r) => r.created_by_user_id === req.user!.id && r.giver_participant_id === membership.participant.id,
      ).length,
      feasibility,
      events: events.map((ev) => ({
        id: ev.id,
        eventType: ev.event_type,
        summary: ev.summary,
        drawVersion: ev.draw_version,
        affectedCount: ev.affected_count,
        createdAt: ev.created_at,
      })),
    });
  });

  app.post('/api/exchanges/:id/draw', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can run the Secret Santa draw.' });
      return;
    }

    const db = getDb();
    const exchangeId = membership.exchange.id;

    const forceFresh = Boolean(req.body?.forceFresh);
    const runDrawTx = db.transaction(() => {
      const freshExchange = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(exchangeId) as ExchangeRow;
      if (freshExchange.draw_version > 0 && !forceFresh && freshExchange.status === 'drawn') {
        return {
          httpStatus: 409,
          body: {
            error: `Draw #${freshExchange.draw_version} is already active. Use the safe redraw action for updates or confirm a fresh draw.`,
          },
        };
      }
      const { activeRows, matcherParticipants, matcherRestrictions } = loadMatcherState(exchangeId);

      const matchResult = solveSecretSanta({
        participants: matcherParticipants,
        restrictions: matcherRestrictions,
      });

      if (!matchResult.ok) {
        const safeFailure = sanitizeMatchFailure(matchResult);
        db.prepare(`UPDATE exchanges SET last_issue_reason = ? WHERE id = ?`).run(safeFailure.reason, exchangeId);
        return { httpStatus: 400, body: { error: safeFailure.reason, failure: safeFailure } };
      }

      const nextVersion = freshExchange.draw_version + 1;
      const now = new Date().toISOString();
      const insertAssignment = db.prepare(
        `INSERT INTO assignments (id, exchange_id, draw_version, giver_participant_id, receiver_participant_id, assigned_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const [giverId, receiverId] of Object.entries(matchResult.assignments)) {
        insertAssignment.run(generateId(), exchangeId, nextVersion, giverId, receiverId, now);
      }

      db.prepare(
        `UPDATE exchanges SET status = 'drawn', draw_version = ?, last_draw_at = ?, last_issue_reason = NULL WHERE id = ?`,
      ).run(nextVersion, now, exchangeId);

      const insertNotif = db.prepare(
        `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
         VALUES (?, ?, ?, 'draw_ready', 'Your Secret Santa match is ready', ?, 0, ?)`,
      );
      for (const p of activeRows) {
        insertNotif.run(
          generateId(),
          exchangeId,
          p.id,
          `Draw #${nextVersion} is complete. Open My Assignment to privately reveal who you are buying a gift for.`,
          now,
        );
      }

      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'draw_completed', ?, ?, ?, ?)`,
      ).run(
        generateId(),
        exchangeId,
        `Draw #${nextVersion} generated valid assignments for ${activeRows.length} participants with all restrictions respected.`,
        nextVersion,
        activeRows.length,
        now,
      );

      // Privacy invariant: NEVER return the assignment pairs!
      return {
        httpStatus: 200,
        body: {
          ok: true,
          drawVersion: nextVersion,
          participantCount: activeRows.length,
          lastDrawAt: now,
          message: `Valid Secret Santa draw #${nextVersion} completed for ${activeRows.length} participants. Each person can now reveal only their own match.`,
        },
      };
    });

    const outcome = runDrawTx();
    res.status(outcome.httpStatus).json(outcome.body);
  });

  app.post('/api/exchanges/:id/redraw', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (membership.participant.role !== 'organizer') {
      res.status(403).json({ error: 'Only the organizer can run a safe redraw.' });
      return;
    }

    const db = getDb();
    const exchangeId = membership.exchange.id;

    const runRedrawTx = db.transaction(() => {
      const freshExchange = db.prepare(`SELECT * FROM exchanges WHERE id = ?`).get(exchangeId) as ExchangeRow;
      const prevMap = getPreviousAssignmentMap(exchangeId, freshExchange.draw_version);
      const { activeRows, matcherParticipants, matcherRestrictions } = loadMatcherState(exchangeId);

      const matchResult = solveSecretSanta({
        participants: matcherParticipants,
        restrictions: matcherRestrictions,
        previousAssignments: prevMap,
      });

      if (!matchResult.ok) {
        const safeFailure = sanitizeMatchFailure(matchResult);
        db.prepare(`UPDATE exchanges SET status = 'needs_attention', last_issue_reason = ? WHERE id = ?`).run(
          safeFailure.reason,
          exchangeId,
        );
        return { httpStatus: 400, body: { error: safeFailure.reason, failure: safeFailure } };
      }

      const nextVersion = freshExchange.draw_version + 1;
      const now = new Date().toISOString();
      const insertAssignment = db.prepare(
        `INSERT INTO assignments (id, exchange_id, draw_version, giver_participant_id, receiver_participant_id, assigned_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const [giverId, receiverId] of Object.entries(matchResult.assignments)) {
        insertAssignment.run(generateId(), exchangeId, nextVersion, giverId, receiverId, now);
      }

      db.prepare(
        `UPDATE exchanges SET status = 'drawn', draw_version = ?, last_draw_at = ?, last_issue_reason = NULL WHERE id = ?`,
      ).run(nextVersion, now, exchangeId);

      const insertNotif = db.prepare(
        `INSERT INTO notifications (id, exchange_id, participant_id, type, title, message, is_read, created_at)
         VALUES (?, ?, ?, 'assignment_changed', 'Your assignment has been updated', ?, 0, ?)`,
      );
      for (const gid of matchResult.changedGiverIds) {
        insertNotif.run(
          generateId(),
          exchangeId,
          gid,
          'The exchange assignments were safely recalculated. Open My Assignment to view your updated recipient.',
          now,
        );
      }

      db.prepare(
        `INSERT INTO exchange_events (id, exchange_id, event_type, summary, draw_version, affected_count, created_at)
         VALUES (?, ?, 'safe_redraw', ?, ?, ?, ?)`,
      ).run(
        generateId(),
        exchangeId,
        `Safe redraw #${nextVersion} completed across ${activeRows.length} active participants (${matchResult.changedCount} updated, ${matchResult.preservedCount} unchanged).`,
        nextVersion,
        matchResult.changedCount,
        now,
      );

      return {
        httpStatus: 200,
        body: {
          ok: true,
          drawVersion: nextVersion,
          changedCount: matchResult.changedCount,
          preservedCount: matchResult.preservedCount,
          strategy: matchResult.strategy,
          lastDrawAt: now,
        },
      };
    });

    const outcome = runRedrawTx();
    res.status(outcome.httpStatus).json(outcome.body);
  });

  // --- PRIVATE ASSIGNMENT REVEAL (STRICTLY CALLER'S OWN ONLY) ---
  app.get('/api/exchanges/:id/my-assignment', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const { exchange, participant } = membership;
    if (participant.status === 'withdrawn') {
      res.json({
        ready: false,
        reason: 'withdrawn',
        message: 'You have withdrawn from this exchange, so you do not have an active assignment.',
      });
      return;
    }

    if (exchange.draw_version === 0) {
      res.json({
        ready: false,
        reason: 'not_drawn',
        message: 'The Secret Santa draw has not been run yet. Once the organizer completes the draw, your match will appear here.',
      });
      return;
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT a.receiver_participant_id, a.assigned_at, p.display_name AS receiver_name
         FROM assignments a
         INNER JOIN participants p ON p.id = a.receiver_participant_id
         WHERE a.exchange_id = ? AND a.draw_version = ? AND a.giver_participant_id = ?`,
      )
      .get(exchange.id, exchange.draw_version, participant.id) as
      | { receiver_participant_id: string; assigned_at: string; receiver_name: string }
      | undefined;

    if (!row) {
      res.json({
        ready: false,
        reason: 'pending_redraw',
        message: 'Your exchange needs a quick redraw before your match is available. Ask the organizer to complete the redraw.',
      });
      return;
    }

    // Check whether this specific participant's assignment changed from the previous version
    let updatedByRedraw = false;
    if (exchange.draw_version > 1) {
      const prevRow = db
        .prepare(
          `SELECT receiver_participant_id FROM assignments
           WHERE exchange_id = ? AND draw_version = ? AND giver_participant_id = ?`,
        )
        .get(exchange.id, exchange.draw_version - 1, participant.id) as { receiver_participant_id: string } | undefined;
      updatedByRedraw = !prevRow || prevRow.receiver_participant_id !== row.receiver_participant_id;
    }

    const wishlistItems = db
      .prepare(
        `SELECT id, title, description, link, price_hint, updated_at
         FROM wishlists WHERE exchange_id = ? AND participant_id = ? ORDER BY created_at DESC`,
      )
      .all(exchange.id, row.receiver_participant_id) as Array<{
      id: string;
      title: string;
      description: string;
      link: string | null;
      price_hint: string;
      updated_at: string;
    }>;

    res.json({
      ready: true,
      drawVersion: exchange.draw_version,
      needsAttention: exchange.status === 'needs_attention',
      updatedByRedraw,
      assignedAt: row.assigned_at,
      recipient: {
        participantId: row.receiver_participant_id,
        displayName: row.receiver_name,
        wishlist: wishlistItems.map((i) => ({
          id: i.id,
          title: i.title,
          description: i.description,
          link: i.link,
          priceHint: i.price_hint,
          updatedAt: i.updated_at,
        })),
      },
      exchangeSummary: {
        name: exchange.name,
        budgetDollars: exchange.budget_cents / 100,
        currency: exchange.currency,
        exchangeDate: exchange.exchange_date,
      },
    });
  });

  // --- NOTIFICATIONS (strictly caller's own) ---
  app.get('/api/exchanges/:id/notifications', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, type, title, message, is_read, created_at
         FROM notifications
         WHERE exchange_id = ? AND participant_id = ?
         ORDER BY created_at DESC
         LIMIT 30`,
      )
      .all(membership.exchange.id, membership.participant.id) as Array<{
      id: string;
      type: string;
      title: string;
      message: string;
      is_read: number;
      created_at: string;
    }>;

    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.is_read === 1,
        createdAt: n.created_at,
      })),
    });
  });

  app.post('/api/exchanges/:id/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE exchange_id = ? AND participant_id = ?`).run(
      membership.exchange.id,
      membership.participant.id,
    );
    res.json({ ok: true });
  });

  app.post('/api/exchanges/:id/notifications/:notifId/read', requireAuth, (req: AuthedRequest, res) => {
    const membership = getMembership(req.params.id, req.user!.id);
    if (!membership) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }

    const db = getDb();
    db.prepare(
      `UPDATE notifications SET is_read = 1 WHERE id = ? AND exchange_id = ? AND participant_id = ?`,
    ).run(req.params.notifId, membership.exchange.id, membership.participant.id);
    res.json({ ok: true });
  });

  return app;
}

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Secret Santa, Sorted running at http://localhost:${port}`);
  });
}

// Allow importing createApp() in automated tests without binding port 3000
const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(process.cwd(), 'server.ts');

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
