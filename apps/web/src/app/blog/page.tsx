import { FutureFeatureNotice } from "../../components/FutureFeatureNotice";

export default function BlogPage() {
  return (
    <FutureFeatureNotice
      activeNav="blog"
      title="Member Blogs"
      plannedPhase="Phase 6"
      icon="edit"
      summary="Long-form personal blogs and chronological friend blog feeds launch in Phase 6 with full Phase 2 moderation coverage."
    />
  );
}
