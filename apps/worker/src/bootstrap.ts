import { loadServerConfig } from "@retro-social/config";

export async function checkWorkerBootstrap(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: true }> {
  const config = loadServerConfig(env);
  if (!config.redisUrl) throw new Error("missing_redis");
  return { ok: true };
}
