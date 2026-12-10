"use client";

import { useEffect, useState } from "react";
import { authApiRequest } from "@/lib/auth-api";

export interface ForumAuthUser {
  id: string;
  username: string;
  displayName: string;
}

export function useForumAuth(): {
  user: ForumAuthUser | null;
  csrfToken: string | null;
  loading: boolean;
} {
  const [user, setUser] = useState<ForumAuthUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authApiRequest<{
      user: ForumAuthUser;
      session: { csrfToken: string };
    }>("/v1/auth/me")
      .then((res) => {
        if (res.ok) {
          setUser(res.data.user);
          setCsrfToken(res.data.session.csrfToken);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return { user, csrfToken, loading };
}
