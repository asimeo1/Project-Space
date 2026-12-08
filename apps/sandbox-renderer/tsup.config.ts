import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  outDir: "dist",
  sourcemap: true,
  clean: true,
  target: "node22",
  noExternal: [/@retro-social\//],
});
