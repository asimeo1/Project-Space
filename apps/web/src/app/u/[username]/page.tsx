"use client";

import { useParams } from "next/navigation";
import { PersonalProfileView } from "../../../components/profile-modules/PersonalProfileView";

export default function StandardProfilePage() {
  const params = useParams<{ username: string }>();
  const username = decodeURIComponent(params?.username ?? "");
  return <PersonalProfileView username={username} pageSlug="home" />;
}
