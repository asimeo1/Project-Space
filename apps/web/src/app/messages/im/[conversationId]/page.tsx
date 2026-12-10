"use client";

import { useParams } from "next/navigation";
import { InstantMessengerClient } from "@/components/messaging/InstantMessengerClient";

export default function InstantMessengerConversationPage() {
  const params = useParams<{ conversationId: string }>();
  return <InstantMessengerClient initialConversationId={params.conversationId} />;
}
