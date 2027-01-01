import assert from 'node:assert/strict';
import test from 'node:test';

import { accumulateRoundStats, selectHonorableMentions } from '../js/awards.js';

function assertInvariants(awards, playerCount, label) {
  if (playerCount >= 4) {
    assert.equal(awards.length, 3, `${label}: expected 3 awards for ${playerCount} players, got ${awards.length}`);
  } else {
    assert.ok(awards.length <= 2, `${label}: expected <= 2 awards for ${playerCount} players`);
  }
  const uids = new Set(awards.map((a) => a.uid));
  const ids = new Set(awards.map((a) => a.id));
  assert.equal(uids.size, awards.length, `${label}: duplicate player UID`);
  assert.equal(ids.size, awards.length, `${label}: duplicate category ID`);
  assert.equal(
    ids.has('master_of_mystery') && ids.has('usual_suspect'),
    false,
    `${label}: master_of_mystery and usual_suspect must be mutually exclusive`
  );
}

test('4+ player games ALWAYS award 3 distinct Honorable Mentions even when 1 player sweeps #1s', () => {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5'].map((uid) => ({ uid, name: uid }));
  const stats = {
    p1: { guessTimeMs: 12000, guessRounds: 3, correct: 11, assignable: 12, spottedCount: 1, spottedOpportunities: 12, wronglyBlamed: 6, spottedByTarget: { p2: 3 }, targetOpportunities: { p2: 3 } },
    p2: { guessTimeMs: 30000, guessRounds: 3, correct: 5, assignable: 12, spottedCount: 5, spottedOpportunities: 12, wronglyBlamed: 2, spottedByTarget: { p3: 2 }, targetOpportunities: { p3: 3 } },
    p3: { guessTimeMs: 35000, guessRounds: 3, correct: 4, assignable: 12, spottedCount: 5, spottedOpportunities: 12, wronglyBlamed: 2, spottedByTarget: { p4: 1 }, targetOpportunities: { p4: 3 } },
    p4: { guessTimeMs: 40000, guessRounds: 3, correct: 4, assignable: 12, spottedCount: 5, spottedOpportunities: 12, wronglyBlamed: 1, spottedByTarget: { p5: 1 }, targetOpportunities: { p5: 3 } },
    p5: { guessTimeMs: 45000, guessRounds: 3, correct: 3, assignable: 12, spottedCount: 5, spottedOpportunities: 12, wronglyBlamed: 1, spottedByTarget: { p1: 1 }, targetOpportunities: { p1: 3 } }
  };

  const awards = selectHonorableMentions(stats, players, 3);
  assertInvariants(awards, 5, 'Dominant 1-player sweep (5p)');
});

test('4+ player games ALWAYS award 3 distinct Honorable Mentions under heavy ties and extreme accuracy', () => {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5'].map((uid) => ({ uid, name: uid }));

  // Total ties across every category
  const tiedStats = {};
  players.forEach((p, idx) => {
    const target = players[(idx + 1) % players.length].uid;
    tiedStats[p.uid] = {
      guessTimeMs: 25000,
      guessRounds: 3,
      correct: 6,
      assignable: 12,
      spottedCount: 6,
      spottedOpportunities: 12,
      wronglyBlamed: 2,
      spottedByTarget: { [target]: 2 },
      targetOpportunities: { [target]: 3 }
    };
  });
  assertInvariants(selectHonorableMentions(tiedStats, players, 3), 5, 'Total tie (5p)');

  // 100% accuracy (nobody fooled, 0 blames)
  const perfectStats = {};
  players.forEach((p, idx) => {
    const target = players[(idx + 1) % players.length].uid;
    perfectStats[p.uid] = {
      guessTimeMs: (15 + idx * 4) * 3000,
      guessRounds: 3,
      correct: 12,
      assignable: 12,
      spottedCount: 12,
      spottedOpportunities: 12,
      wronglyBlamed: 0,
      spottedByTarget: { [target]: 3 },
      targetOpportunities: { [target]: 3 }
    };
  });
  assertInvariants(selectHonorableMentions(perfectStats, players, 3), 5, '100% accuracy (5p)');
});

test('200 simulated 4..8-player games consistently produce exactly 3 distinct Honorable Mentions', () => {
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let g = 0; g < 200; g++) {
    const n = 4 + (g % 5);
    const rounds = 3 + (g % 3);
    const players = Array.from({ length: n }, (_, i) => ({ uid: `u${i + 1}`, name: `P${i + 1}` }));
    let stats = {};

    for (let r = 1; r <= rounds; r++) {
      const authors = players.map((p, i) => ({ uid: p.uid, answerId: `r${r}_a${i}` }));
      const validAnswerIds = authors.map((a) => a.answerId);
      const startMs = r * 100_000;
      const guesses = players.map((p) => {
        const others = players.filter((o) => o.uid !== p.uid);
        const shuffled = [...others].sort(() => rand() - 0.5);
        const guessMap = {};
        others.forEach((o, idx) => {
          const ansId = authors.find((a) => a.uid === o.uid).answerId;
          guessMap[ansId] = rand() < 0.45 ? o.uid : shuffled[idx].uid;
        });
        return {
          uid: p.uid,
          guesses: guessMap,
          submittedAt: { toMillis: () => startMs + Math.floor(4000 + rand() * 45_000) }
        };
      });

      stats = accumulateRoundStats(stats, {
        authors,
        guesses,
        validAnswerIds,
        players,
        phaseStartedAt: { toMillis: () => startMs },
        phaseDurationSec: 60
      });
    }

    const awards = selectHonorableMentions(stats, players, rounds);
    assertInvariants(awards, n, `Simulated game #${g} (${n}p, ${rounds}r)`);
  }
});
