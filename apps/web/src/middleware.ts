import { NextResponse, type NextRequest } from "next/server";

/**
 * Forwards the request pathname to Server Components via `x-ps-pathname` so
 * `RootLayout` can suspend the visitor's global website theme on personal
 * profile routes (`/u/[username]`) during SSR with zero theme flash.
 */
export function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-ps-pathname", request.nextUrl.pathname);
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|theme-assets/|api/).*)"],
};
