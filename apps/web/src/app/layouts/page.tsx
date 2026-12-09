import { FutureFeatureNotice } from "../../components/FutureFeatureNotice";

export default function LayoutsPage() {
  return (
    <FutureFeatureNotice
      activeNav="layouts"
      title="Custom Profile Layouts & Themes"
      plannedPhase="Phase 4"
      icon="palette"
      summary="Our isolated HTML/CSS sandbox renderer and shareable community profile layouts launch in Phase 4 while keeping navigation and safety controls protected."
    />
  );
}
