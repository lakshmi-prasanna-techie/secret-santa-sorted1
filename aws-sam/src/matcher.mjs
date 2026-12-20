/**
 * Zero-dependency constraint-based Secret Santa matcher for AWS Lambda (Node.js 20 ESM).
 * Mirrors /server/matcher.ts line-for-line in algorithm, repair strategy, diagnostics,
 * and mathematical guarantees so local Express+SQLite and AWS SAM CLI behave identically.
 */

function createRng(seed) {
  if (typeof seed !== 'number') {
    return () => Math.random();
  }
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Builds the directed forbidden edge map: giverId -> Set<receiverId>.
 */
export function buildForbiddenMap(participantIds, restrictions) {
  const forbidden = new Map();
  for (const id of participantIds) {
    forbidden.set(id, new Set([id])); // Self-assignment is always forbidden.
  }

  for (const r of restrictions) {
    if (!participantIds.has(r.giverId) || !participantIds.has(r.receiverId)) {
      continue;
    }
    forbidden.get(r.giverId)?.add(r.receiverId);
    if (r.isMutual) {
      forbidden.get(r.receiverId)?.add(r.giverId);
    }
  }
  return forbidden;
}

/**
 * Strictly validates every Secret Santa invariant.
 */
export function verifyAssignments(participants, restrictions, assignments) {
  const errors = [];
  const activeIds = new Set(participants.map((p) => p.id));
  const seenGivers = new Set();
  const seenReceivers = new Set();
  const forbidden = buildForbiddenMap(activeIds, restrictions);

  for (const [giverId, receiverId] of Object.entries(assignments)) {
    if (!activeIds.has(giverId)) {
      errors.push(`Unknown or withdrawn giver: ${giverId}`);
      continue;
    }
    if (!activeIds.has(receiverId)) {
      errors.push(`Unknown or withdrawn receiver: ${receiverId}`);
      continue;
    }
    if (giverId === receiverId) {
      errors.push(`Self-assignment detected for ${giverId}`);
    }
    if (seenGivers.has(giverId)) {
      errors.push(`Duplicate giver: ${giverId}`);
    }
    if (seenReceivers.has(receiverId)) {
      errors.push(`Duplicate receiver: ${receiverId}`);
    }
    if (forbidden.get(giverId)?.has(receiverId)) {
      errors.push(`Forbidden pairing violated: ${giverId} -> ${receiverId}`);
    }
    seenGivers.add(giverId);
    seenReceivers.add(receiverId);
  }

  for (const id of activeIds) {
    if (!seenGivers.has(id)) {
      errors.push(`Participant missing outgoing assignment: ${id}`);
    }
    if (!seenReceivers.has(id)) {
      errors.push(`Participant missing incoming assignment: ${id}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Uses Kuhn's bipartite matching to detect a maximum matching AND identify a
 * Hall's Marriage Theorem violating subset when a perfect matching doesn't exist.
 */
function findHallBottleneck(ids, allowed) {
  const matchReceiverToGiver = new Map();

  function dfs(giver, visitedReceivers) {
    const candidates = allowed.get(giver) ?? [];
    for (const recv of candidates) {
      if (visitedReceivers.has(recv)) continue;
      visitedReceivers.add(recv);
      const currentGiver = matchReceiverToGiver.get(recv);
      if (!currentGiver || dfs(currentGiver, visitedReceivers)) {
        matchReceiverToGiver.set(recv, giver);
        return true;
      }
    }
    return false;
  }

  const unmatchedGivers = [];
  for (const g of ids) {
    if (!dfs(g, new Set())) {
      unmatchedGivers.push(g);
    }
  }

  const matchGiverToReceiver = new Map();
  for (const [r, g] of matchReceiverToGiver.entries()) {
    matchGiverToReceiver.set(g, r);
  }

  if (unmatchedGivers.length === 0) {
    return { matchGiverToReceiver, violatingGivers: [], allowedUnion: [] };
  }

  // BFS from unmatched givers in the residual alternating graph to find a Hall witness set S where |N(S)| < |S|.
  const visitedGivers = new Set(unmatchedGivers);
  const visitedReceivers = new Set();
  const queue = [...unmatchedGivers];

  while (queue.length > 0) {
    const g = queue.shift();
    for (const r of allowed.get(g) ?? []) {
      if (visitedReceivers.has(r)) continue;
      visitedReceivers.add(r);
      const pairedGiver = matchReceiverToGiver.get(r);
      if (pairedGiver && !visitedGivers.has(pairedGiver)) {
        visitedGivers.add(pairedGiver);
        queue.push(pairedGiver);
      }
    }
  }

  return {
    matchGiverToReceiver,
    violatingGivers: Array.from(visitedGivers),
    allowedUnion: Array.from(visitedReceivers),
  };
}

function diagnoseFailure(participants, allowed, incomingAllowed) {
  const byId = new Map(participants.map((p) => [p.id, p.name]));
  const ids = participants.map((p) => p.id);

  // Check givers with 0 allowed recipients
  const zeroOutgoing = ids.filter((id) => (allowed.get(id)?.length ?? 0) === 0);
  if (zeroOutgoing.length > 0) {
    const names = zeroOutgoing.map((id) => byId.get(id) ?? id);
    return {
      ok: false,
      code: 'ZERO_OUTGOING',
      reason: `${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} no eligible people left to buy a gift for because of the current restrictions.`,
      suggestions: [
        `Remove or relax at least one restriction involving ${names[0]}.`,
        'Invite another participant who is not restricted from being matched with them.',
      ],
      blockedParticipantIds: zeroOutgoing,
    };
  }

  // Check receivers whom nobody is allowed to draw
  const zeroIncoming = ids.filter((id) => (incomingAllowed.get(id)?.length ?? 0) === 0);
  if (zeroIncoming.length > 0) {
    const names = zeroIncoming.map((id) => byId.get(id) ?? id);
    return {
      ok: false,
      code: 'ZERO_INCOMING',
      reason: `Nobody is allowed to buy a gift for ${names.join(', ')} under the current restrictions.`,
      suggestions: [
        `Remove or switch a mutual restriction involving ${names[0]} to one-way if appropriate.`,
        'Invite an additional participant to widen the available pairings.',
      ],
      blockedParticipantIds: zeroIncoming,
    };
  }

  // Check Hall's Marriage Theorem bottleneck
  const hall = findHallBottleneck(ids, allowed);
  if (hall.violatingGivers.length > 0) {
    const giverNames = hall.violatingGivers.map((id) => byId.get(id) ?? id);
    const recvNames = hall.allowedUnion.map((id) => byId.get(id) ?? id);
    return {
      ok: false,
      code: 'HALL_BOTTLENECK',
      reason: `${giverNames.length} participants (${giverNames.join(', ')}) can only be paired with ${recvNames.length} eligible recipient${recvNames.length === 1 ? '' : 's'} (${recvNames.join(', ')}), leaving at least one person without a match.`,
      suggestions: [
        `Relax at least one restriction blocking ${giverNames.join(' or ')} from drawing someone outside that small group.`,
        'Add one or more participants who can freely pair with this group.',
      ],
      blockedParticipantIds: hall.violatingGivers,
    };
  }

  return {
    ok: false,
    code: 'NO_VALID_MATCHING',
    reason: 'No valid Secret Santa arrangement exists with the current participants and restrictions.',
    suggestions: [
      'Remove one or more pairing restrictions and try again.',
      'Ensure there are enough unrestricted participants for everyone to give and receive one gift.',
    ],
    blockedParticipantIds: [],
  };
}

/**
 * Attempts a zero-disruption or minimal-disruption repair when someone withdraws.
 * Matches server/matcher.ts: direct 1-to-1 repair, fast Kuhn bipartite matching
 * on the unmatched subset, then single-edge splice repair.
 */
function tryMinimalRepair(activeIds, allowedSet, previousAssignments) {
  const activeSet = new Set(activeIds);
  const kept = {};
  const usedReceivers = new Set();

  for (const giverId of activeIds) {
    const prevRecv = previousAssignments[giverId];
    if (prevRecv && activeSet.has(prevRecv) && allowedSet.get(giverId)?.has(prevRecv) && !usedReceivers.has(prevRecv)) {
      kept[giverId] = prevRecv;
      usedReceivers.add(prevRecv);
    }
  }

  const unmatchedGivers = activeIds.filter((id) => !(id in kept));
  const unmatchedReceivers = activeIds.filter((id) => !usedReceivers.has(id));

  if (unmatchedGivers.length === 0) {
    return kept;
  }

  // Try matching just the unmatched givers to the unmatched receivers directly (minimum possible change!)
  if (unmatchedGivers.length === 1 && unmatchedReceivers.length === 1) {
    const g = unmatchedGivers[0];
    const r = unmatchedReceivers[0];
    if (allowedSet.get(g)?.has(r)) {
      return { ...kept, [g]: r };
    }
  }

  // Try matching remaining subset via fast Kuhn bipartite matching (leaves all other edges untouched)
  const unmatchedReceiverSet = new Set(unmatchedReceivers);
  const subMatchRecvToGiver = new Map();

  function subDfs(giver, visited) {
    for (const r of allowedSet.get(giver) ?? []) {
      if (!unmatchedReceiverSet.has(r) || visited.has(r)) continue;
      visited.add(r);
      const curr = subMatchRecvToGiver.get(r);
      if (!curr || subDfs(curr, visited)) {
        subMatchRecvToGiver.set(r, giver);
        return true;
      }
    }
    return false;
  }

  let matchedCount = 0;
  for (const g of unmatchedGivers) {
    if (subDfs(g, new Set())) {
      matchedCount++;
    }
  }

  if (matchedCount === unmatchedGivers.length) {
    const subResult = { ...kept };
    for (const [r, g] of subMatchRecvToGiver.entries()) {
      subResult[g] = r;
    }
    return subResult;
  }

  // Try splicing a single existing edge (only 2 givers change!)
  if (unmatchedGivers.length === 1 && unmatchedReceivers.length === 1) {
    const g0 = unmatchedGivers[0];
    const r0 = unmatchedReceivers[0];
    for (const [gx, rx] of Object.entries(kept)) {
      if (allowedSet.get(g0)?.has(rx) && allowedSet.get(gx)?.has(r0)) {
        return {
          ...kept,
          [g0]: rx,
          [gx]: r0,
        };
      }
    }
  }

  return null;
}

/**
 * Finds a maximum-matching-verified perfect assignment using MRV backtracking.
 * When previousAssignments are provided, tries previous receiver FIRST and checks
 * minimum-change solutions quickly.
 */
function solveBacktracking(ids, allowed, previousAssignments) {
  const assignment = new Map();
  const usedReceivers = new Set();
  const n = ids.length;
  let steps = 0;
  const maxSteps = 250000;

  function pickNextGiver() {
    let bestGiver = null;
    let bestCount = Infinity;
    for (const g of ids) {
      if (assignment.has(g)) continue;
      let count = 0;
      for (const r of allowed.get(g) ?? []) {
        if (!usedReceivers.has(r)) count++;
      }
      if (count === 0) return g; // Immediate dead end for fast pruning.
      if (count < bestCount) {
        bestCount = count;
        bestGiver = g;
      }
    }
    return bestGiver;
  }

  function dfs() {
    if (assignment.size === n) return true;
    if (++steps > maxSteps) return false;

    const giver = pickNextGiver();
    if (!giver) return false;

    const candidates = (allowed.get(giver) ?? []).filter((r) => !usedReceivers.has(r));
    if (candidates.length === 0) return false;

    // Order candidates: prefer previous assignment on redraws to minimize churn.
    const prevRecv = previousAssignments?.[giver];
    const ordered =
      prevRecv && candidates.includes(prevRecv)
        ? [prevRecv, ...candidates.filter((r) => r !== prevRecv)]
        : candidates;

    for (const recv of ordered) {
      assignment.set(giver, recv);
      usedReceivers.add(recv);
      if (dfs()) return true;
      assignment.delete(giver);
      usedReceivers.delete(recv);
    }
    return false;
  }

  if (!dfs()) {
    return null;
  }

  const result = {};
  for (const [g, r] of assignment.entries()) {
    result[g] = r;
  }
  return result;
}

/**
 * Main entry point mirroring /server/matcher.ts.
 */
export function solveSecretSanta(input) {
  const participants = Array.isArray(input.participants) ? input.participants : [];
  const restrictions = Array.isArray(input.restrictions) ? input.restrictions : [];
  const withdrawnSet = new Set(Array.isArray(input.withdrawnIds) ? input.withdrawnIds : []);
  const activeParticipants = participants.filter((p) => !withdrawnSet.has(p.id));
  const ids = activeParticipants.map((p) => p.id);
  const idSet = new Set(ids);

  if (activeParticipants.length < 2) {
    return {
      ok: false,
      code: 'TOO_FEW_PARTICIPANTS',
      reason:
        activeParticipants.length === 0
          ? 'There are no active participants in this exchange.'
          : 'At least 2 active participants are required to generate a Secret Santa draw (3 or more recommended).',
      suggestions: ['Invite at least 2 active participants before running the draw.'],
      blockedParticipantIds: [],
    };
  }

  const rng = createRng(input.deterministicSeed);
  const forbidden = buildForbiddenMap(idSet, restrictions);

  const allowed = new Map();
  const allowedSet = new Map();
  const incomingAllowed = new Map();

  for (const id of ids) {
    incomingAllowed.set(id, []);
  }

  for (const g of ids) {
    const blocked = forbidden.get(g) ?? new Set([g]);
    const validReceivers = shuffle(
      ids.filter((r) => !blocked.has(r)),
      rng,
    );
    allowed.set(g, validReceivers);
    allowedSet.set(g, new Set(validReceivers));
    for (const r of validReceivers) {
      incomingAllowed.get(r)?.push(g);
    }
  }

  // Pre-flight feasibility check (also guarantees accurate diagnostics for impossible cases).
  const hasZeroOut = ids.some((id) => (allowed.get(id)?.length ?? 0) === 0);
  const hasZeroIn = ids.some((id) => (incomingAllowed.get(id)?.length ?? 0) === 0);
  if (hasZeroOut || hasZeroIn) {
    return diagnoseFailure(activeParticipants, allowed, incomingAllowed);
  }

  const hallCheck = findHallBottleneck(ids, allowed);
  if (hallCheck.violatingGivers.length > 0) {
    return diagnoseFailure(activeParticipants, allowed, incomingAllowed);
  }

  const prev = input.previousAssignments;
  let assignments = null;
  let strategy = 'fresh_backtracking';

  if (prev && Object.keys(prev).length > 0) {
    const repaired = tryMinimalRepair(ids, allowedSet, prev);
    if (repaired) {
      assignments = repaired;
      strategy = 'minimal_repair';
    } else {
      const biased = solveBacktracking(shuffle(ids, rng), allowed, prev);
      if (biased) {
        assignments = biased;
        strategy = 'biased_backtracking';
      }
    }
  } else {
    assignments = solveBacktracking(shuffle(ids, rng), allowed);
    strategy = 'fresh_backtracking';
  }

  // Guaranteed fallback: Kuhn's perfect matching found by hallCheck is already a valid complete bijection!
  if (!assignments && hallCheck.matchGiverToReceiver.size === ids.length) {
    const fallback = {};
    for (const [g, r] of hallCheck.matchGiverToReceiver.entries()) {
      fallback[g] = r;
    }
    assignments = fallback;
    strategy = prev ? 'biased_backtracking' : 'fresh_backtracking';
  }

  if (!assignments) {
    return diagnoseFailure(activeParticipants, allowed, incomingAllowed);
  }

  // Final strict mathematical verification before returning.
  const verification = verifyAssignments(activeParticipants, restrictions, assignments);
  if (!verification.valid) {
    return {
      ok: false,
      code: 'NO_VALID_MATCHING',
      reason: `Internal matching check failed: ${verification.errors.join('; ')}`,
      suggestions: ['Adjust the restrictions and run the draw again.'],
      blockedParticipantIds: [],
    };
  }

  const changedGiverIds = [];
  let preservedCount = 0;

  if (prev && Object.keys(prev).length > 0) {
    for (const giverId of ids) {
      if (prev[giverId] && prev[giverId] === assignments[giverId]) {
        preservedCount++;
      } else {
        changedGiverIds.push(giverId);
      }
    }
  } else {
    changedGiverIds.push(...ids);
  }

  return {
    ok: true,
    assignments,
    changedGiverIds,
    preservedCount,
    changedCount: changedGiverIds.length,
    strategy,
  };
}

/**
 * Fast O(V * E) bipartite feasibility check mirroring /server/matcher.ts.
 */
export function checkFeasibility(participants, restrictions, withdrawnIds) {
  const withdrawnSet = new Set(Array.isArray(withdrawnIds) ? withdrawnIds : []);
  const activeParticipants = participants.filter((p) => !withdrawnSet.has(p.id));
  const ids = activeParticipants.map((p) => p.id);
  const idSet = new Set(ids);

  if (activeParticipants.length < 2) {
    return {
      feasible: false,
      failure: {
        ok: false,
        code: 'TOO_FEW_PARTICIPANTS',
        reason:
          activeParticipants.length === 0
            ? 'There are no active participants in this exchange.'
            : 'At least 2 active participants are required to generate a Secret Santa draw (3 or more recommended).',
        suggestions: ['Invite at least 2 active participants before running the draw.'],
        blockedParticipantIds: [],
      },
    };
  }

  const forbidden = buildForbiddenMap(idSet, restrictions);
  const allowed = new Map();
  const incomingAllowed = new Map();
  for (const id of ids) {
    incomingAllowed.set(id, []);
  }
  for (const g of ids) {
    const blocked = forbidden.get(g) ?? new Set([g]);
    const validReceivers = ids.filter((r) => !blocked.has(r));
    allowed.set(g, validReceivers);
    for (const r of validReceivers) {
      incomingAllowed.get(r)?.push(g);
    }
  }

  const hasZeroOut = ids.some((id) => (allowed.get(id)?.length ?? 0) === 0);
  const hasZeroIn = ids.some((id) => (incomingAllowed.get(id)?.length ?? 0) === 0);
  if (hasZeroOut || hasZeroIn) {
    return { feasible: false, failure: diagnoseFailure(activeParticipants, allowed, incomingAllowed) };
  }

  const hall = findHallBottleneck(ids, allowed);
  if (hall.violatingGivers.length > 0 || hall.matchGiverToReceiver.size !== ids.length) {
    return { feasible: false, failure: diagnoseFailure(activeParticipants, allowed, incomingAllowed) };
  }

  return { feasible: true };
}
