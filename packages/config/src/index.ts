/** Runtime config helpers. Secrets must come from env — never frontend bundles. */

export type AppEnv = "local" | "staging" | "production";

export function getAppEnv(): AppEnv {
  const value = process.env.APP_ENV ?? "local";
  if (value === "local" || value === "staging" || value === "production") {
    return value;
  }
  throw new Error(`Invalid APP_ENV: ${value}`);
}

export function isProduction(): boolean {
  return getAppEnv() === "production";
}
