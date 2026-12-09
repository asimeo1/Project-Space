import { FutureFeatureNotice } from "../../components/FutureFeatureNotice";

export default function LeaderboardsPage() {
  return (
    <FutureFeatureNotice
      activeNav="leaderboards"
      title="Community Leaderboards"
      plannedPhase="Phase 10"
      icon="crown"
      summary="Verified Pro Supporter rankings and opt-in community leaderboards launch in Phase 10. No fabricated ranks or placeholder metrics are shown."
      availableNowLinks={[
        { href: "/leaderboards/supporters", label: "Pro Supporters Status" },
        { href: "/browse", label: "Browse Members" },
        { href: "/", label: "Return Home" },
      ]}
    />
  );
}
