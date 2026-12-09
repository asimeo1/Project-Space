import { FutureFeatureNotice } from "../../components/FutureFeatureNotice";

export default function MessagesPage() {
  return (
    <FutureFeatureNotice
      activeNav="messages"
      title="Private Messages & Instant Messenger"
      plannedPhase="Phase 8"
      icon="mail"
      summary="Moderated private messages and classic Instant Messenger conversations launch in Phase 8 once messaging safety and minor-contact rules are finalized."
    />
  );
}
