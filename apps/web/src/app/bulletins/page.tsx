import { FutureFeatureNotice } from "../../components/FutureFeatureNotice";

export default function BulletinsPage() {
  return (
    <FutureFeatureNotice
      activeNav="bulletins"
      title="Friend Bulletins"
      plannedPhase="Phase 6"
      icon="sparkle"
      summary="Classic short-lived friend bulletins and status announcements launch in Phase 6."
    />
  );
}
