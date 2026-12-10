"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useForumAuth as useAuth } from "@/components/forums/useForumAuth";
import { ForumComposer } from "@/components/forums/ForumComposer";
import { forumsApi } from "@/lib/forums-api";

export default function NewForumTopicPage() {
  const params = useParams<{ forumSlug: string }>();
  const router = useRouter();
  const { user, csrfToken } = useAuth();

  if (!user || !csrfToken) {
    return (
      <main className="mx-auto max-w-4xl px-3 py-6 font-mono text-xs">
        <div className="border-2 border-[#7f9db9] bg-white p-4">
          <p className="mb-2 font-bold">Please sign in to start a new forum topic.</p>
          <Link href="/login" className="underline text-[#1d3a6d]">
            Go to Sign In
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-3 py-4 font-mono text-xs text-[#111]">
      <div className="mb-3 text-[11px] text-[#3b557a]">
        <Link href="/forum" className="underline">
          Forums
        </Link>{" "}
        &raquo;{" "}
        <Link href={`/forum/${params.forumSlug}`} className="underline">
          {params.forumSlug}
        </Link>{" "}
        &raquo; <strong>New Topic</strong>
      </div>

      <h1 className="mb-3 border-b-2 border-[#1d3a6d] pb-1 text-base font-bold text-[#1d3a6d]">
        START A NEW TOPIC
      </h1>

      <ForumComposer
        mode="topic"
        csrfToken={csrfToken}
        submitLabel="Publish Topic"
        onSubmit={async ({ title, contentFormat, rawSource, poll }) => {
          const res = await forumsApi.createTopic(csrfToken, params.forumSlug, {
            title: title ?? "",
            contentFormat,
            rawSource,
            poll,
          });
          router.push(`/forum/topics/${res.topicId}`);
        }}
      />
    </main>
  );
}
