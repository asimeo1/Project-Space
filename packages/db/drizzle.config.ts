import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev",
  },
  strict: true,
  verbose: true,
});
