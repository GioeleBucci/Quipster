import { toMillis } from './scoring.js';

function emptyPlayerStats() {
  return {
    guessTimeMs: 0,
    guessRounds: 0,
    correct: 0,
    assignable: 0,
    spottedCount: 0,
    spottedOpportunities: 0,
    wronglyBlamed: 0,
    spottedByTarget: {},
    targetOpportunities: {}
  };
}

function cloneStatsMap(prevStats, playerUids) {
  const next = {};
  const source = prevStats && typeof prevStats === 'object' ? prevStats : {};
  const allUids = new Set([...Object.keys(source), ...playerUids]);

  for (const uid of allUids) {
    const prev = source[uid] && typeof source[uid] === 'object' ? source[uid] : {};
    next[uid] = {
      guessTimeMs: Number(prev.guessTimeMs) || 0,
      guessRounds: Number(prev.guessRounds) || 0,
      correct: Number(prev.correct) || 0,
      assignable: Number(prev.assignable) || 0,
      spottedCount: Number(prev.spottedCount) || 0,
      spottedOpportunities: Number(prev.spottedOpportunities) || 0,
      wronglyBlamed: Number(prev.wronglyBlamed) || 0,
      spottedByTarget: { ...(prev.spottedByTarget || {}) },
      targetOpportunities: { ...(prev.targetOpportunities || {}) }
    };
  }
  return next;
}

/**
 * Accumulate one completed round's guessing data into room.stats.
 * Pure & deterministic — runs inside the host's advanceFromGuessing transaction.
 */
export function accumulateRoundStats(
  prevStats,
  { authors, guesses, validAnswerIds, players, phaseStartedAt, phaseDurationSec }
) {
  const playerUids = (players || []).map((p) => p.uid).filter(Boolean);
  const stats = cloneStatsMap(prevStats, playerUids);

  const validSet = new Set(validAnswerIds || []);
  const authorByAnswer = new Map();
  for (const a of authors || []) {
    if (a.answerId && a.uid && validSet.has(a.answerId)) {
      authorByAnswer.set(a.answerId, a.uid);
    }
  }

  const validAuthors = [...authorByAnswer.values()];
  const startedAtMs = toMillis(phaseStartedAt);
  const maxReasonableMs = Math.max(10_000, ((phaseDurationSec || 60) + 15) * 1000);

  for (const gDoc of guesses || []) {
    const guesserUid = gDoc.uid;
    if (!guesserUid) continue;
    if (!stats[guesserUid]) stats[guesserUid] = emptyPlayerStats();
    const gStats = stats[guesserUid];

    // Record guessing speed (only if there was at least 1 other player's answer to match).
    const assignableAuthors = validAuthors.filter((authorUid) => authorUid !== guesserUid);
    const submittedAtMs = toMillis(gDoc.submittedAt);
    if (assignableAuthors.length > 0 && startedAtMs !== null && submittedAtMs !== null) {
      const elapsedMs = Math.max(0, Math.min(maxReasonableMs, submittedAtMs - startedAtMs));
      gStats.guessTimeMs += elapsedMs;
      gStats.guessRounds += 1;
    }

    // Track per-target & overall opportunities for guessers who actually submitted.
    gStats.assignable += assignableAuthors.length;
    for (const authorUid of assignableAuthors) {
      if (!stats[authorUid]) stats[authorUid] = emptyPlayerStats();
      stats[authorUid].spottedOpportunities += 1;
      gStats.targetOpportunities[authorUid] = (gStats.targetOpportunities[authorUid] || 0) + 1;
    }

    const guessMap = gDoc.guesses && typeof gDoc.guesses === 'object' ? gDoc.guesses : {};
    const usedTargets = new Set();

    for (const [answerId, guessedUid] of Object.entries(guessMap)) {
      if (!validSet.has(answerId)) continue;
      if (typeof guessedUid !== 'string' || !guessedUid) continue;
      const realAuthor = authorByAnswer.get(answerId);
      if (!realAuthor) continue;
      if (realAuthor === guesserUid || guessedUid === guesserUid) continue;
      if (usedTargets.has(guessedUid)) continue;
      usedTargets.add(guessedUid);

      if (realAuthor === guessedUid) {
        gStats.correct += 1;
        stats[realAuthor].spottedCount += 1;
        gStats.spottedByTarget[realAuthor] = (gStats.spottedByTarget[realAuthor] || 0) + 1;
      } else {
        if (!stats[guessedUid]) stats[guessedUid] = emptyPlayerStats();
        stats[guessedUid].wronglyBlamed += 1;
      }
    }
  }

  return stats;
}

function mean(nums) {
  if (!nums.length) return 0;
  return nums.reduce((acc, n) => acc + n, 0) / nums.length;
}

function stddev(nums, avg) {
  if (!nums.length) return 0;
  const variance = nums.reduce((acc, n) => acc + (n - avg) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

/**
 * Evaluate a single-scalar category where either higher or lower is better.
 * - strict (`allowTies = false`): requires a single undisputed #1 winner exceeding `minStandout`.
 * - relaxed (`allowTies = true`): returns all tied #1 winners so the subset optimizer can assign
 *   one without colliding with a player who already won another category.
 */
function evaluateScalarCategory(
  entries,
  { higherIsBetter = true, minScale, minStandout = 0.35, checkWinner, allowTies = false }
) {
  if (entries.length < 2) return [];

  let bestVal = entries[0].value;
  for (let i = 1; i < entries.length; i++) {
    if (higherIsBetter ? entries[i].value > bestVal : entries[i].value < bestVal) {
      bestVal = entries[i].value;
    }
  }

  const winners = entries.filter((e) => Math.abs(e.value - bestVal) <= 1e-6);
  if (!allowTies && winners.length !== 1) return [];

  const results = [];
  for (const winner of winners) {
    if (typeof checkWinner === 'function' && !checkWinner(winner)) continue;
    const others = entries.filter((e) => e.uid !== winner.uid).map((e) => e.value);
    if (others.length === 0) continue;

    const restMean = mean(others);
    const restStd = stddev(others, restMean);
    const standout = Math.abs(winner.value - restMean) / Math.max(restStd, minScale);
    if (standout < minStandout) continue;

    results.push({ winner, standout });
  }
  return results;
}

const MUTUALLY_EXCLUSIVE_PAIR = new Set(['master_of_mystery', 'usual_suspect']);

function isExclusiveConflict(idA, idB) {
  return idA !== idB && MUTUALLY_EXCLUSIVE_PAIR.has(idA) && MUTUALLY_EXCLUSIVE_PAIR.has(idB);
}

/**
 * Find the valid subset of `candidates` (size <= maxCount, all distinct winner UIDs,
 * distinct category IDs, never both master_of_mystery and usual_suspect, and compatible
 * with pre-selected sets) that maximizes (count, tierSum, totalStandout).
 */
function pickOptimalDistinctSubset(candidates, maxCount, usedUids = new Set(), usedIds = new Set()) {
  if (maxCount <= 0 || candidates.length === 0) return [];

  let best = [];
  let bestTierSum = -1;
  let bestScore = -1;
  let bestKey = '';

  const current = [];
  const currentUids = new Set(usedUids);
  const currentIds = new Set(usedIds);

  function backtrack(startIdx, tierSum, scoreSum) {
    if (current.length > 0) {
      const isBetterCount = current.length > best.length;
      const isSameCount = current.length === best.length;
      const isBetterTier = isSameCount && tierSum > bestTierSum;
      const isSameTier = isSameCount && tierSum === bestTierSum;
      const key = current
        .map((c) => `${c.award.id}:${c.award.uid}`)
        .sort()
        .join(',');

      if (
        isBetterCount ||
        isBetterTier ||
        (isSameTier && scoreSum > bestScore + 1e-9) ||
        (isSameTier && Math.abs(scoreSum - bestScore) <= 1e-9 && (!bestKey || key < bestKey))
      ) {
        best = [...current];
        bestTierSum = tierSum;
        bestScore = scoreSum;
        bestKey = key;
      }
    }

    if (current.length >= maxCount) return;

    for (let i = startIdx; i < candidates.length; i++) {
      const cand = candidates[i];
      const { id, uid } = cand.award;
      if (currentUids.has(uid) || currentIds.has(id)) continue;

      let conflicts = false;
      for (const existingId of currentIds) {
        if (isExclusiveConflict(id, existingId)) {
          conflicts = true;
          break;
        }
      }
      if (conflicts) continue;

      current.push(cand);
      currentUids.add(uid);
      currentIds.add(id);

      backtrack(i + 1, tierSum + (cand.tier || 0), scoreSum + cand.standout);

      current.pop();
      currentUids.delete(uid);
      currentIds.delete(id);
    }
  }

  backtrack(0, 0, 0);
  return best;
}

function buildCategoryEntries(stats, playerList, totalRoundsPlayed, { relaxedThresholds = false } = {}) {
  const minSpeedRounds = relaxedThresholds ? 1 : Math.min(2, Math.max(1, totalRoundsPlayed));

  const speedEntries = [];
  for (const p of playerList) {
    const s = stats[p.uid];
    if (!s || s.guessRounds < minSpeedRounds) continue;
    const avgMs = s.guessTimeMs / s.guessRounds;
    if (avgMs > 0) {
      speedEntries.push({ uid: p.uid, value: avgMs });
    }
  }

  const mysteryEntries = [];
  const openBookEntries = [];
  for (const p of playerList) {
    const s = stats[p.uid];
    const minOpps = relaxedThresholds ? 1 : 2;
    if (!s || s.spottedOpportunities < minOpps) continue;
    const fooled = s.spottedOpportunities - s.spottedCount;
    mysteryEntries.push({
      uid: p.uid,
      value: fooled / s.spottedOpportunities,
      fooled,
      total: s.spottedOpportunities
    });
    openBookEntries.push({
      uid: p.uid,
      value: s.spottedCount / s.spottedOpportunities,
      spotted: s.spottedCount,
      total: s.spottedOpportunities
    });
  }

  const suspectEntries = [];
  for (const p of playerList) {
    const s = stats[p.uid];
    if (!s) continue;
    suspectEntries.push({ uid: p.uid, value: s.wronglyBlamed || 0 });
  }

  const mindReaderEntries = [];
  for (const p of playerList) {
    const s = stats[p.uid];
    const minAssignable = relaxedThresholds ? 1 : 3;
    if (!s || s.assignable < minAssignable) continue;
    mindReaderEntries.push({
      uid: p.uid,
      value: s.correct / s.assignable,
      correct: s.correct,
      total: s.assignable
    });
  }

  const fanEntries = [];
  for (const p of playerList) {
    const s = stats[p.uid];
    if (!s) continue;
    const oppsMap = s.targetOpportunities || {};
    const hitsMap = s.spottedByTarget || {};

    let bestPair = null;
    const minTargetOpps = relaxedThresholds ? 1 : 2;
    for (const [targetUid, opps] of Object.entries(oppsMap)) {
      if (targetUid === p.uid || opps < minTargetOpps) continue;
      const hits = hitsMap[targetUid] || 0;
      const rate = hits / opps;
      const score = hits * rate;
      if (
        !bestPair ||
        score > bestPair.score ||
        (Math.abs(score - bestPair.score) <= 1e-6 && hits > bestPair.hits)
      ) {
        bestPair = { targetUid, hits, total: opps, rate, score };
      }
    }

    if (bestPair) {
      fanEntries.push({
        uid: p.uid,
        value: bestPair.score,
        targetUid: bestPair.targetUid,
        hits: bestPair.hits,
        total: bestPair.total,
        rate: bestPair.rate
      });
    }
  }

  return {
    speedEntries,
    mysteryEntries,
    openBookEntries,
    suspectEntries,
    mindReaderEntries,
    fanEntries
  };
}

function makeAwardObject(id, entry) {
  if (id === 'speed_demon') {
    return { id, uid: entry.uid, avgSec: Number((entry.value / 1000).toFixed(1)) };
  }
  if (id === 'master_of_mystery') {
    return { id, uid: entry.uid, pct: Math.round(entry.value * 100), fooled: entry.fooled, total: entry.total };
  }
  if (id === 'open_book') {
    return { id, uid: entry.uid, pct: Math.round(entry.value * 100), spotted: entry.spotted, total: entry.total };
  }
  if (id === 'usual_suspect') {
    return { id, uid: entry.uid, count: entry.value };
  }
  if (id === 'mind_reader') {
    return { id, uid: entry.uid, pct: Math.round(entry.value * 100), correct: entry.correct, total: entry.total };
  }
  return {
    id: 'biggest_fan',
    uid: entry.uid,
    targetUid: entry.targetUid,
    hits: entry.hits,
    total: entry.total
  };
}

/**
 * Evaluate all 6 Honorable Mentions categories using the given constraints.
 */
function evaluateAllCategories(
  stats,
  playerList,
  totalRoundsPlayed,
  { minStandout = 0.35, allowTies = false, relaxedThresholds = false, tier = 4 } = {}
) {
  const {
    speedEntries,
    mysteryEntries,
    openBookEntries,
    suspectEntries,
    mindReaderEntries,
    fanEntries
  } = buildCategoryEntries(stats, playerList, totalRoundsPlayed, { relaxedThresholds });

  const defs = [
    {
      id: 'speed_demon',
      entries: speedEntries,
      higherIsBetter: false,
      minScale: 5000,
      checkWinner: (w) => w.value > 0
    },
    {
      id: 'master_of_mystery',
      entries: mysteryEntries,
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: relaxedThresholds ? (w) => w.fooled >= 1 : (w) => w.value > 0.5
    },
    {
      id: 'open_book',
      entries: openBookEntries,
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: relaxedThresholds ? (w) => w.spotted >= 1 : (w) => w.value >= 0.6
    },
    {
      id: 'usual_suspect',
      entries: suspectEntries,
      higherIsBetter: true,
      minScale: 2,
      checkWinner: relaxedThresholds ? (w) => w.value >= 1 : (w) => w.value >= 3
    },
    {
      id: 'mind_reader',
      entries: mindReaderEntries,
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: relaxedThresholds ? (w) => w.correct >= 1 : (w) => w.value >= 0.5
    },
    {
      id: 'biggest_fan',
      entries: fanEntries,
      higherIsBetter: true,
      minScale: 1.0,
      checkWinner: relaxedThresholds
        ? (w) => w.hits >= 1
        : (w) => w.hits >= Math.min(3, w.total) && w.hits >= 2 && w.rate >= 0.75
    }
  ];

  const candidates = [];
  for (const def of defs) {
    const matches = evaluateScalarCategory(def.entries, {
      higherIsBetter: def.higherIsBetter,
      minScale: def.minScale,
      minStandout,
      checkWinner: def.checkWinner,
      allowTies
    });
    for (const m of matches) {
      candidates.push({
        tier,
        standout: m.standout,
        award: makeAwardObject(def.id, m.winner)
      });
    }
  }
  return candidates;
}

/**
 * Last-resort filler candidates when a 4+ player game still has < 3 distinct winners
 * (e.g. when 1-2 dominant players swept #1 across every category). Ranks remaining
 * unawarded players inside remaining compatible categories so 4+ player games ALWAYS
 * deliver 3 distinct Honorable Mentions whenever players actually played.
 */
function buildRemainingPlayerCandidates(stats, playerList, totalRoundsPlayed, usedUids, usedIds) {
  const {
    speedEntries,
    mysteryEntries,
    openBookEntries,
    suspectEntries,
    mindReaderEntries,
    fanEntries
  } = buildCategoryEntries(stats, playerList, totalRoundsPlayed, { relaxedThresholds: true });

  const defs = [
    { id: 'speed_demon', entries: speedEntries, higherIsBetter: false, valid: (e) => e.value > 0 },
    { id: 'mind_reader', entries: mindReaderEntries, higherIsBetter: true, valid: (e) => e.correct >= 1 },
    { id: 'open_book', entries: openBookEntries, higherIsBetter: true, valid: (e) => e.spotted >= 1 },
    { id: 'master_of_mystery', entries: mysteryEntries, higherIsBetter: true, valid: (e) => e.fooled >= 1 },
    { id: 'biggest_fan', entries: fanEntries, higherIsBetter: true, valid: (e) => e.hits >= 1 },
    { id: 'usual_suspect', entries: suspectEntries, higherIsBetter: true, valid: (e) => e.value >= 1 }
  ];

  const candidates = [];
  for (const def of defs) {
    if (usedIds.has(def.id)) continue;
    let conflicts = false;
    for (const existingId of usedIds) {
      if (isExclusiveConflict(def.id, existingId)) {
        conflicts = true;
        break;
      }
    }
    if (conflicts) continue;

    const sortedAll = [...def.entries]
      .filter(def.valid)
      .sort((a, b) => (def.higherIsBetter ? b.value - a.value : a.value - b.value) || a.uid.localeCompare(b.uid));
    if (sortedAll.length === 0) continue;

    // Pick the top-ranked remaining unawarded player(s) in this category.
    const remaining = sortedAll.filter((e) => !usedUids.has(e.uid));
    if (remaining.length === 0) continue;

    // Include up to top 2 remaining players so the optimizer can resolve cross-category UID overlaps.
    for (let r = 0; r < Math.min(2, remaining.length); r++) {
      const entry = remaining[r];
      const overallRank = sortedAll.findIndex((e) => e.uid === entry.uid);
      const rankScore = Math.max(0.01, 1 / (overallRank + 1));
      candidates.push({
        tier: 1,
        standout: rankScore,
        award: makeAwardObject(def.id, entry)
      });
    }
  }
  return candidates;
}

/**
 * Select the most impressive Honorable Mentions from accumulated room.stats.
 *
 * Rules:
 * - Room size >= 4 players -> ALWAYS targets 3 distinct players (whenever enough players
 *   participated in the game); < 4 players -> up to 2 distinct players.
 * - Each player receives at most 1 award.
 * - `master_of_mystery` and `usual_suspect` are mutually exclusive (at most one per game).
 * - Multi-tier selection:
 *   - Tier 4: Undisputed #1 winners passing full thresholds & strict standout margin (0.35).
 *   - Tier 3 (4+ players if < 3): Undisputed #1 winners passing full thresholds (standout >= 0).
 *   - Tier 2 (4+ players if < 3): #1 / tied-#1 winners with relaxed category minimums.
 *   - Tier 1 (4+ players if < 3): Best remaining unawarded players in unused categories so
 *     a single dominant player sweeping #1s never starves a 4+ player room below 3 awards.
 */
export function selectHonorableMentions(stats, players, totalRoundsPlayed = 1) {
  const playerList = (players || []).filter((p) => p && p.uid);
  const playerCount = playerList.length;
  if (playerCount < 2 || !stats || typeof stats !== 'object') return [];

  const maxAwards = playerCount >= 4 ? 3 : 2;

  // Tier 4: Strict standout #1 winners.
  const strictCandidates = evaluateAllCategories(stats, playerList, totalRoundsPlayed, {
    minStandout: 0.35,
    allowTies: false,
    relaxedThresholds: false,
    tier: 4
  });

  if (playerCount < 4) {
    const chosen = pickOptimalDistinctSubset(strictCandidates, maxAwards);
    chosen.sort((a, b) => b.standout - a.standout || a.award.id.localeCompare(b.award.id));
    return chosen.map((c) => c.award);
  }

  let chosen = pickOptimalDistinctSubset(strictCandidates, maxAwards);

  // Tier 3: Relax standout margin (still undisputed #1 + full category thresholds),
  // optimizing jointly with Tier 4 so mutual-exclusion choices can reach 3 distinct winners.
  if (chosen.length < maxAwards) {
    const relaxedMargin = evaluateAllCategories(stats, playerList, totalRoundsPlayed, {
      minStandout: 0,
      allowTies: false,
      relaxedThresholds: false,
      tier: 3
    });
    const merged = dedupeBestCandidates([...strictCandidates, ...relaxedMargin]);
    chosen = pickOptimalDistinctSubset(merged, maxAwards);
  }

  // Tier 2: Allow tied #1s and relaxed category thresholds to reach 3 distinct winners.
  if (chosen.length < maxAwards) {
    const relaxedAll = evaluateAllCategories(stats, playerList, totalRoundsPlayed, {
      minStandout: 0,
      allowTies: true,
      relaxedThresholds: true,
      tier: 2
    });
    const relaxedMargin = evaluateAllCategories(stats, playerList, totalRoundsPlayed, {
      minStandout: 0,
      allowTies: false,
      relaxedThresholds: false,
      tier: 3
    });
    const merged = dedupeBestCandidates([...strictCandidates, ...relaxedMargin, ...relaxedAll]);
    chosen = pickOptimalDistinctSubset(merged, maxAwards);
  }

  // Tier 1: Final safety net — fill remaining slots with the highest-ranked unawarded players
  // across unused compatible categories so 4+ player games ALWAYS get 3 Honorable Mentions.
  if (chosen.length < maxAwards) {
    const usedUids = new Set(chosen.map((c) => c.award.uid));
    const usedIds = new Set(chosen.map((c) => c.award.id));
    const fillers = buildRemainingPlayerCandidates(
      stats,
      playerList,
      totalRoundsPlayed,
      usedUids,
      usedIds
    );
    const extras = pickOptimalDistinctSubset(fillers, maxAwards - chosen.length, usedUids, usedIds);
    chosen.push(...extras);
  }

  chosen.sort(
    (a, b) =>
      (b.tier || 0) - (a.tier || 0) ||
      b.standout - a.standout ||
      a.award.id.localeCompare(b.award.id)
  );
  return chosen.map((c) => c.award);
}

function dedupeBestCandidates(list) {
  const bestByKey = new Map();
  for (const cand of list) {
    const key = `${cand.award.id}:${cand.award.uid}`;
    const prev = bestByKey.get(key);
    if (
      !prev ||
      (cand.tier || 0) > (prev.tier || 0) ||
      ((cand.tier || 0) === (prev.tier || 0) && cand.standout > prev.standout)
    ) {
      bestByKey.set(key, cand);
    }
  }
  return [...bestByKey.values()];
}
