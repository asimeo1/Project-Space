import { FutureFeatureNotice } from "../../../components/FutureFeatureNotice";

export default function SupporterLeaderboardPage() {
  return (
    <FutureFeatureNotice
      activeNav="leaderboards"
      title="Top Pro Supporters Leaderboard"
      plannedPhase="Phase 10"
      icon="crown"
      summary="The Top Pro Supporters showcase and full leaderboard will activate in Phase 10 once verified billing, supporter opt-in, and anti-abuse controls are deployed. Zero fake supporters are displayed."
      availableNowLinks={[
        { href: "/", label: "Return Home" },
        { href: "/browse", label: "Browse Members" },
        { href: "/about", label: "About & Safety" },
      ]}
    />
  );
}
