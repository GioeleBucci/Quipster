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
 * Returns { uid, value, standout } or null if no clear standout winner exists.
 */
function evaluateScalarCategory(entries, { higherIsBetter = true, minScale, minStandout = 0.35, checkWinner }) {
  if (entries.length < 2) return null;

  let bestVal = entries[0].value;
  for (let i = 1; i < entries.length; i++) {
    if (higherIsBetter ? entries[i].value > bestVal : entries[i].value < bestVal) {
      bestVal = entries[i].value;
    }
  }

  const winners = entries.filter((e) => Math.abs(e.value - bestVal) <= 1e-6);
  // Require a single undisputed winner (skip ties).
  if (winners.length !== 1) return null;

  const winner = winners[0];
  if (typeof checkWinner === 'function' && !checkWinner(winner)) return null;

  const others = entries.filter((e) => e.uid !== winner.uid).map((e) => e.value);
  if (others.length === 0) return null;

  const restMean = mean(others);
  const restStd = stddev(others, restMean);
  const standout = Math.abs(winner.value - restMean) / Math.max(restStd, minScale);

  if (standout < minStandout) return null;
  return { winner, standout };
}

/**
 * Select the most impressive Honorable Mentions from accumulated room.stats.
 *
 * Rules:
 * - Room size <= 4 players -> up to 2 awards; 5+ players -> up to 3 awards.
 * - Pure meritocracy: top standout scores win (same player may win multiple).
 * - Weak or tied categories are skipped.
 */
export function selectHonorableMentions(stats, players, totalRoundsPlayed = 1) {
  const playerList = (players || []).filter((p) => p && p.uid);
  const playerCount = playerList.length;
  if (playerCount < 2 || !stats || typeof stats !== 'object') return [];

  const maxAwards = playerCount <= 4 ? 2 : 3;
  const minSpeedRounds = Math.min(2, Math.max(1, totalRoundsPlayed));
  const candidates = [];

  // 1. ⚡ Speed Demon — fastest average guessing time
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s || s.guessRounds < minSpeedRounds) continue;
      const avgMs = s.guessTimeMs / s.guessRounds;
      if (avgMs > 0) {
        entries.push({ uid: p.uid, value: avgMs });
      }
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: false,
      minScale: 5000
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'speed_demon',
          uid: res.winner.uid,
          avgSec: Number((res.winner.value / 1000).toFixed(1))
        }
      });
    }
  }

  // 2. 🕵️ Master of Mystery — lowest % of friends who spotted their answers (fooled > 50%)
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s || s.spottedOpportunities < 2) continue;
      const fooled = s.spottedOpportunities - s.spottedCount;
      const fooledRate = fooled / s.spottedOpportunities;
      entries.push({
        uid: p.uid,
        value: fooledRate,
        fooled,
        total: s.spottedOpportunities
      });
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: (w) => w.value > 0.5
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'master_of_mystery',
          uid: res.winner.uid,
          pct: Math.round(res.winner.value * 100),
          fooled: res.winner.fooled,
          total: res.winner.total
        }
      });
    }
  }

  // 3. 📖 Open Book — highest % of friends who spotted their answers (>= 60%)
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s || s.spottedOpportunities < 2) continue;
      const spottedRate = s.spottedCount / s.spottedOpportunities;
      entries.push({
        uid: p.uid,
        value: spottedRate,
        spotted: s.spottedCount,
        total: s.spottedOpportunities
      });
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: (w) => w.value >= 0.6
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'open_book',
          uid: res.winner.uid,
          pct: Math.round(res.winner.value * 100),
          spotted: res.winner.spotted,
          total: res.winner.total
        }
      });
    }
  }

  // 4. 🎭 The Usual Suspect — most often wrongly blamed for others' answers (>= 3 blames)
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s) continue;
      entries.push({ uid: p.uid, value: s.wronglyBlamed || 0 });
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: true,
      minScale: 2,
      checkWinner: (w) => w.value >= 3
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'usual_suspect',
          uid: res.winner.uid,
          count: res.winner.value
        }
      });
    }
  }

  // 5. 🧠 Mind Reader — highest overall guessing accuracy % (>= 50%)
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s || s.assignable < 3) continue;
      entries.push({
        uid: p.uid,
        value: s.correct / s.assignable,
        correct: s.correct,
        total: s.assignable
      });
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: true,
      minScale: 0.15,
      checkWinner: (w) => w.value >= 0.5
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'mind_reader',
          uid: res.winner.uid,
          pct: Math.round(res.winner.value * 100),
          correct: res.winner.correct,
          total: res.winner.total
        }
      });
    }
  }

  // 6. 💞 Biggest Fan — nailed one specific friend's answers most consistently
  {
    const entries = [];
    for (const p of playerList) {
      const s = stats[p.uid];
      if (!s) continue;
      const oppsMap = s.targetOpportunities || {};
      const hitsMap = s.spottedByTarget || {};

      let bestPair = null;
      for (const [targetUid, opps] of Object.entries(oppsMap)) {
        if (targetUid === p.uid || opps < 2) continue;
        const hits = hitsMap[targetUid] || 0;
        const rate = hits / opps;
        const score = hits * rate; // rewards both high hit count and consistency
        if (
          !bestPair ||
          score > bestPair.score ||
          (Math.abs(score - bestPair.score) <= 1e-6 && hits > bestPair.hits)
        ) {
          bestPair = { targetUid, hits, total: opps, rate, score };
        }
      }

      if (bestPair) {
        entries.push({
          uid: p.uid,
          value: bestPair.score,
          targetUid: bestPair.targetUid,
          hits: bestPair.hits,
          total: bestPair.total,
          rate: bestPair.rate
        });
      }
    }
    const res = evaluateScalarCategory(entries, {
      higherIsBetter: true,
      minScale: 1.0,
      checkWinner: (w) => w.hits >= Math.min(3, w.total) && w.hits >= 2 && w.rate >= 0.75
    });
    if (res) {
      candidates.push({
        standout: res.standout,
        award: {
          id: 'biggest_fan',
          uid: res.winner.uid,
          targetUid: res.winner.targetUid,
          hits: res.winner.hits,
          total: res.winner.total
        }
      });
    }
  }

  candidates.sort((a, b) => b.standout - a.standout || a.award.id.localeCompare(b.award.id));
  return candidates.slice(0, maxAwards).map((c) => c.award);
}
