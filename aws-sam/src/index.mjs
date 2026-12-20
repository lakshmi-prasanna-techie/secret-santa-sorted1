import { solveSecretSanta } from './matcher.mjs';

export const MAX_EXCLUSIONS_PER_PARTICIPANT = 1;

const ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
]);

const PRIVATE_DRAW_BLOCKED_REASON =
  'A valid draw is not possible with the current private exclusions. Ask participants to review their list or invite another person.';

const PRIVATE_DRAW_BLOCKED_SUGGESTIONS = [
  'Invite at least one more participant to open up more matching options.',
  'Ask participants who added exclusions to remove one if they feel comfortable.',
];

const TOO_FEW_PARTICIPANTS_REASON = 'Add at least 2 active participants before drawing names.';
const TOO_FEW_PARTICIPANTS_SUGGESTIONS = ['Share the invitation code so more people can join.'];

function sanitizeMatchFailure(failure) {
  if (failure.code === 'TOO_FEW_PARTICIPANTS') {
    return {
      ok: false,
      code: failure.code,
      reason: TOO_FEW_PARTICIPANTS_REASON,
      suggestions: TOO_FEW_PARTICIPANTS_SUGGESTIONS,
      blockedParticipantIds: [],
    };
  }
  return {
    ok: false,
    code: failure.code,
    reason: PRIVATE_DRAW_BLOCKED_REASON,
    suggestions: PRIVATE_DRAW_BLOCKED_SUGGESTIONS,
    blockedParticipantIds: [],
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getHeader(headers, name) {
  if (!isPlainObject(headers)) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === 'string') {
      return v;
    }
  }
  return undefined;
}

function buildCorsHeaders(event) {
  const origin = getHeader(event?.headers, 'origin');
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(event, statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      ...buildCorsHeaders(event),
      ...extraHeaders,
    },
    body: body === '' ? '' : JSON.stringify(body),
  };
}

function normalizePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const withoutQuery = rawPath.split('?')[0];
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

function validatePayload(payload, isRedrawRoute) {
  if (!isPlainObject(payload)) {
    return { ok: false, status: 400, error: 'Expected JSON payload with a "participants" array.' };
  }

  if (!Array.isArray(payload.participants)) {
    return { ok: false, status: 400, error: 'Expected JSON payload with a "participants" array.' };
  }

  const participants = [];
  const participantIds = new Set();
  for (const entry of payload.participants) {
    if (!isPlainObject(entry) || typeof entry.id !== 'string' || entry.id.trim().length === 0) {
      return { ok: false, status: 400, error: 'Each participant must include a non-empty string "id".' };
    }
    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      return { ok: false, status: 400, error: 'Each participant must include a non-empty string "name".' };
    }
    if (participantIds.has(entry.id)) {
      return { ok: false, status: 400, error: 'Duplicate participant IDs are not allowed.' };
    }
    participantIds.add(entry.id);
    participants.push({ id: entry.id, name: entry.name.trim() });
  }

  const rawRestrictions = payload.restrictions ?? [];
  if (!Array.isArray(rawRestrictions)) {
    return { ok: false, status: 400, error: '"restrictions" must be an array.' };
  }

  const restrictions = [];
  const outgoingByGiver = new Map();
  for (const r of rawRestrictions) {
    if (!isPlainObject(r) || typeof r.giverId !== 'string' || r.giverId.trim().length === 0) {
      return { ok: false, status: 400, error: 'Each restriction must include a non-empty string "giverId".' };
    }
    if (typeof r.receiverId !== 'string' || r.receiverId.trim().length === 0) {
      return { ok: false, status: 400, error: 'Each restriction must include a non-empty string "receiverId".' };
    }
    if (r.isMutual !== undefined && typeof r.isMutual !== 'boolean') {
      return { ok: false, status: 400, error: 'Restriction "isMutual" must be a boolean.' };
    }
    if (r.giverId === r.receiverId) {
      return { ok: false, status: 400, error: 'You can never draw yourself — choose someone else.' };
    }
    if (!participantIds.has(r.giverId) || !participantIds.has(r.receiverId)) {
      return { ok: false, status: 400, error: 'That participant does not belong to this exchange.' };
    }

    const isMutual = Boolean(r.isMutual);
    const edgesToAdd = isMutual
      ? [
          [r.giverId, r.receiverId],
          [r.receiverId, r.giverId],
        ]
      : [[r.giverId, r.receiverId]];

    for (const [giver, receiver] of edgesToAdd) {
      if (!outgoingByGiver.has(giver)) {
        outgoingByGiver.set(giver, new Set());
      }
      const existing = outgoingByGiver.get(giver);
      if (existing.has(receiver)) {
        return { ok: false, status: 409, error: 'You have already added this person.' };
      }
      if (existing.size >= MAX_EXCLUSIONS_PER_PARTICIPANT) {
        return {
          ok: false,
          status: 409,
          error: 'You can exclude up to 1 person. Remove your current exclusion to pick someone else.',
        };
      }
      existing.add(receiver);
    }

    restrictions.push({
      giverId: r.giverId,
      receiverId: r.receiverId,
      isMutual,
      reason: typeof r.reason === 'string' ? r.reason : undefined,
    });
  }

  let withdrawnIds;
  if (payload.withdrawnIds !== undefined) {
    if (!Array.isArray(payload.withdrawnIds) || payload.withdrawnIds.some((id) => typeof id !== 'string' || id.trim().length === 0)) {
      return { ok: false, status: 400, error: '"withdrawnIds" must be an array of non-empty strings.' };
    }
    withdrawnIds = payload.withdrawnIds;
  }

  let deterministicSeed;
  if (payload.deterministicSeed !== undefined) {
    if (typeof payload.deterministicSeed !== 'number' || !Number.isFinite(payload.deterministicSeed)) {
      return { ok: false, status: 400, error: '"deterministicSeed" must be a finite number.' };
    }
    deterministicSeed = payload.deterministicSeed;
  }

  let previousAssignments;
  if (payload.previousAssignments !== undefined) {
    if (!isPlainObject(payload.previousAssignments)) {
      return {
        ok: false,
        status: 400,
        error: '"previousAssignments" must be an object mapping each giver ID to a receiver ID.',
      };
    }
    const entries = Object.entries(payload.previousAssignments);
    for (const [k, v] of entries) {
      if (!k || typeof v !== 'string' || v.trim().length === 0) {
        return {
          ok: false,
          status: 400,
          error: '"previousAssignments" must map each non-empty giver ID to a non-empty receiver ID.',
        };
      }
    }
    previousAssignments = payload.previousAssignments;
  }

  if (isRedrawRoute && (!previousAssignments || Object.keys(previousAssignments).length === 0)) {
    return {
      ok: false,
      status: 400,
      error: 'POST /redraw requires a non-empty "previousAssignments" object.',
    };
  }

  return {
    ok: true,
    value: {
      participants,
      restrictions,
      previousAssignments,
      withdrawnIds,
      deterministicSeed,
    },
  };
}

/**
 * AWS Lambda handler for Secret Santa, Sorted (local AWS SAM CLI compatible).
 *
 * Accepts either:
 *  - API Gateway proxy event: { httpMethod, path, headers?, body: JSON string }
 *  - Direct SAM invoke payload: { participants, restrictions?, previousAssignments?, withdrawnIds?, deterministicSeed? }
 *
 * Run locally with AWS SAM CLI:
 *   cd aws-sam
 *   sam local invoke SecretSantaMatcherFunction --event events/valid-draw.json
 *   sam local invoke SecretSantaMatcherFunction --event events/impossible-draw.json
 *   sam local invoke SecretSantaMatcherFunction --event events/late-dropout-redraw.json
 */
export async function handler(event) {
  const rawMethod = event?.httpMethod || event?.requestContext?.http?.method || '';
  const method = typeof rawMethod === 'string' ? rawMethod.toUpperCase() : '';
  const path = normalizePath(event?.path || event?.rawPath || event?.requestContext?.http?.path || '');

  const isSupportedPath = !path || path === '/match' || path === '/redraw';
  if (!isSupportedPath) {
    return jsonResponse(event, 404, {
      ok: false,
      error: 'Route not found. Supported endpoints: POST /match, POST /redraw.',
    });
  }

  if (method === 'OPTIONS') {
    return jsonResponse(event, 204, '');
  }

  if (method && method !== 'POST') {
    return jsonResponse(
      event,
      405,
      { ok: false, error: 'Method not allowed. Use POST.' },
      { Allow: 'POST, OPTIONS' },
    );
  }

  let payload = event;
  if (typeof event?.body === 'string') {
    let rawBody = event.body;
    if (event.isBase64Encoded) {
      rawBody = Buffer.from(event.body, 'base64').toString('utf8');
    }
    if (rawBody.trim().length === 0) {
      return jsonResponse(event, 400, { ok: false, error: 'Request body must be valid JSON.' });
    }
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return jsonResponse(event, 400, { ok: false, error: 'Request body must be valid JSON.' });
    }
  } else if (event?.body && typeof event.body === 'object') {
    payload = event.body;
  } else if (method) {
    return jsonResponse(event, 400, {
      ok: false,
      error: 'Expected JSON payload with a "participants" array.',
    });
  }

  const isRedrawRoute = path === '/redraw';
  const validation = validatePayload(payload, isRedrawRoute);
  if (!validation.ok) {
    return jsonResponse(event, validation.status, {
      ok: false,
      error: validation.error,
    });
  }

  const result = solveSecretSanta(validation.value);
  if (!result.ok) {
    return jsonResponse(event, 422, sanitizeMatchFailure(result));
  }

  return jsonResponse(event, 200, {
    ...result,
    executionMode: 'local-lambda-compatible',
  });
}
