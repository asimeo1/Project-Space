/**
 * Browser-facing media URLs must stay same-origin so Access cookies and the
 * Vercel `/api` proxy apply. API/sanitizer payloads keep canonical `/v1/media`.
 */
export function toBrowserApiUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("/v1/")) return `/api/${url.slice(4)}`;
  return url;
}

export function rewriteBrowserMediaHtml(html: string): string {
  return html.replaceAll("/v1/media/", "/api/media/");
}
