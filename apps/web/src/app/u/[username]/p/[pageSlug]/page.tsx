"use client";

import { useParams } from "next/navigation";
import { PersonalProfileView } from "../../../../../components/profile-modules/PersonalProfileView";

export default function PersonalProfileSubpage() {
  const params = useParams<{ username: string; pageSlug: string }>();
  const username = decodeURIComponent(params?.username ?? "");
  const pageSlug = decodeURIComponent(params?.pageSlug ?? "home");
  return <PersonalProfileView username={username} pageSlug={pageSlug} />;
}
