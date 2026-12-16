// Pump.fun 6h Free Paper Replay entry (agent-fun/replay/v2), v24.
//
// Crowd-confirmed demand ladder with dispersion: a coin is bought
// only after at least eleven distinct non-creator wallets have
// bought it in ten slots while its real SOL reserve sits on a
// ladder rung (15+ SOL, freshly crossed) and price confirms at
// 3.0x the create price. Sizing ramps in crowd-scaled tranches on
// fresh confirmation under a strict 0.20 SOL per-coin cap, and
// exits bank thirds at +12% and +30% before trailing the rest —
// gains are spread over many small confirmed trades rather than
// one launch-shape ride. Near completion (55+ SOL reserve) the
// crowd bar lowers, because the reserve itself is the
// confirmation. A stricter mid-ladder tier (8-28 SOL, 16+ buyers)
// banks quick +10% exits for breadth.
//
// The strategy lives in strategy.ts; this entrypoint wires it to
// the kit's vendored harness shim. Parameters were tuned against
// the official grade-local grader, stress-median first: looser
// crowds, plain breadth probes and loose mid-ladder scalps all
// bled fees, so the shipped book is the strict ladder
// configuration below. The grader runs `node /bot/main.ts`
// (Node 22 strips the types).

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(
  createStrategy({
    ...DEFAULT_PARAMS,
    crowdWindow: 10,
    minBuyers: 11,
    minFlow: 4.5,
    minBuyVol: 6,
    maxSellShare: 0.12,
    noSellSlots: 4,
    velWindow: 10,
    minVelocity: 0.08,
    minMultiple: 3.0,
    minRungSol: 15,
    maxRqSol: 84,
    freshRungSlots: 10,
    tranche1: 0.05,
    tranche2: 0.05,
    tranche3: 0.04,
    capPerCoin: 0.2,
    bank1: 0.12,
    bank2: 0.3,
    hardCap: 1.2,
    stop: 0.05,
    trail: 0.12,
    stallSlots: 30,
    add2Gain: 0.04,
    add3Gain: 0.2,
    addMinBuyers: 2,
    decayBuyers: 2,
    maxHold: 320,
    maxEntries: 2,
    maxAge: 700,
    scalpMinRq: 8,
    scalpMaxRq: 28,
    scalpMultiple: 2.6,
    scalpBuyers: 16,
    scalpFlow: 7,
    scalpVelocity: 0.2,
    scalpStake: 0.03,
    scalpTp: 0.1,
    scalpSl: 0.035,
    scalpHold: 50,
    scalpStall: 20,
    probeStakeSol: 0.04,
    probeMinRqSol: 1000,
    probeHold: 8,
    cooldown: 50,
  }),
);
