import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  outDir: "dist",
  sourcemap: true,
  clean: true,
  target: "node22",
  noExternal: [/@retro-social\//],
  external: ["pg-native", "sharp", "css-tree", "parse5"],
  banner: {
    js: 'import { createRequire as __tsupCreateRequire } from "node:module"; const require = __tsupCreateRequire(import.meta.url);',
  },
});
