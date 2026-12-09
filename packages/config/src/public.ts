import { z } from "zod";

/** Browser-safe public configuration — no secrets. */
export const publicConfigSchema = z.object({
  appEnv: z.enum(["local", "staging", "production"]),
  brandDisplayName: z.string(),
  brandSlogan: z.string(),
  publicOrigin: z.url().or(z.literal("")),
  apiPublicPath: z.string().default("/api"),
  sandboxOrigin: z.url().or(z.literal("")),
});

export type PublicConfig = z.infer<typeof publicConfigSchema>;

export function loadPublicConfig(env: NodeJS.ProcessEnv = process.env): PublicConfig {
  return publicConfigSchema.parse({
    appEnv: env.APP_ENV ?? "local",
    brandDisplayName: env.BRAND_DISPLAY_NAME ?? "",
    brandSlogan: env.BRAND_SLOGAN ?? "",
    publicOrigin: env.PUBLIC_ORIGIN ?? "",
    apiPublicPath: env.API_PUBLIC_PATH ?? "/api",
    sandboxOrigin: env.SANDBOX_ORIGIN ?? env.NEXT_PUBLIC_SANDBOX_ORIGIN ?? "",
  });
}
