import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { closeDb, getDb } from '../server/db.ts';
import { checkFeasibility, solveSecretSanta, verifyAssignments } from '../server/matcher.ts';
import {
  checkFeasibility as lambdaCheckFeasibility,
  solveSecretSanta as lambdaSolveSecretSanta,
  verifyAssignments as lambdaVerifyAssignments,
} from '../aws-sam/src/matcher.mjs';
import { handler as lambdaHandler } from '../aws-sam/src/index.mjs';

const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-santa-test-'));
const tempDbPath = path.join(tempDbDir, 'test.db');
process.env.SQLITE_DB_PATH = tempDbPath;

const { createApp } = await import('../server.ts');

async function startTestServer(): Promise<{ server: Server; baseUrl: string }> {
  const app = createApp();
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function req(
  baseUrl: string,
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, json };
}

async function run() {
  let passed = 0;
  function pass(label: string) {
    passed++;
    console.log(`  PASS  ${label}`);
  }

  console.log('\nRunning Secret Santa, Sorted full real-world verification suite...\n');

  // --- 1. Matching Algorithm Unit Tests ---
  {
    const participants = [
      { id: '1', name: 'Daniel' },
      { id: '2', name: 'Claire' },
      { id: '3', name: 'Priya' },
      { id: '4', name: 'Marcus' },
      { id: '5', name: 'Hannah' },
      { id: '6', name: 'Noah' },
    ];
    const restrictions = [
      { giverId: '1', receiverId: '2', isMutual: true, reason: 'Couple' },
      { giverId: '3', receiverId: '4', isMutual: true, reason: 'Siblings' },
      { giverId: '5', receiverId: '6', isMutual: false, reason: 'Last year' },
    ];

    const res = solveSecretSanta({ participants, restrictions, deterministicSeed: 2026 });
    assert.equal(res.ok, true);
    assert.equal(verifyAssignments(participants, restrictions, res.assignments).valid, true);
    pass('6-person matching respects couple, sibling, and one-way restrictions');

    // Different participant counts: 2, 3, 4, 8
    for (const count of [2, 3, 4, 8]) {
      const group = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Person ${i}` }));
      const r = solveSecretSanta({ participants: group, restrictions: [], deterministicSeed: count * 17 });
      assert.equal(r.ok, true);
      assert.equal(verifyAssignments(group, [], r.assignments).valid, true);
    }
    pass('Matching succeeds across participant counts (2, 3, 4, 8)');

    // Impossible restrictions
    const impossible = solveSecretSanta({
      participants: participants.slice(0, 3),
      restrictions: [
        { giverId: '1', receiverId: '2', isMutual: true },
        { giverId: '1', receiverId: '3', isMutual: true },
      ],
    });
    assert.equal(impossible.ok, false);
    assert.match(impossible.reason, /Daniel/);
    pass('Impossible restrictions detected with clear explanation naming constrained participant');

    // Hall bottleneck
    const hall = solveSecretSanta({
      participants: [
        { id: 'a', name: 'Ava' },
        { id: 'b', name: 'Ben' },
        { id: 'c', name: 'Cara' },
        { id: 'd', name: 'Dev' },
      ],
      restrictions: [
        { giverId: 'b', receiverId: 'a', isMutual: false },
        { giverId: 'b', receiverId: 'c', isMutual: false },
        { giverId: 'c', receiverId: 'a', isMutual: false },
        { giverId: 'c', receiverId: 'b', isMutual: false },
      ],
    });
    assert.equal(hall.ok, false);
    assert.equal(hall.code, 'HALL_BOTTLENECK');
    pass('Hall bottleneck detected accurately');
  }

  // --- 2. AWS SAM Lambda Handler Compatibility, Parity, Validation, CORS & Privacy ---
  {
    const validEvent = JSON.parse(fs.readFileSync('aws-sam/events/valid-draw.json', 'utf8'));
    const impossibleEvent = JSON.parse(fs.readFileSync('aws-sam/events/impossible-draw.json', 'utf8'));
    const dropoutEvent = JSON.parse(fs.readFileSync('aws-sam/events/late-dropout-redraw.json', 'utf8'));

    // Direct invoke compatibility for all 3 sample events
    const validOut = await lambdaHandler(validEvent);
    assert.equal(validOut.statusCode, 200);
    const validBody = JSON.parse(validOut.body);
    assert.equal(validBody.ok, true);
    assert.equal(validBody.executionMode, 'local-lambda-compatible');
    assert.equal(verifyAssignments(validEvent.participants, validEvent.restrictions, validBody.assignments).valid, true);

    const impOut = await lambdaHandler(impossibleEvent);
    assert.equal(impOut.statusCode, 422);
    const impBody = JSON.parse(impOut.body);
    assert.equal(impBody.ok, false);
    assert.equal(impBody.code, 'HALL_BOTTLENECK');
    assert.equal(
      impBody.reason,
      'A valid draw is not possible with the current private exclusions. Ask participants to review their list or invite another person.',
    );
    assert.deepEqual(impBody.suggestions, [
      'Invite at least one more participant to open up more matching options.',
      'Ask participants who added exclusions to remove one if they feel comfortable.',
    ]);
    assert.deepEqual(impBody.blockedParticipantIds, []);
    assert.ok(!/alex|bella|chris/i.test(impOut.body), 'Lambda failure must not leak participant names');

    const dropOut = await lambdaHandler(dropoutEvent);
    assert.equal(dropOut.statusCode, 200);
    const dropBody = JSON.parse(dropOut.body);
    assert.equal(dropBody.ok, true);
    assert.equal(dropBody.strategy, 'minimal_repair');
    assert.equal(dropBody.preservedCount, 4);
    assert.equal(dropBody.changedCount, 1);
    assert.ok(!Object.values(dropBody.assignments).includes('marcus'));
    pass('AWS SAM Lambda handler passes valid-draw, impossible-draw, and late-dropout events with privacy protections');

    // Exact algorithm, diagnostics, feasibility & verification parity with server/matcher.ts
    assert.deepEqual(lambdaSolveSecretSanta(validEvent), solveSecretSanta(validEvent));
    assert.deepEqual(lambdaSolveSecretSanta(dropoutEvent), solveSecretSanta(dropoutEvent));
    assert.deepEqual(
      lambdaCheckFeasibility(impossibleEvent.participants, impossibleEvent.restrictions),
      checkFeasibility(impossibleEvent.participants, impossibleEvent.restrictions),
    );
    assert.deepEqual(
      lambdaCheckFeasibility(validEvent.participants, validEvent.restrictions),
      checkFeasibility(validEvent.participants, validEvent.restrictions),
    );

    const zeroOutInput = {
      participants: [
        { id: 'a', name: 'Alex' },
        { id: 'b', name: 'Bella' },
        { id: 'c', name: 'Chris' },
      ],
      restrictions: [
        { giverId: 'a', receiverId: 'b', isMutual: true },
        { giverId: 'a', receiverId: 'c', isMutual: true },
      ],
    };
    assert.deepEqual(lambdaSolveSecretSanta(zeroOutInput), solveSecretSanta(zeroOutInput));

    const zeroInInput = {
      participants: [
        { id: 'a', name: 'Alex' },
        { id: 'b', name: 'Bella' },
        { id: 'c', name: 'Chris' },
      ],
      restrictions: [
        { giverId: 'b', receiverId: 'a', isMutual: false },
        { giverId: 'c', receiverId: 'a', isMutual: false },
      ],
    };
    assert.deepEqual(lambdaSolveSecretSanta(zeroInInput), solveSecretSanta(zeroInInput));

    const tooFewInput = { participants: [{ id: 'a', name: 'Alex' }], restrictions: [] };
    assert.deepEqual(lambdaSolveSecretSanta(tooFewInput), solveSecretSanta(tooFewInput));

    const hallInput = {
      participants: [
        { id: 'a', name: 'Ava' },
        { id: 'b', name: 'Ben' },
        { id: 'c', name: 'Cara' },
        { id: 'd', name: 'Dev' },
      ],
      restrictions: [
        { giverId: 'b', receiverId: 'a', isMutual: false },
        { giverId: 'b', receiverId: 'c', isMutual: false },
        { giverId: 'c', receiverId: 'a', isMutual: false },
        { giverId: 'c', receiverId: 'b', isMutual: false },
      ],
    };
    assert.deepEqual(lambdaSolveSecretSanta(hallInput), solveSecretSanta(hallInput));

    const badAssignments = { unknown: 'a', b: 'ghost', a: 'a' };
    assert.deepEqual(
      lambdaVerifyAssignments(zeroOutInput.participants, [], badAssignments),
      verifyAssignments(zeroOutInput.participants, [], badAssignments),
    );
    pass('AWS SAM matcher matches server/matcher.ts identically across solving, feasibility, diagnostics, and verification');

    // HTTP method validation, routing, CORS headers, and base64 JSON body parsing
    const optMatch = await lambdaHandler({
      httpMethod: 'OPTIONS',
      path: '/match',
      headers: { Origin: 'http://localhost:3000' },
    });
    const optMatchHeaders = optMatch.headers as Record<string, string | undefined>;
    assert.equal(optMatch.statusCode, 204);
    assert.equal(optMatchHeaders['Access-Control-Allow-Origin'], 'http://localhost:3000');
    assert.equal(optMatchHeaders['Access-Control-Allow-Methods'], 'POST, OPTIONS');

    const optEvil = await lambdaHandler({
      httpMethod: 'OPTIONS',
      path: '/redraw',
      headers: { origin: 'https://evil.example' },
    });
    const optEvilHeaders = optEvil.headers as Record<string, string | undefined>;
    assert.equal(optEvil.statusCode, 204);
    assert.equal(optEvilHeaders['Access-Control-Allow-Origin'], undefined);

    const getMatch = await lambdaHandler({ httpMethod: 'GET', path: '/match' });
    const getMatchHeaders = getMatch.headers as Record<string, string | undefined>;
    assert.equal(getMatch.statusCode, 405);
    assert.equal(getMatchHeaders.Allow, 'POST, OPTIONS');

    const badRoute = await lambdaHandler({ httpMethod: 'POST', path: '/nope', body: JSON.stringify(validEvent) });
    assert.equal(badRoute.statusCode, 404);

    const base64Match = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      headers: { Origin: 'http://127.0.0.1:3001' },
      isBase64Encoded: true,
      body: Buffer.from(JSON.stringify(validEvent), 'utf8').toString('base64'),
    });
    const base64MatchHeaders = base64Match.headers as Record<string, string | undefined>;
    assert.equal(base64Match.statusCode, 200);
    assert.equal(base64MatchHeaders['Access-Control-Allow-Origin'], 'http://127.0.0.1:3001');
    pass('Lambda API validates HTTP methods, routes, CORS allowlist, and base64 bodies');

    // Invalid request payloads & /redraw validation
    assert.equal((await lambdaHandler({ httpMethod: 'POST', path: '/match', body: '{bad json' })).statusCode, 400);
    assert.equal((await lambdaHandler({ httpMethod: 'POST', path: '/match', body: '' })).statusCode, 400);
    assert.equal((await lambdaHandler({ httpMethod: 'POST', path: '/match' })).statusCode, 400);
    assert.equal((await lambdaHandler({ httpMethod: 'POST', path: '/match', body: JSON.stringify({ participants: 'no' }) })).statusCode, 400);
    assert.equal(
      (await lambdaHandler({
        httpMethod: 'POST',
        path: '/match',
        body: JSON.stringify({
          participants: [
            { id: 'a', name: 'Alex' },
            { id: 'a', name: 'Duplicate Alex' },
          ],
        }),
      })).statusCode,
      400,
    );
    assert.equal(
      (await lambdaHandler({
        httpMethod: 'POST',
        path: '/match',
        body: JSON.stringify({ ...validEvent, withdrawnIds: [123] }),
      })).statusCode,
      400,
    );
    assert.equal(
      (await lambdaHandler({
        httpMethod: 'POST',
        path: '/match',
        body: JSON.stringify({ ...validEvent, deterministicSeed: 'not-a-number' }),
      })).statusCode,
      400,
    );

    const redrawMissing = await lambdaHandler({
      httpMethod: 'POST',
      path: '/redraw',
      body: JSON.stringify(validEvent),
    });
    assert.equal(redrawMissing.statusCode, 400);
    assert.match(JSON.parse(redrawMissing.body).error, /previousAssignments/i);

    const redrawEmpty = await lambdaHandler({
      httpMethod: 'POST',
      path: '/redraw',
      body: JSON.stringify({ ...validEvent, previousAssignments: {} }),
    });
    assert.equal(redrawEmpty.statusCode, 400);

    const redrawMalformed = await lambdaHandler({
      httpMethod: 'POST',
      path: '/redraw',
      body: JSON.stringify({ ...validEvent, previousAssignments: { claire: '' } }),
    });
    assert.equal(redrawMalformed.statusCode, 400);

    const tooFewHttp = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify(tooFewInput),
    });
    assert.equal(tooFewHttp.statusCode, 422);
    assert.equal(JSON.parse(tooFewHttp.body).reason, 'Add at least 2 active participants before drawing names.');
    pass('Lambda API rejects invalid payloads, requires previousAssignments on /redraw, and syncs TOO_FEW_PARTICIPANTS message');

    // Exclusion limits & rules mirrored from main app
    const selfExcl = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 3),
        restrictions: [{ giverId: 'claire', receiverId: 'claire', isMutual: false }],
      }),
    });
    assert.equal(selfExcl.statusCode, 400);

    const unknownPartExcl = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 3),
        restrictions: [{ giverId: 'claire', receiverId: 'stranger', isMutual: false }],
      }),
    });
    assert.equal(unknownPartExcl.statusCode, 400);

    const nonBoolMutual = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 3),
        restrictions: [{ giverId: 'claire', receiverId: 'daniel', isMutual: 'yes' }],
      }),
    });
    assert.equal(nonBoolMutual.statusCode, 400);

    const dupExcl = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 4),
        restrictions: [
          { giverId: 'claire', receiverId: 'daniel', isMutual: false },
          { giverId: 'claire', receiverId: 'daniel', isMutual: false },
        ],
      }),
    });
    assert.equal(dupExcl.statusCode, 409);

    const twoExcl = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 4),
        restrictions: [
          { giverId: 'claire', receiverId: 'daniel', isMutual: false },
          { giverId: 'claire', receiverId: 'priya', isMutual: false },
        ],
      }),
    });
    assert.equal(twoExcl.statusCode, 409);
    assert.equal(
      JSON.parse(twoExcl.body).error,
      'You can exclude up to 1 person. Remove your current exclusion to pick someone else.',
    );

    const mutualPlusOneWay = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: validEvent.participants.slice(0, 4),
        restrictions: [
          { giverId: 'claire', receiverId: 'daniel', isMutual: true },
          { giverId: 'daniel', receiverId: 'priya', isMutual: false },
        ],
      }),
    });
    assert.equal(mutualPlusOneWay.statusCode, 409);
    pass('Lambda API enforces max-1 exclusion limit, duplicate rejection, self-exclusion, and valid participant checks');

    // Complex multi-dropout scenarios with parity verification
    const group12 = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Member ${i + 1}` }));
    const group12Restrictions = [
      { giverId: 'm0', receiverId: 'm1', isMutual: true, reason: 'Couple' },
      { giverId: 'm2', receiverId: 'm3', isMutual: true, reason: 'Siblings' },
      { giverId: 'm4', receiverId: 'm5', isMutual: true, reason: 'Couple' },
      { giverId: 'm6', receiverId: 'm7', isMutual: false, reason: 'Last year' },
      { giverId: 'm8', receiverId: 'm9', isMutual: false, reason: 'Last year' },
    ];
    const initial12 = await lambdaHandler({
      httpMethod: 'POST',
      path: '/match',
      body: JSON.stringify({
        participants: group12,
        restrictions: group12Restrictions,
        deterministicSeed: 404,
      }),
    });
    assert.equal(initial12.statusCode, 200);
    const initial12Body = JSON.parse(initial12.body);

    const multiDropPayload = {
      participants: group12,
      restrictions: group12Restrictions,
      previousAssignments: initial12Body.assignments,
      withdrawnIds: ['m0', 'm4', 'm9'],
      deterministicSeed: 505,
    };
    const multiDropLambda = await lambdaHandler({
      httpMethod: 'POST',
      path: '/redraw',
      body: JSON.stringify(multiDropPayload),
    });
    assert.equal(multiDropLambda.statusCode, 200);
    const multiDropBody = JSON.parse(multiDropLambda.body);
    const multiDropCore = solveSecretSanta(multiDropPayload);
    assert.equal(multiDropCore.ok, true);
    assert.deepEqual(multiDropBody.assignments, multiDropCore.assignments);
    assert.equal(multiDropBody.strategy, multiDropCore.strategy);
    assert.equal(multiDropBody.preservedCount, multiDropCore.preservedCount);
    const active9 = group12.filter((p) => !['m0', 'm4', 'm9'].includes(p.id));
    assert.equal(verifyAssignments(active9, group12Restrictions, multiDropBody.assignments).valid, true);

    // Second wave of dropouts where minimal repair must preserve valid edges
    const wave2Payload = {
      participants: group12,
      restrictions: group12Restrictions,
      previousAssignments: multiDropBody.assignments,
      withdrawnIds: ['m0', 'm4', 'm9', 'm1', 'm6', 'm11'],
      deterministicSeed: 606,
    };
    const wave2Lambda = await lambdaHandler({
      httpMethod: 'POST',
      path: '/redraw',
      body: JSON.stringify(wave2Payload),
    });
    assert.equal(wave2Lambda.statusCode, 200);
    const wave2Body = JSON.parse(wave2Lambda.body);
    const wave2Core = solveSecretSanta(wave2Payload);
    assert.equal(wave2Core.ok, true);
    assert.deepEqual(wave2Body.assignments, wave2Core.assignments);
    const active6 = group12.filter((p) => !['m0', 'm4', 'm9', 'm1', 'm6', 'm11'].includes(p.id));
    assert.equal(verifyAssignments(active6, group12Restrictions, wave2Body.assignments).valid, true);

    // Confirm template.yaml outputs match port 3001 consistently with samconfig.toml
    const templateYaml = fs.readFileSync('aws-sam/template.yaml', 'utf8');
    const samConfig = fs.readFileSync('aws-sam/samconfig.toml', 'utf8');
    assert.match(templateYaml, /http:\/\/127\.0\.0\.1:3001\/match/);
    assert.match(templateYaml, /http:\/\/127\.0\.0\.1:3001\/redraw/);
    assert.ok(!/127\.0\.0\.1:3000/.test(templateYaml), 'template.yaml must not reference port 3000');
    assert.match(samConfig, /port\s*=\s*3001/);
    pass('Complex multi-dropout redraws match server/matcher.ts identically and SAM port 3001 is consistent');
  }

  // --- 3. Full 6-Person Real-World Multi-User Scenario (Part 17) ---
  let { server, baseUrl } = await startTestServer();
  const pw = 'FestiveSecret2026!';
  const people = [
    { key: 'daniel', name: 'Daniel', username: 'daniel_family' },
    { key: 'priya', name: 'Priya', username: 'priya_family' },
    { key: 'marcus', name: 'Marcus', username: 'marcus_family' },
    { key: 'hannah', name: 'Hannah', username: 'hannah_family' },
    { key: 'noah', name: 'Noah', username: 'noah_family' },
    { key: 'claire', name: 'Claire', username: 'claire_family' },
  ];
  const tokens: Record<string, string> = {};
  const pids: Record<string, string> = {};
  let exchangeId = '';
  let inviteCode = '';

  try {
    // 1. All 6 register independently with username + password + confirmPassword
    for (const p of people) {
      const reg = await req(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: { name: p.name, username: p.username, password: pw, confirmPassword: pw },
      });
      assert.equal(reg.status, 201);
      tokens[p.key] = reg.json.token;
    }

    // Password mismatch rejected cleanly
    const mismatchRes = await req(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username: 'mismatch_user', password: pw, confirmPassword: 'DifferentPassword!' },
    });
    assert.equal(mismatchRes.status, 400);

    // Confirm passwords are stored as bcrypt ($2a$/$2b$) hashes, never plain text
    const storedRow = getDb()
      .prepare('SELECT password_hash FROM users WHERE LOWER(username) = ?')
      .get('daniel_family') as { password_hash: string } | undefined;
    assert.ok(storedRow?.password_hash, 'Expected user row in SQLite');
    assert.match(storedRow.password_hash, /^\$2[aby]\$/);
    assert.notEqual(storedRow.password_hash, pw);
    pass('Username registration hashes passwords with bcrypt and rejects mismatched confirmPassword');

    // 2. Daniel creates "Christmas Together 2026"
    const created = await req(baseUrl, '/api/exchanges', {
      method: 'POST',
      token: tokens.daniel,
      body: {
        name: 'Christmas Together 2026',
        budgetDollars: 50,
        currency: 'USD',
        exchangeDate: '2026-12-25',
        notes: 'Opening gifts together on video call!',
      },
    });
    assert.equal(created.status, 201);
    exchangeId = created.json.exchange.id;
    inviteCode = created.json.exchange.inviteCode;
    pids.daniel = created.json.participantId;
    pass('Daniel registers and creates Christmas Together 2026 with unique invite code');

    // Invalid invite code rejected
    const badJoin = await req(baseUrl, '/api/exchanges/join', {
      method: 'POST',
      token: tokens.priya,
      body: { inviteCode: 'INVALID-0' },
    });
    assert.equal(badJoin.status, 404);

    // 4-8. Priya, Marcus, Hannah, Noah, Claire join separately
    for (const key of ['priya', 'marcus', 'hannah', 'noah', 'claire']) {
      const j = await req(baseUrl, '/api/exchanges/join', {
        method: 'POST',
        token: tokens[key],
        body: { inviteCode },
      });
      assert.equal(j.status, 201);
      pids[key] = j.json.participantId;

      // Duplicate join prevented
      const dup = await req(baseUrl, '/api/exchanges/join', {
        method: 'POST',
        token: tokens[key],
        body: { inviteCode },
      });
      assert.equal(dup.status, 409);
    }

    // Confirm joining notification exists in global notifications
    const priyaNotifs = await req(baseUrl, '/api/notifications', { token: tokens.priya });
    assert.equal(priyaNotifs.status, 200);
    assert.ok(priyaNotifs.json.notifications.some((n: any) => n.type === 'exchange_joined'));
    pass('All 6 participants join independently, duplicates blocked, joining notifications created');

    // Add private wishlists & unsafe link blocked
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/wishlists`, {
        method: 'POST',
        token: tokens.priya,
        body: { title: 'Bad link', link: 'javascript:alert(1)' },
      })).status,
      400,
    );
    const pWish = await req(baseUrl, `/api/exchanges/${exchangeId}/wishlists`, {
      method: 'POST',
      token: tokens.priya,
      body: { title: 'Ceramic tea mug', description: 'Sage green', link: 'https://example.com/mug', priceHint: '$28' },
    });
    assert.equal(pWish.status, 201);
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/wishlists/${pids.priya}`, { token: tokens.daniel })).status,
      403,
    );
    pass('Private wishlists enforce authorization and reject unsafe links');

    // 9-11. Strictly private per-participant exclusions ("People I don't want to draw")
    const danielAdd = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
      method: 'POST',
      token: tokens.daniel,
      body: { receiverParticipantId: pids.claire },
    });
    assert.equal(danielAdd.status, 201);

    const claireAdd = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
      method: 'POST',
      token: tokens.claire,
      body: { receiverParticipantId: pids.daniel },
    });
    assert.equal(claireAdd.status, 201);

    const priyaAdd = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
      method: 'POST',
      token: tokens.priya,
      body: { receiverParticipantId: pids.marcus },
    });
    assert.equal(priyaAdd.status, 201);
    const priyaExclId = priyaAdd.json.restriction.id;

    const marcusAdd = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
      method: 'POST',
      token: tokens.marcus,
      body: { receiverParticipantId: pids.priya },
    });
    assert.equal(marcusAdd.status, 201);

    const hannahAdd = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
      method: 'POST',
      token: tokens.hannah,
      body: { receiverParticipantId: pids.noah },
    });
    assert.equal(hannahAdd.status, 201);

    // Duplicate self-exclusion rejected
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
        method: 'POST',
        token: tokens.priya,
        body: { receiverParticipantId: pids.marcus },
      })).status,
      409,
    );

    // Self-exclusion rejected
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
        method: 'POST',
        token: tokens.priya,
        body: { receiverParticipantId: pids.priya },
      })).status,
      400,
    );

    // Organizer cannot create an exclusion for someone else
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, {
        method: 'POST',
        token: tokens.daniel,
        body: { giverParticipantId: pids.noah, receiverParticipantId: pids.hannah },
      })).status,
      403,
    );

    // Organizer sees ONLY their own exclusion (Claire), never Priya's, Marcus's, Claire's, or Hannah's
    const danielList = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, { token: tokens.daniel });
    assert.equal(danielList.status, 200);
    assert.equal(danielList.json.restrictions.length, 1);
    assert.equal(danielList.json.restrictions[0].receiverParticipantId, pids.claire);

    // Priya sees ONLY Marcus
    const priyaList = await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions`, { token: tokens.priya });
    assert.equal(priyaList.json.restrictions.length, 1);
    assert.equal(priyaList.json.restrictions[0].receiverParticipantId, pids.marcus);

    // Organizer cannot delete Priya's private exclusion
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/restrictions/${priyaExclId}`, {
        method: 'DELETE',
        token: tokens.daniel,
      })).status,
      403,
    );

    // Overview and draw-status counts expose only caller's own exclusions
    const danielOverview = await req(baseUrl, `/api/exchanges/${exchangeId}`, { token: tokens.daniel });
    assert.equal(danielOverview.json.stats.restrictionCount, 1);
    const noahOverview = await req(baseUrl, `/api/exchanges/${exchangeId}`, { token: tokens.noah });
    assert.equal(noahOverview.json.stats.restrictionCount, 0);
    pass('Private exclusions enforce strict per-user privacy even from the organizer');

    // Non-organizer cannot trigger draw
    assert.equal(
      (await req(baseUrl, `/api/exchanges/${exchangeId}/draw`, { method: 'POST', token: tokens.priya })).status,
      403,
    );

    // 12-14. Daniel initiates the draw
    const drawRes = await req(baseUrl, `/api/exchanges/${exchangeId}/draw`, {
      method: 'POST',
      token: tokens.daniel,
    });
    assert.equal(drawRes.status, 200);
    assert.equal(drawRes.json.assignments, undefined, 'Full assignment list must never be returned');

    // Repeated draw without forceFresh blocked (409)
    const repeatDraw = await req(baseUrl, `/api/exchanges/${exchangeId}/draw`, {
      method: 'POST',
      token: tokens.daniel,
    });
    assert.equal(repeatDraw.status, 409);
    pass('Draw succeeds atomically, never leaks pairs, and blocks accidental duplicate draw');

    // 15. Verify all 6 independent accounts see unique valid matches & clear notifications
    const beforeMap = new Map<string, string>();
    const seenRecv = new Set<string>();
    for (const p of people) {
      const a = await req(baseUrl, `/api/exchanges/${exchangeId}/my-assignment`, { token: tokens[p.key] });
      assert.equal(a.status, 200);
      assert.equal(a.json.ready, true);
      const rid = a.json.recipient.participantId;
      assert.notEqual(rid, pids[p.key], 'Self-pairing forbidden');
      assert.equal(seenRecv.has(rid), false, 'Duplicate recipient forbidden');
      seenRecv.add(rid);
      beforeMap.set(pids[p.key], rid);

      await req(baseUrl, '/api/notifications/read-all', { method: 'POST', token: tokens[p.key] });
    }
    assert.notEqual(beforeMap.get(pids.daniel), pids.claire);
    assert.notEqual(beforeMap.get(pids.claire), pids.daniel);
    assert.notEqual(beforeMap.get(pids.priya), pids.marcus);
    assert.notEqual(beforeMap.get(pids.marcus), pids.priya);
    assert.notEqual(beforeMap.get(pids.hannah), pids.noah);
    pass('All 6 participants view only their own valid match respecting every rule');

    // 16-20. Marcus withdraws after draw!
    const wd = await req(baseUrl, `/api/exchanges/${exchangeId}/participants/${pids.marcus}/withdraw`, {
      method: 'POST',
      token: tokens.marcus,
    });
    assert.equal(wd.status, 200);
    assert.equal(wd.json.redrawSucceeded, true);
    assert.equal(wd.json.drawVersion, 2);

    // Withdrawn Marcus CANNOT access an active assignment
    const marcusAfter = await req(baseUrl, `/api/exchanges/${exchangeId}/my-assignment`, { token: tokens.marcus });
    assert.equal(marcusAfter.json.ready, false);
    assert.equal(marcusAfter.json.reason, 'withdrawn');

    // Verify remaining 5 satisfy all rules + selective notifications
    const remKeys = ['daniel', 'priya', 'hannah', 'noah', 'claire'];
    const afterSeen = new Set<string>();
    const afterMap = new Map<string, string>();
    let notifCount = 0;

    for (const k of remKeys) {
      const a = await req(baseUrl, `/api/exchanges/${exchangeId}/my-assignment`, { token: tokens[k] });
      assert.equal(a.json.ready, true);
      const rid = a.json.recipient.participantId;
      assert.notEqual(rid, pids.marcus);
      assert.notEqual(rid, pids[k]);
      assert.equal(afterSeen.has(rid), false);
      afterSeen.add(rid);
      afterMap.set(pids[k], rid);

      const nRes = await req(baseUrl, '/api/notifications', { token: tokens[k] });
      const unreadChange = (nRes.json.notifications as Array<any>).filter(
        (n) => !n.isRead && n.type === 'assignment_changed',
      );
      const changed = beforeMap.get(pids[k]) !== rid;
      assert.equal(unreadChange.length > 0, changed, `Notification mismatch for ${k}`);
      if (changed) notifCount++;
    }
    assert.equal(notifCount, wd.json.changedCount);
    assert.notEqual(afterMap.get(pids.daniel), pids.claire);
    assert.notEqual(afterMap.get(pids.claire), pids.daniel);
    assert.notEqual(afterMap.get(pids.hannah), pids.noah);
    pass('Marcus dropout recalculates valid 5-person draw, blocks Marcus, notifies ONLY affected users');

    // Exchange update notification when budget changes
    const upd = await req(baseUrl, `/api/exchanges/${exchangeId}`, {
      method: 'PATCH',
      token: tokens.daniel,
      body: { budgetDollars: 60 },
    });
    assert.equal(upd.status, 200);
    const priyaUpd = await req(baseUrl, '/api/notifications', { token: tokens.priya });
    assert.ok(priyaUpd.json.notifications.some((n: any) => n.type === 'exchange_updated'));
    pass('Budget/date updates notify active participants automatically');

    // Impossible private exclusions never leak who excluded whom
    const tinyEx = await req(baseUrl, '/api/exchanges', {
      method: 'POST',
      token: tokens.priya,
      body: { name: 'Tiny Privacy Test', budgetDollars: 25, currency: 'USD', exchangeDate: '2026-12-25' },
    });
    const tinyId = tinyEx.json.exchange.id;
    const tinyCode = tinyEx.json.exchange.inviteCode;
    const tNoah = await req(baseUrl, '/api/exchanges/join', { method: 'POST', token: tokens.noah, body: { inviteCode: tinyCode } });
    const tClaire = await req(baseUrl, '/api/exchanges/join', { method: 'POST', token: tokens.claire, body: { inviteCode: tinyCode } });
    const noahFirst = await req(baseUrl, `/api/exchanges/${tinyId}/restrictions`, { method: 'POST', token: tokens.noah, body: { receiverParticipantId: tClaire.json.participantId } });
    assert.equal(noahFirst.status, 201);
    const noahSecondBlocked = await req(baseUrl, `/api/exchanges/${tinyId}/restrictions`, { method: 'POST', token: tokens.noah, body: { receiverParticipantId: tinyEx.json.participantId } });
    assert.equal(noahSecondBlocked.status, 409);
    assert.match(noahSecondBlocked.json.error, /up to 1 person/i);
    // Two users with 1 exclusion each can still make a 3-person draw impossible (both exclude each other -> both must draw Priya)
    const blockRes = await req(baseUrl, `/api/exchanges/${tinyId}/restrictions`, { method: 'POST', token: tokens.claire, body: { receiverParticipantId: tNoah.json.participantId } });
    assert.equal(blockRes.status, 201);
    assert.equal(blockRes.json.feasibility.feasible, false);
    const orgDrawBlocked = await req(baseUrl, `/api/exchanges/${tinyId}/draw`, { method: 'POST', token: tokens.priya });
    assert.equal(orgDrawBlocked.status, 400);
    assert.ok(!/noah|claire|priya/i.test(orgDrawBlocked.json.error), 'Blocked draw reason must not leak participant names');
    // Removing Noah's exclusion drops count to 0 and immediately allows adding a different person
    const delRes = await req(baseUrl, `/api/exchanges/${tinyId}/restrictions/${noahFirst.json.restriction.id}`, { method: 'DELETE', token: tokens.noah });
    assert.equal(delRes.status, 200);
    const reAddRes = await req(baseUrl, `/api/exchanges/${tinyId}/restrictions`, { method: 'POST', token: tokens.noah, body: { receiverParticipantId: tinyEx.json.participantId } });
    assert.equal(reAddRes.status, 201);

    // 1-person exchange returns the synchronized TOO_FEW_PARTICIPANTS message
    const soloEx = await req(baseUrl, '/api/exchanges', {
      method: 'POST',
      token: tokens.priya,
      body: { name: 'Solo Check', budgetDollars: 20, currency: 'USD', exchangeDate: '2026-12-25' },
    });
    const soloDraw = await req(baseUrl, `/api/exchanges/${soloEx.json.exchange.id}/draw`, {
      method: 'POST',
      token: tokens.priya,
    });
    assert.equal(soloDraw.status, 400);
    assert.equal(soloDraw.json.error, 'Add at least 2 active participants before drawing names.');
    pass('Max-1 exclusion limit enforced, re-adding after remove works, and blocked draws protect privacy');

    // 24. Cross-exchange privacy: Stranger in separate exchange cannot read any data
    const strangerReg = await req(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Stranger', username: 'stranger_other', password: pw, confirmPassword: pw },
    });
    const strangerToken = strangerReg.json.token;
    assert.equal((await req(baseUrl, `/api/exchanges/${exchangeId}`, { token: strangerToken })).status, 404);
    assert.equal((await req(baseUrl, `/api/exchanges/${exchangeId}/participants`, { token: strangerToken })).status, 404);
    assert.equal((await req(baseUrl, `/api/exchanges/${exchangeId}/my-assignment`, { token: strangerToken })).status, 404);
    assert.equal((await req(baseUrl, `/api/exchanges/${exchangeId}/wishlists/${pids.priya}`, { token: strangerToken })).status, 404);
    pass('Cross-exchange isolation blocks outsiders from all private exchange routes');

    // Profile update + password change invalidates old password
    const profRes = await req(baseUrl, '/api/auth/profile', {
      method: 'PATCH',
      token: tokens.noah,
      body: { name: 'Noah Rivera' },
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.json.user.name, 'Noah Rivera');
    const pwRes = await req(baseUrl, '/api/auth/change-password', {
      method: 'POST',
      token: tokens.noah,
      body: { currentPassword: pw, newPassword: 'NewStrongPassword2026!' },
    });
    assert.equal(pwRes.status, 200);
    assert.equal(
      (await req(baseUrl, '/api/auth/login', { method: 'POST', body: { username: 'noah_family', password: pw } })).status,
      401,
    );
    assert.equal(
      (await req(baseUrl, '/api/auth/login', { method: 'POST', body: { username: 'noah_family', password: 'NewStrongPassword2026!' } })).status,
      200,
    );
    pass('Profile update and password change work securely');

    // --- 4. Dedicated Multi-User Auth & Account Isolation Verification ---
    const regA = await req(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Account Alpha', username: 'alpha_iso', password: pw, confirmPassword: pw },
    });
    const regB = await req(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Account Beta', username: 'beta_iso', password: pw, confirmPassword: pw },
    });
    assert.equal(regA.status, 201);
    assert.equal(regB.status, 201);
    assert.notEqual(regA.json.user.id, regB.json.user.id, 'Each account must receive a unique user ID');
    assert.notEqual(regA.json.token, regB.json.token, 'Each account must receive a unique session token');

    // Case-variant duplicate username blocked with clear error
    const dupUser = await req(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Duplicate Alpha', username: 'ALPHA_ISO', password: pw, confirmPassword: pw },
    });
    assert.equal(dupUser.status, 409);
    assert.match(dupUser.json.error, /already taken/i);

    // Remember me cookie behavior: true -> Max-Age present; false -> session-only (no Max-Age)
    const loginRemember = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ALPHA_ISO', password: pw, rememberMe: true }),
    });
    assert.equal(loginRemember.status, 200);
    const rememberCookie = loginRemember.headers.get('set-cookie') ?? '';
    assert.match(rememberCookie, /HttpOnly/i);
    assert.match(rememberCookie, /Max-Age=2592000/i);
    const rememberJson = (await loginRemember.json()) as { token: string; user: { id: string } };
    assert.equal(rememberJson.user.id, regA.json.user.id);

    const loginNoRemember = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ALPHA_ISO', password: pw, rememberMe: false }),
    });
    assert.equal(loginNoRemember.status, 200);
    const sessionOnlyCookie = loginNoRemember.headers.get('set-cookie') ?? '';
    assert.match(sessionOnlyCookie, /HttpOnly/i);
    assert.ok(!/Max-Age=/i.test(sessionOnlyCookie), 'Session-only login should omit Max-Age');
    const loginA = { status: loginNoRemember.status, json: (await loginNoRemember.json()) as { token: string; user: { id: string } } };
    assert.equal(loginA.json.user.id, regA.json.user.id);
    const tokenA = loginA.json.token;
    const meAResp = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(meAResp.status, 200);
    assert.match(meAResp.headers.get('cache-control') ?? '', /no-store/i);
    assert.match(meAResp.headers.get('vary') ?? '', /authorization/i);
    const meAJson = (await meAResp.json()) as { user: { id: string; name: string; username: string; email?: string } };
    assert.equal(meAJson.user.id, regA.json.user.id);
    assert.equal(meAJson.user.name, 'Account Alpha');
    assert.equal(meAJson.user.username, 'alpha_iso');
    assert.equal(meAJson.user.email, undefined);

    // Log out Account A -> old token must be rejected
    assert.equal((await req(baseUrl, '/api/auth/logout', { method: 'POST', token: tokenA })).status, 200);
    assert.equal((await req(baseUrl, '/api/auth/me', { token: tokenA })).status, 401);

    // Log in as Account B passing a fresh token from A as stale header -> A's session gets revoked & B gets its own
    const freshLoginA = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'alpha_iso', password: pw },
    });
    const loginB = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      token: freshLoginA.json.token,
      body: { username: 'beta_iso', password: pw },
    });
    assert.equal(loginB.status, 200);
    assert.equal(loginB.json.user.id, regB.json.user.id);
    assert.notEqual(loginB.json.token, freshLoginA.json.token);
    assert.equal((await req(baseUrl, '/api/auth/me', { token: freshLoginA.json.token })).status, 401);
    const meB = await req(baseUrl, '/api/auth/me', { token: loginB.json.token });
    assert.equal(meB.status, 200);
    assert.equal(meB.json.user.id, regB.json.user.id);
    assert.equal(meB.json.user.name, 'Account Beta');
    assert.equal(meB.json.user.username, 'beta_iso');

    // Re-login as A for shared exchange test
    const sessionA = (
      await req(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: 'alpha_iso', password: pw },
      })
    ).json.token;
    const sessionB = loginB.json.token;

    // A creates exchange, B joins -> both appear as separate participants
    const isoEx = await req(baseUrl, '/api/exchanges', {
      method: 'POST',
      token: sessionA,
      body: { name: 'Isolation Exchange', budgetDollars: 30, currency: 'USD', exchangeDate: '2026-12-25' },
    });
    assert.equal(isoEx.status, 201);
    const isoId = isoEx.json.exchange.id;
    const isoCode = isoEx.json.exchange.inviteCode;
    const joinB = await req(baseUrl, '/api/exchanges/join', {
      method: 'POST',
      token: sessionB,
      body: { inviteCode: isoCode },
    });
    assert.equal(joinB.status, 201);
    assert.notEqual(isoEx.json.participantId, joinB.json.participantId);

    const partsA = await req(baseUrl, `/api/exchanges/${isoId}/participants`, { token: sessionA });
    const partsB = await req(baseUrl, `/api/exchanges/${isoId}/participants`, { token: sessionB });
    assert.equal(partsA.json.participants.length, 2);
    assert.equal(partsB.json.participants.length, 2);
    assert.equal(partsA.json.participants.find((p: any) => p.isMe).displayName, 'Account Alpha');
    assert.equal(partsB.json.participants.find((p: any) => p.isMe).displayName, 'Account Beta');

    // Separate wishlists & private assignments
    await req(baseUrl, `/api/exchanges/${isoId}/wishlists`, {
      method: 'POST',
      token: sessionA,
      body: { title: 'Alpha Wool Scarf' },
    });
    await req(baseUrl, `/api/exchanges/${isoId}/wishlists`, {
      method: 'POST',
      token: sessionB,
      body: { title: 'Beta French Press' },
    });
    const wishA = await req(baseUrl, `/api/exchanges/${isoId}/wishlists/mine`, { token: sessionA });
    const wishB = await req(baseUrl, `/api/exchanges/${isoId}/wishlists/mine`, { token: sessionB });
    assert.deepEqual(wishA.json.items.map((i: any) => i.title), ['Alpha Wool Scarf']);
    assert.deepEqual(wishB.json.items.map((i: any) => i.title), ['Beta French Press']);

    const isoDraw = await req(baseUrl, `/api/exchanges/${isoId}/draw`, { method: 'POST', token: sessionA });
    assert.equal(isoDraw.status, 200);
    const assignA = await req(baseUrl, `/api/exchanges/${isoId}/my-assignment`, { token: sessionA });
    const assignB = await req(baseUrl, `/api/exchanges/${isoId}/my-assignment`, { token: sessionB });
    assert.equal(assignA.json.recipient.displayName, 'Account Beta');
    assert.equal(assignB.json.recipient.displayName, 'Account Alpha');

    // Real users are completely blocked from demo session endpoints
    assert.equal((await req(baseUrl, '/api/demo/setup', { method: 'POST', token: sessionA })).status, 403);
    assert.equal((await req(baseUrl, '/api/demo/accounts', { token: sessionA })).status, 403);
    assert.equal((await req(baseUrl, '/api/demo/reset', { method: 'POST', token: sessionA })).status, 403);
    pass('Multi-user auth, session switching, participants, wishlists, assignments, and demo isolation verified');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }

  // --- 5. Large-Group Matching & Late-Dropout Scaling (10, 25, 50, 100) ---
  {
    for (const size of [10, 25, 50, 100]) {
      const group = Array.from({ length: size }, (_, i) => ({ id: `g${i}`, name: `Member ${i + 1}` }));
      const restrictions = [];
      for (let i = 0; i < size; i++) {
        // Directional exclusion: each member excludes the next member (no mutual symmetry forced)
        restrictions.push({ giverId: `g${i}`, receiverId: `g${(i + 1) % size}`, isMutual: false });
        if (size >= 25) {
          restrictions.push({ giverId: `g${i}`, receiverId: `g${(i + 2) % size}`, isMutual: false });
        }
      }

      const draw = solveSecretSanta({ participants: group, restrictions, deterministicSeed: size * 31 });
      assert.equal(draw.ok, true, `Draw failed for size ${size}`);
      assert.equal(
        verifyAssignments(group, restrictions, draw.assignments).valid,
        true,
        `Invalid draw for size ${size}`,
      );

      // Simulate late dropout (remove index 0) and verify minimal-change safe redraw
      const remaining = group.slice(1);
      const redraw = solveSecretSanta({
        participants: remaining,
        restrictions,
        previousAssignments: draw.assignments,
        deterministicSeed: size * 97,
      });
      assert.equal(redraw.ok, true, `Redraw failed for size ${size}`);
      assert.equal(
        verifyAssignments(remaining, restrictions, redraw.assignments).valid,
        true,
        `Invalid redraw for size ${size}`,
      );
      assert.ok(
        !Object.values(redraw.assignments).includes('g0'),
        `Withdrawn member must never receive a gift in size ${size}`,
      );
    }
    pass('Matching and late-dropout redraw succeed and verify for 10, 25, 50, and 100 participants');
  }

  // --- 6. Exact 10-Person Shared Exchange Scenario (Lakshmi + Parvatha + Rahul + 7 others) ---
  // Persistence after full server restart
  closeDb();
  const restarted = await startTestServer();
  server = restarted.server;
  baseUrl = restarted.baseUrl;
  let tenExchangeId = '';
  let tenInviteCode = '';
  const group10Names = [
    'Lakshmi',
    'Parvatha',
    'Rahul',
    'Asha',
    'Vikram',
    'Meera',
    'Arjun',
    'Kavya',
    'Rohan',
    'Nisha',
  ];
  const group10Accounts: Array<{
    name: string;
    username: string;
    token: string;
    participantId: string;
  }> = [];
  const savedAssignments = new Map<string, string>();
  let lakshmiCookie = '';

  try {
    const loginAgain = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'daniel_family', password: pw },
    });
    assert.equal(loginAgain.status, 200);
    const exList = await req(baseUrl, '/api/exchanges', { token: loginAgain.json.token });
    assert.equal(exList.json.exchanges.length, 1);
    assert.equal(exList.json.exchanges[0].name, 'Christmas Together 2026');
    assert.equal(exList.json.exchanges[0].draw_version, 2);
    pass('All exchange data, assignments, and draw history persist after restart');

    // Removed Google endpoints return 404 (not present in app)
    assert.equal((await req(baseUrl, '/api/auth/config')).status, 404);
    assert.equal((await req(baseUrl, '/api/auth/google', { method: 'POST', body: { credential: 'x' } })).status, 404);
    pass('Google Sign-In endpoints are completely removed');

    // Forgot-password honest response (does not leak account existence)
    const fpExisting = await req(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { username: 'daniel_family' },
    });
    const fpMissing = await req(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { username: 'nobody_here' },
    });
    assert.equal(fpExisting.status, 200);
    assert.equal(fpMissing.status, 200);
    assert.equal(fpExisting.json.message, fpMissing.json.message);
    pass('Forgot-password endpoint returns safe identical response without leaking account existence');

    // Lakshmi registers (HttpOnly cookie session verified) and creates 10-person exchange
    const lakshmiRegResp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Lakshmi', username: 'lakshmi_g10', password: pw, confirmPassword: pw }),
    });
    assert.equal(lakshmiRegResp.status, 201);
    const setCookieHeader = lakshmiRegResp.headers.get('set-cookie') ?? '';
    assert.match(setCookieHeader, /ss_session=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    lakshmiCookie = setCookieHeader.split(';')[0];
    const lakshmiRegJson = (await lakshmiRegResp.json()) as { token: string };

    const meCookieResp = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: lakshmiCookie },
    });
    assert.equal(meCookieResp.status, 200);
    assert.match(meCookieResp.headers.get('vary') ?? '', /cookie/i);
    const meCookieJson = (await meCookieResp.json()) as { user: { name: string; username: string } };
    assert.equal(meCookieJson.user.name, 'Lakshmi');
    assert.equal(meCookieJson.user.username, 'lakshmi_g10');

    const lExResp = await fetch(`${baseUrl}/api/exchanges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: lakshmiCookie },
      body: JSON.stringify({
        name: 'Lakshmi 10-Person Exchange',
        budgetDollars: 40,
        currency: 'USD',
        exchangeDate: '2026-12-25',
        notes: 'Family Secret Santa with all 10 members!',
      }),
    });
    assert.equal(lExResp.status, 201);
    const lExJson = (await lExResp.json()) as {
      exchange: { id: string; inviteCode: string };
      participantId: string;
    };
    tenExchangeId = lExJson.exchange.id;
    tenInviteCode = lExJson.exchange.inviteCode;
    group10Accounts.push({
      name: 'Lakshmi',
      username: 'lakshmi_g10',
      token: lakshmiRegJson.token,
      participantId: lExJson.participantId,
    });

    // Parvatha, Rahul, and 7 others each register/log in and join with the SAME invite code
    for (const memberName of group10Names.slice(1)) {
      const username = `${memberName.toLowerCase()}_g10`;
      const reg = await req(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: { name: memberName, username, password: pw, confirmPassword: pw },
      });
      assert.equal(reg.status, 201);

      const joined = await req(baseUrl, '/api/exchanges/join', {
        method: 'POST',
        token: reg.json.token,
        body: { inviteCode: tenInviteCode },
      });
      assert.equal(joined.status, 201);
      group10Accounts.push({
        name: memberName,
        username,
        token: reg.json.token,
        participantId: joined.json.participantId,
      });
    }

    // All 10 have distinct participant records and see all 10 members + same exchange details
    const uniqueParticipantIds = new Set(group10Accounts.map((a) => a.participantId));
    assert.equal(uniqueParticipantIds.size, 10, 'Each joined user must have a distinct participant record');

    for (const acct of group10Accounts) {
      const ov = await req(baseUrl, `/api/exchanges/${tenExchangeId}`, { token: acct.token });
      assert.equal(ov.status, 200);
      assert.equal(ov.json.exchange.name, 'Lakshmi 10-Person Exchange');
      assert.equal(ov.json.exchange.budgetDollars, 40);
      assert.equal(ov.json.exchange.exchangeDate, '2026-12-25');
      assert.equal(ov.json.stats.activeParticipants, 10);

      const pList = await req(baseUrl, `/api/exchanges/${tenExchangeId}/participants`, { token: acct.token });
      assert.equal(pList.status, 200);
      assert.equal(pList.json.totalCount, 10);
      assert.equal(pList.json.activeCount, 10);
      assert.equal(pList.json.withdrawnCount, 0);
      const listedNames = (pList.json.participants as Array<{ displayName: string }>)
        .map((p) => p.displayName)
        .sort();
      assert.deepEqual(listedNames, [...group10Names].sort());

      // Eligible exclusion list has the other 9 active participants (never self)
      const others = (pList.json.participants as Array<{ id: string; isMe: boolean; status: string }>).filter(
        (p) => p.status === 'active' && !p.isMe,
      );
      assert.equal(others.length, 9);
    }

    // Private directional exclusions: Parvatha excludes Rahul; Lakshmi excludes Parvatha
    const lakshmi = group10Accounts[0];
    const parvatha = group10Accounts[1];
    const rahul = group10Accounts[2];

    const pExcl = await req(baseUrl, `/api/exchanges/${tenExchangeId}/restrictions`, {
      method: 'POST',
      token: parvatha.token,
      body: { receiverParticipantId: rahul.participantId },
    });
    assert.equal(pExcl.status, 201);

    const lExcl = await req(baseUrl, `/api/exchanges/${tenExchangeId}/restrictions`, {
      method: 'POST',
      token: lakshmi.token,
      body: { receiverParticipantId: parvatha.participantId },
    });
    assert.equal(lExcl.status, 201);

    // Privacy: organizer sees ONLY own exclusion, never Parvatha's
    const lExclList = await req(baseUrl, `/api/exchanges/${tenExchangeId}/restrictions`, { token: lakshmi.token });
    assert.equal(lExclList.json.restrictions.length, 1);
    assert.equal(lExclList.json.restrictions[0].receiverParticipantId, parvatha.participantId);

    // Cross-exchange exclusion rejected (Daniel's participant ID from unrelated exchange)
    const crossExcl = await req(baseUrl, `/api/exchanges/${tenExchangeId}/restrictions`, {
      method: 'POST',
      token: rahul.token,
      body: { receiverParticipantId: pids.daniel },
    });
    assert.equal(crossExcl.status, 404);

    // Lakshmi starts one shared automatic draw for all 10
    const tenDraw = await req(baseUrl, `/api/exchanges/${tenExchangeId}/draw`, {
      method: 'POST',
      token: lakshmi.token,
    });
    assert.equal(tenDraw.status, 200);
    assert.equal(tenDraw.json.participantCount, 10);
    assert.equal(tenDraw.json.assignments, undefined, 'Draw response must never leak all pairs');

    const tenReceivers = new Set<string>();
    for (const acct of group10Accounts) {
      const a = await req(baseUrl, `/api/exchanges/${tenExchangeId}/my-assignment`, { token: acct.token });
      assert.equal(a.status, 200);
      assert.equal(a.json.ready, true);
      const rid = a.json.recipient.participantId as string;
      assert.notEqual(rid, acct.participantId, 'No self-pairing');
      assert.equal(tenReceivers.has(rid), false, 'No duplicate recipient');
      tenReceivers.add(rid);
      savedAssignments.set(acct.username, rid);
    }
    assert.equal(tenReceivers.size, 10);
    assert.notEqual(savedAssignments.get(parvatha.username), rahul.participantId, 'Parvatha must not draw Rahul');
    assert.notEqual(savedAssignments.get(lakshmi.username), parvatha.participantId, 'Lakshmi must not draw Parvatha');

    // Pagination check on the 10-person exchange
    const paged = await req(baseUrl, `/api/exchanges/${tenExchangeId}/participants?page=1&limit=4`, {
      token: parvatha.token,
    });
    assert.equal(paged.json.participants.length, 4);
    assert.equal(paged.json.totalCount, 10);
    assert.equal(paged.json.totalPages, 3);

    pass('10-person exchange (Lakshmi, Parvatha, Rahul + 7): join, details, exclusions, draw, and privacy verified');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }

  // Restart server AGAIN and verify all 10 participants, exclusions, and assignments persisted in SQLite!
  closeDb();
  const restarted2 = await startTestServer();
  server = restarted2.server;
  baseUrl = restarted2.baseUrl;
  try {
    const lLogin = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'lakshmi_g10', password: pw },
    });
    assert.equal(lLogin.status, 200);
    const pListAfter = await req(baseUrl, `/api/exchanges/${tenExchangeId}/participants`, {
      token: lLogin.json.token,
    });
    assert.equal(pListAfter.status, 200);
    assert.equal(pListAfter.json.totalCount, 10);
    assert.deepEqual(
      (pListAfter.json.participants as Array<{ displayName: string }>).map((p) => p.displayName).sort(),
      [...group10Names].sort(),
    );
    const lAssignAfter = await req(baseUrl, `/api/exchanges/${tenExchangeId}/my-assignment`, {
      token: lLogin.json.token,
    });
    assert.equal(lAssignAfter.json.recipient.participantId, savedAssignments.get('lakshmi_g10'));

    // Logout clears cookie and invalidates DB session
    const logoutResp = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lLogin.json.token}`, Cookie: lakshmiCookie },
    });
    assert.equal(logoutResp.status, 200);
    assert.match(logoutResp.headers.get('set-cookie') ?? '', /Max-Age=0/i);
    assert.equal((await req(baseUrl, '/api/auth/me', { token: lLogin.json.token })).status, 401);
    pass('All 10 participants, exclusions, and assignments persist intact after server restart');

    // Confirm zero Google Sign-In UI/API, zero snowfall toggle/label, and exact new closing section copy
    const checkSourceFiles = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) checkSourceFiles(full);
        else if (/\.(ts|tsx|css)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          assert.ok(!/Snowfall:\s*On/i.test(text), `Unexpected snowfall label found in ${full}`);
          assert.ok(!/toggle.*snow/i.test(text), `Unexpected snowfall toggle found in ${full}`);
          assert.ok(!/accounts\.google\.com|\/api\/auth\/google|googleClientId|google-auth-library/i.test(text), `Unexpected Google auth reference in ${full}`);
        }
      }
    };
    checkSourceFiles('src');
    assert.ok(!/accounts\.google\.com/i.test(fs.readFileSync('index.html', 'utf8')));
    assert.ok(!/google-auth-library/i.test(fs.readFileSync('package.json', 'utf8')));
    assert.ok(!/\/api\/auth\/google/i.test(fs.readFileSync('server.ts', 'utf8')));

    const landingText = fs.readFileSync('src/pages/LandingPage.tsx', 'utf8');
    assert.ok(!/Your secret is safe with us\./i.test(landingText), 'Removed promo block must be gone');
    assert.ok(!/A little wish goes a long way\./i.test(landingText), 'Removed promo block must be gone');
    assert.ok(!/Plans changed\? We/i.test(landingText), 'Removed promo block must be gone');
    assert.ok(landingText.includes('Let the merry little surprises begin!'));
    assert.ok(landingText.includes('One group. Many smiles. A little mystery.'));
    assert.ok(landingText.includes('Bring your favourite people together and let the gifting magic unfold.'));
    assert.ok(landingText.includes('Secret Santa, Sorted'));
    assert.ok(landingText.includes('Made for merry memories ✨'));
    pass('Zero Google Sign-In code, always-on snowfall, and updated LandingPage closing copy verified');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    closeDb();
    fs.rmSync(tempDbDir, { recursive: true, force: true });
  }

  console.log(`\nAll ${passed} real-world verification checks passed.\n`);
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  closeDb();
  fs.rmSync(tempDbDir, { recursive: true, force: true });
  process.exit(1);
});
