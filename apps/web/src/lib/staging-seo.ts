export const STAGING_ROBOTS_HEADER = "noindex, nofollow, noarchive";
export const STAGING_ROBOTS_TXT = "User-agent: *\nDisallow: /\n";

export function isStagingSeoOverride(appEnv = process.env.APP_ENV ?? "local"): boolean {
  return appEnv === "staging";
}
