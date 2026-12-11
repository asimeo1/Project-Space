import { FutureFeatureNotice } from "../../../components/FutureFeatureNotice";

export default function SupporterLeaderboardPage() {
  return (
    <FutureFeatureNotice
      activeNav="leaderboards"
      title="Top Pro Supporters Leaderboard"
      plannedPhase="Phase 10"
      icon="crown"
      summary="The Top Pro Supporters showcase and full leaderboard will open once supporter memberships are active. Zero fake supporters are displayed."
      availableNowLinks={[
        { href: "/", label: "Return Home" },
        { href: "/browse", label: "Browse Members" },
        { href: "/about", label: "About & Safety" },
      ]}
    />
  );
}
