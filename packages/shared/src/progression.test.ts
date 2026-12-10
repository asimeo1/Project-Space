import { describe, expect, it } from "vitest";
import {
  buildDefaultLevelCurve,
  compareLeaderboardEntries,
  computeLevelFromXp,
  computeObservedCompletionRatePercent,
  cumulativeXpForLevel,
  xpToNextLevel,
} from "./progression.js";

describe("Phase 9 Progression Deterministic Math", () => {
  it("matches exact quadratic cumulative XP checkpoints from Level 1 to Level 50", () => {
    expect(cumulativeXpForLevel(1)).toBe(0);
    expect(xpToNextLevel(1)).toBe(100);
    expect(cumulativeXpForLevel(2)).toBe(100);
    expect(cumulativeXpForLevel(5)).toBe(650);
    expect(cumulativeXpForLevel(10)).toBe(3_000);
    expect(cumulativeXpForLevel(15)).toBe(8_225);
    expect(cumulativeXpForLevel(20)).toBe(17_575);
    expect(cumulativeXpForLevel(25)).toBe(32_300);
    expect(cumulativeXpForLevel(30)).toBe(53_650);
    expect(cumulativeXpForLevel(40)).toBe(121_225);
    expect(cumulativeXpForLevel(45)).toBe(169_950);
    expect(cumulativeXpForLevel(50)).toBe(230_300);

    const curve = buildDefaultLevelCurve(50);
    expect(curve).toHaveLength(50);
    for (let i = 0; i < curve.length - 1; i += 1) {
      expect(curve[i + 1]!.cumulativeXp).toBe(curve[i]!.cumulativeXp + curve[i]!.xpToNext);
    }
  });

  it("supports extensible progression past Level 50 and non-regressive grandfathering", () => {
    const l50 = computeLevelFromXp(230_300);
    expect(l50.level).toBe(50);
    expect(l50.progressPercent).toBe(0);

    const l51 = computeLevelFromXp(230_300 + xpToNextLevel(50));
    expect(l51.level).toBe(51);

    // Steeper future curve never silently reduces a user's grandfathered level
    const steeperCurve = buildDefaultLevelCurve(50).map((r) => ({
      ...r,
      cumulativeXp: r.cumulativeXp * 2,
      xpToNext: r.xpToNext * 2,
    }));
    const grandfathered = computeLevelFromXp(700, steeperCurve, 5);
    expect(grandfathered.level).toBe(5);
    expect(grandfathered.grandfathered).toBe(true);
    expect(grandfathered.remainingXp).toBe(1_900 - 700); // Level 6 on steeper curve is 1,900
  });

  it("never fabricates achievement completion percentages below minimum population threshold", () => {
    expect(computeObservedCompletionRatePercent(10, 50)).toBeNull();
    expect(computeObservedCompletionRatePercent(0, 99)).toBeNull();
    expect(computeObservedCompletionRatePercent(25, 100)).toBe(25);
    expect(computeObservedCompletionRatePercent(33, 1000)).toBe(3.3);
  });

  it("breaks leaderboard ties deterministically by level, totalXp, levelReachedAtMs, then userId", () => {
    const entries = [
      { userId: "u-b", currentLevel: 5, totalXp: 700, levelReachedAtMs: 2000 },
      { userId: "u-a", currentLevel: 5, totalXp: 700, levelReachedAtMs: 1000 },
      { userId: "u-c", currentLevel: 5, totalXp: 700, levelReachedAtMs: 1000 },
      { userId: "u-top", currentLevel: 6, totalXp: 950, levelReachedAtMs: 5000 },
    ];
    entries.sort((a, b) => compareLeaderboardEntries(a, b, false));
    expect(entries.map((e) => e.userId)).toEqual(["u-top", "u-a", "u-c", "u-b"]);
  });
});
