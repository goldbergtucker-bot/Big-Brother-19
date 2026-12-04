/*
 * BIG BROTHER SIMULATOR — RELATIONSHIP / ALLIANCE ENGINE
 *
 * Owns pairwise relationship math, alliance formation, and the social
 * "AI" decisions (who to nominate, whether to use the veto, who to
 * evict, who to take to final 2, how jury votes).
 */

(function () {
  const ALLIANCE_NAMES = [
    "The Committee", "Iron Circle", "The Hive", "Backdoor Bandits",
    "The Six", "Loose Cannons", "The Inner Ring", "Final Say",
    "The Wildcards", "Trust Fall", "The Vault", "Common Ground"
  ];

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function rel(state, aId, bId) {
    const r = state.relationships?.[aId]?.[bId];
    return r || { friendship:50, trust:50, loyalty:50, rivalry:0, respect:50, attraction:0, type:"Unspecified" };
  }

  function n(v, fallback=50) {
    const x=Number(v);
    return Number.isFinite(x) ? x : fallback;
  }

  // The relationship editor stores all six traits on a 0–100 scale. Keep
  // the engine on that same scale so custom settings are actually meaningful
  // to nominations, veto decisions, votes and the finale.
  function bondScore(state, aId, bId) {
    const r = rel(state, aId, bId);
    return (n(r.friendship)+n(r.trust)+n(r.loyalty)+n(r.respect)-n(r.rivalry,0)) / 4;
  }

  function relationshipBias(state, aId, bId) {
    const r=rel(state,aId,bId);
    let v=(n(r.friendship)-50)*0.32 + (n(r.trust)-50)*0.34 + (n(r.loyalty)-50)*0.30;
    v -= n(r.rivalry,0)*0.55;
    v += (n(r.respect)-50)*0.16;
    if(r.type === "Showmance" || r.type === "Bromance" || r.type === "Best Friends") v += 8;
    if(r.type === "Rivalry" || r.type === "Frenemies") v -= 8;
    if(window.StoryLedger) v += window.StoryLedger.bias(state, aId, bId);
    return v;
  }

  function adjustPair(state, aId, bId, deltas) {
    [[aId, bId], [bId, aId]].forEach(([x, y]) => {
      const r = rel(state, x, y);
      if (!r) return;
      Object.keys(deltas).forEach(k => {
        if (typeof r[k] !== "number") return;
        r[k] = clamp(r[k] + deltas[k], 0, 100);
      });
    });
  }

  function activeAlliances(state) {
    return state.alliances.filter(a => a.active !== false);
  }

  function alliesOf(state, hgId) {
    return activeAlliances(state).filter(a => a.memberIds.includes(hgId));
  }

  function isAllyOf(state, aId, bId) {
    return activeAlliances(state).some(a => a.memberIds.includes(aId) && a.memberIds.includes(bId));
  }

  function allianceStrengthBetween(state, aId, bId) {
    const matches = activeAlliances(state).filter(a => a.memberIds.includes(aId) && a.memberIds.includes(bId));
    if (!matches.length) return 0;
    return Math.max(...matches.map(a => Number(a.strength ?? 70)));
  }

  function livingHouseguests(state) {
    return state.houseguests.filter(h => h.active);
  }

  /** Occasionally forms a new alliance among houseguests with strong mutual bonds. */
  function formAlliances(state, week) {
    const living = livingHouseguests(state);
    if (living.length < 3) return null;

    const usedNames = new Set(state.alliances.map(a => a.name));
    const pairs = [];
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) {
        const a = living[i], b = living[j];
        if (isAllyOf(state, a.id, b.id)) continue;
        const score = bondScore(state, a.id, b.id);
        if (score >= 62) pairs.push({ a, b, score });
      }
    }
    if (!pairs.length) return null;
    pairs.sort((x, y) => y.score - x.score);

    // Seed a new alliance from the strongest pair, then pull in others
    // who bond well with both seed members.
    const seed = pairs[0];
    const memberIds = new Set([seed.a.id, seed.b.id]);
    for (const hg of living) {
      if (memberIds.has(hg.id) || memberIds.size >= 5) continue;
      const scores = [...memberIds].map(id => bondScore(state, hg.id, id));
      const avg = scores.reduce((s, v) => s + v, 0) / scores.length;
      if (avg >= 60 && Math.random() < 0.55) memberIds.add(hg.id);
    }
    if (memberIds.size < 2) return null;

    let name = ALLIANCE_NAMES.find(n => !usedNames.has(n));
    if (!name) name = `Alliance ${state.alliances.length + 1}`;

    const alliance = {
      id: `alliance-${state.alliances.length + 1}`,
      name,
      memberIds: [...memberIds],
      formedWeek: week,
      active: true,
      type: "Simulated Alliance"
    };
    state.alliances.push(alliance);
    alliance.memberIds.forEach(id => {
      state.houseguests.find(h => h.id === id).allianceIds.push(alliance.id);
    });

    // Forming an alliance strengthens the bonds inside it.
    alliance.memberIds.forEach(aId => {
      alliance.memberIds.forEach(bId => {
        if (aId !== bId) adjustPair(state, aId, bId, { trust: 10, loyalty: 12, friendship: 6 });
      });
    });

    return alliance;
  }

  /** Marks alliances dead once they no longer have 2+ living members. */
  function pruneAlliances(state) {
    state.alliances.forEach(a => {
      const livingCount = a.memberIds.filter(id => {
        const hg = state.houseguests.find(h => h.id === id);
        return hg && hg.active;
      }).length;
      if (livingCount < 2) a.active = false;
    });
  }

  /**
   * HOH nomination logic.  Nominations are not simply random: the engine
   * weighs personal relationships, alliances, rivalry, strategic threat,
   * competition threat, and the HOH's own ratings.  Allies are heavily
   * protected unless the HOH is desperate or the alliance is already
   * breaking down.
   */
  function pickNominees(state, hoh, eligible, count) {
    // Strategy layer: sometimes an HOH deliberately attacks a duo instead of
    // making two unrelated nominations. This is intentionally probabilistic so
    // it does not happen every week. Strong mutual bonds, showmances/bromances,
    // alliance ties, and combined competition threat make a duo more likely to
    // be targeted together.
    if (count === 2 && eligible.length >= 2) {
      const pairs = [];
      for (let i = 0; i < eligible.length; i++) {
        for (let j = i + 1; j < eligible.length; j++) {
          const a = eligible[i], b = eligible[j];
          const ab = rel(state, a.id, b.id) || {};
          const ba = rel(state, b.id, a.id) || {};
          const mutualBond = (bondScore(state, a.id, b.id) + bondScore(state, b.id, a.id)) / 2;
          const duoType = [ab.type, ba.type].some(t =>
            ["Showmance", "Bromance", "Best Friends"].includes(t)
          );
          const sameAlliance = isAllyOf(state, a.id, b.id);
          const duoThreat =
            ((Number(a.ratings?.physical || 50) + Number(a.ratings?.mental || 50) + Number(a.ratings?.strategic || 50)) / 3) +
            ((Number(b.ratings?.physical || 50) + Number(b.ratings?.mental || 50) + Number(b.ratings?.strategic || 50)) / 3);
          const hohBond = (bondScore(state, hoh.id, a.id) + bondScore(state, hoh.id, b.id)) / 2;
          const rivalry = ((Number(rel(state, hoh.id, a.id)?.rivalry || 0)) + (Number(rel(state, hoh.id, b.id)?.rivalry || 0))) / 2;
          let score = mutualBond * 0.42 + duoThreat * 0.28 + (duoType ? 16 : 0) + (sameAlliance ? 12 : 0);
          score += rivalry * 0.18 - hohBond * 0.20;
          pairs.push({ a, b, score, duoType, sameAlliance });
        }
      }
      pairs.sort((x, y) => y.score - x.score);
      const bestPair = pairs[0];
      const hohStrategy = Number(hoh.ratings?.strategic || 50);
      const duoChance = 0.16 + Math.max(0, hohStrategy - 45) / 210;
      if (bestPair && bestPair.score >= 55 && Math.random() < duoChance) {
        return [bestPair.a, bestPair.b];
      }
    }

    const scored = eligible.map(hg => {
      const r = rel(state, hoh.id, hg.id) || {};
      const bond = bondScore(state, hoh.id, hg.id);
      const rival = Number(r.rivalry || 0);
      const alliance = isAllyOf(state, hoh.id, hg.id);
      const allianceStrength = allianceStrengthBetween(state, hoh.id, hg.id);
      const strategicThreat = Number(hg.ratings?.strategic || 50);
      const compThreat = (Number(hg.ratings?.physical || 50) + Number(hg.ratings?.mental || 50)) / 2;
      let score = bond * 0.40 + relationshipBias(state, hoh.id, hg.id);
      score -= strategicThreat * 0.16 + compThreat * 0.08;
      if (alliance) score += 28 + allianceStrength * 0.28 + n(r.trust)*0.15 + n(r.loyalty)*0.15;
      if (n(r.friendship)>=72 && n(r.trust)>=65) score += 20;
      if (n(r.rivalry,0)>=75) score -= 20;
      // A weak/socially isolated houseguest is a more believable pawn.
      if (Number(hg.ratings?.social || 50) < 45 && bond >= 48) score += 7;
      score += Math.random() * 24 - 12;
      return { hg, score };
    });
    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, count).map(x => x.hg);
  }

  /**
   * Chooses whether a HOH should pursue a backdoor plan. A backdoor is more
   * likely when the target is a strong competitor, outside the HOH's
   * alliance, personally disliked, and unlikely to be selected for POV.
   */
  function planBackdoor(state, hoh, nominees) {
    const nomineeIds = new Set(nominees.map(n => n.id));
    const candidates = livingHouseguests(state).filter(hg => hg.id !== hoh.id && !nomineeIds.has(hg.id) && !hg.safe);
    if (!candidates.length) return { use: false, target: null, reason: "No eligible backdoor target" };

    const ranked = candidates.map(target => {
      const r = rel(state, hoh.id, target.id) || {};
      const bond = bondScore(state, hoh.id, target.id);
      const allianceOpposition = isAllyOf(state, hoh.id, target.id) ? -32 : 16;
      const targetThreat = Number(target.ratings?.strategic || 50) * 0.42 + Number(target.ratings?.physical || 50) * 0.20 + Number(target.ratings?.mental || 50) * 0.14 + Number(target.ratings?.social || 50) * 0.08;
      const rivalry = Number(r.rivalry || 0) * 0.30;
      const isolation = (100 - Number(r.friendship || 50)) * 0.10;
      const score = targetThreat + rivalry + isolation - bond * 0.25 + allianceOpposition + (Math.random() * 10 - 5);
      return { target, score };
    }).sort((a,b)=>b.score-a.score);

    const best = ranked[0];
    const hohStrategic = Number(hoh.ratings?.strategic || 50);
    const targetStrategic = Number(best.target.ratings?.strategic || 50);
    const targetComp = (Number(best.target.ratings?.physical || 50) + Number(best.target.ratings?.mental || 50)) / 2;
    const highThreat = targetStrategic >= 68 || targetComp >= 72;
    const personalReason = Number(rel(state, hoh.id, best.target.id)?.rivalry || 0) >= 72;
    const threshold = highThreat || personalReason
      ? 54 - (hohStrategic - 50) * 0.10
      : 68 - (hohStrategic - 50) * 0.10;
    // A backdoor is a real strategic option, but deliberately not the default.
    // Even a strong HOH only uses it in a minority of eligible situations.
    const baseChance = highThreat ? 0.40 : 0.18;
    const strategyBoost = Math.max(0, hohStrategic - 55) / 180;
    const rivalryBoost = Number(rel(state, hoh.id, best.target.id)?.rivalry || 0) >= 75 ? 0.09 : 0;

    // Keep backdoors strategic rather than universal, but make sure a season
    // cannot accidentally go all the way through without ever using one.
    // Once the first few regular weeks have passed, an eligible high-threat
    // situation becomes the simulator's fallback backdoor opportunity.
    const alreadyPlanned = Number(state.backdoorPlanCount || 0);
    const forceOpportunity = alreadyPlanned === 0 && Number(state.week || 1) >= 3 &&
      (highThreat || personalReason) && best.score >= Math.max(48, threshold - 8);
    const use = best.score >= threshold && (Math.random() < Math.min(0.72, baseChance + strategyBoost + rivalryBoost) || forceOpportunity);
    if (!use) return { use: false, target: null, reason: "HOH chooses not to pursue a backdoor" };

    let reason = "major strategic threat";
    const r = rel(state, hoh.id, best.target.id) || {};
    if (Number(r.rivalry || 0) >= 55) reason = "personal rivalry";
    else if (!isAllyOf(state, hoh.id, best.target.id) && Number(best.target.ratings?.strategic || 50) >= 70) reason = "opposing strategic threat";
    else if (Number(best.target.ratings?.physical || 50) >= 75) reason = "competition threat";
    return { use: true, target: best.target, reason };
  }

  /** HOH breaks an eviction tie based on relationships, alliances and the
   * intended target rather than randomly. */
  function decideTieBreak(state, hoh, nomineeA, nomineeB) {
    const score = nominee => {
      const r = rel(state, hoh.id, nominee.id) || {};
      let v = bondScore(state, hoh.id, nominee.id);
      if (isAllyOf(state, hoh.id, nominee.id)) v += 18 + allianceStrengthBetween(state, hoh.id, nominee.id) * 0.22;
      v += Number(r.friendship || 50) * 0.12 + Number(r.trust || 50) * 0.12 + Number(r.loyalty || 50) * 0.10;
      v -= Number(r.rivalry || 0) * 0.30;
      if (state.intendedTarget === nominee.id || state.intendedTarget === `${nominee.firstName} ${nominee.lastName}`.trim()) v -= 30;
      if (state.backdoorTargetId === nominee.id) v -= 45;
      return v;
    };
    const a=score(nomineeA), b=score(nomineeB);
    if (Math.abs(a-b)<5) return Math.random()<0.5 ? nomineeA.id : nomineeB.id;
    return a < b ? nomineeA.id : nomineeB.id;
  }

  /** Chooses a replacement nominee after a veto save. */
  function pickReplacement(state, hoh, eligible, avoidIds) {
    const pool = eligible.filter(hg => !avoidIds.includes(hg.id));
    if (!pool.length) return null;
    return pickNominees(state, hoh, pool, 1)[0];
  }

  /** Decides whether a veto winner uses the veto, and on whom. */
  function decideVetoUse(state, vetoWinner, hoh, nominees) {
    if (!nominees || !nominees.length) return { use: false };
    if (vetoWinner.id === hoh.id) return { use: false };

    const isNominee = nominees.some(n => n.id === vetoWinner.id);
    if (isNominee) {
      // Nearly always save yourself.
      return Math.random() < 0.92
        ? { use: true, saveId: vetoWinner.id }
        : { use: false };
    }

    // Non-nominee winner: use it if they're close with a nominee.
    const best = nominees
      .map(n => ({ n, score: bondScore(state, vetoWinner.id, n.id) + relationshipBias(state, vetoWinner.id, n.id) }))
      .sort((a, b) => b.score - a.score)[0];

    const allyBoost = isAllyOf(state, vetoWinner.id, best.n.id) ? 18 : 0;
    const willingness = (best.score + allyBoost - 45) / 55; // roughly -0.8..1
    if (Math.random() < clamp(willingness, 0.05, 0.85)) {
      return { use: true, saveId: best.n.id };
    }
    return { use: false };
  }

  /** A single voter's eviction pick between two on the block. */
  function decideVote(state, voter, nomineeA, nomineeB, hoh) {
    let scoreA = bondScore(state, voter.id, nomineeA.id) + relationshipBias(state, voter.id, nomineeA.id);
    let scoreB = bondScore(state, voter.id, nomineeB.id) + relationshipBias(state, voter.id, nomineeB.id);

    // Vote with your alliance's lean if it has one.
    const myAllies = alliesOf(state, voter.id);
    myAllies.forEach(a => {
      a.memberIds.forEach(mid => {
        if (mid === voter.id) return;
        if (isAllyOf(state, mid, nomineeA.id)) scoreA += 6 + allianceStrengthBetween(state, mid, nomineeA.id) * 0.08;
        if (isAllyOf(state, mid, nomineeB.id)) scoreB += 6 + allianceStrengthBetween(state, mid, nomineeB.id) * 0.08;
      });
    });

    scoreA += Math.random() * 14 - 7;
    scoreB += Math.random() * 14 - 7;
    // Lower bond = evict. Return the id voted OUT.
    return scoreA <= scoreB ? nomineeA.id : nomineeB.id;
  }

  /** Final HOH decides who to sit next to in the final 2. */
  function decideFinalTwoPick(state, finalHoh, others) {
    // Take whoever you're most likely to beat: favor a lower jury-perceived
    // respect/strategic threat over pure friendship.
    const scored = others.map(hg => {
      const bond = bondScore(state, finalHoh.id, hg.id) + relationshipBias(state, finalHoh.id, hg.id);
      const threat = hg.ratings.strategic * 0.6 + hg.ratings.social * 0.4;
      return { hg, score: bond * 0.62 - threat * 0.38 + (Math.random() * 10 - 5) };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].hg;
  }

  /** A single juror's vote between the two finalists. */
  function decideJuryVote(state, juror, finalistA, finalistB) {
    const relA=rel(state,juror.id,finalistA.id);
    const relB=rel(state,juror.id,finalistB.id);
    const bondA=bondScore(state,juror.id,finalistA.id)+relationshipBias(state,juror.id,finalistA.id);
    const bondB=bondScore(state,juror.id,finalistB.id)+relationshipBias(state,juror.id,finalistB.id);

    // Jury decisions are personal: a juror weighs their own relationship,
    // respect for the game, social bonds and the finalists' overall games.
    const gameA=(n(finalistA.ratings?.strategic)*0.35)+(n(finalistA.ratings?.social)*0.30)+
      (n(finalistA.ratings?.mental)*0.20)+(n(finalistA.ratings?.physical)*0.15);
    const gameB=(n(finalistB.ratings?.strategic)*0.35)+(n(finalistB.ratings?.social)*0.30)+
      (n(finalistB.ratings?.mental)*0.20)+(n(finalistB.ratings?.physical)*0.15);
    const juryRespectA=n(relA.respect)-n(relA.rivalry,0)*0.35;
    const juryRespectB=n(relB.respect)-n(relB.rivalry,0)*0.35;
    const allianceA=isAllyOf(state,juror.id,finalistA.id)?7:0;
    const allianceB=isAllyOf(state,juror.id,finalistB.id)?7:0;

    const scoreA=bondA*0.48+gameA*0.30+juryRespectA*0.12+allianceA+
      (Math.random()*30-15);
    const scoreB=bondB*0.48+gameB*0.30+juryRespectB*0.12+allianceB+
      (Math.random()*30-15);
    return scoreA>=scoreB?finalistA.id:finalistB.id;
  }

  window.RelEngine = {
    bondScore, relationshipBias, adjustPair, isAllyOf, alliesOf, activeAlliances,
    formAlliances, pruneAlliances, pickNominees, pickReplacement,
    decideVetoUse, decideVote, decideTieBreak, planBackdoor, decideFinalTwoPick, decideJuryVote,
    livingHouseguests
  };
})();
