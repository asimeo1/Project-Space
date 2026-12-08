"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="shell-main">
      <h1>Something went wrong</h1>
      <p>The application shell encountered an error.</p>
      <p style={{ fontSize: "0.85rem", color: "#555" }}>Reference: {error.digest ?? "n/a"}</p>
      <button type="button" className="shell-btn" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
