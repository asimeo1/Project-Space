"use client";

import { useEffect, useState } from "react";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";

export interface ForumAuthUser {
  id: string;
  username: string;
  displayName: string;
  isStaff: boolean;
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
    authApiRequest<AuthSessionResponse>("/session")
      .then((res) => {
        if (res.ok && res.data.authenticated && res.data.account) {
          setUser({
            id: res.data.account.publicAccountId,
            username: res.data.account.username,
            displayName: res.data.account.displayName,
            isStaff: Boolean(res.data.isStaff),
          });
          setCsrfToken(res.data.csrfToken);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return { user, csrfToken, loading };
}
