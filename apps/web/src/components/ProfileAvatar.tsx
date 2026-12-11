"use client";

import { useEffect, useState } from "react";
import { publicApiRequest, type MediaAccessResponse } from "../lib/public-api";

interface ProfileAvatarProps {
  mediaId: string | null | undefined;
  displayName: string;
  size?: number;
  variant?: "thumbnail" | "display";
}

/**
 * Renders an approved profile avatar by fetching a short-lived signed URL from
 * `/api/media/:mediaId/access`, falling back cleanly to a classic monogram tile.
 * Unapproved or quarantined media never returns a URL.
 */
export function ProfileAvatar({
  mediaId,
  displayName,
  size = 84,
  variant = "thumbnail",
}: ProfileAvatarProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!mediaId) {
      setSignedUrl(null);
      return;
    }
    let active = true;
    void publicApiRequest<MediaAccessResponse>(
      `/media/${encodeURIComponent(mediaId)}/access?variant=${variant}`,
    ).then((res) => {
      if (!active) return;
      if (res.ok && res.data.url) {
        setSignedUrl(res.data.url);
      } else {
        setSignedUrl(null);
      }
    });
    return () => {
      active = false;
    };
  }, [mediaId, variant]);

  const initials = (displayName || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className="retro-avatar-frame"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(14, Math.floor(size / 3)),
        background: "#edf2f8",
        color: "#184682",
      }}
      aria-label={`${displayName} avatar`}
    >
      {signedUrl ? (
        <img src={signedUrl} alt={`${displayName}'s profile avatar`} />
      ) : (
        <span aria-hidden="true">{initials || "?"}</span>
      )}
    </div>
  );
}
