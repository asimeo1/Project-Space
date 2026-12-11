import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

const DB_FORBIDDEN_PATTERNS = [
  {
    group: ["@retro-social/db", "@retro-social/db/*"],
    message:
      "Browser, sandbox, and browser-shared packages must NOT import @retro-social/db. Access data only via apps/api.",
  },
  {
    group: ["pg", "pg/*", "drizzle-orm", "drizzle-orm/*"],
    message: "Direct PostgreSQL / Drizzle database imports are restricted to server-only packages.",
  },
  {
    group: ["**/packages/db/**", "../**/db/**"],
    message: "Relative-path bypass imports into packages/db are strictly prohibited.",
  },
];

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "**/node_modules/**",
      "project-space-*.zip",
      "pnpm-lock.yaml",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "no-console": "off",
    },
  },
  // P1B-08: Enforceable boundary — apps/web must never import DB packages or server-only config.
  {
    files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@retro-social/config",
              message:
                "apps/web must import only @retro-social/config/public (never server config).",
            },
          ],
          patterns: DB_FORBIDDEN_PATTERNS,
        },
      ],
    },
  },
  // P1B-08: Enforceable boundary — apps/sandbox-renderer must have zero DB or privileged config access.
  {
    files: ["apps/sandbox-renderer/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...DB_FORBIDDEN_PATTERNS,
            {
              group: ["@retro-social/config", "@retro-social/config/*"],
              message:
                "Sandbox renderer must remain isolated from application configuration and credentials.",
            },
          ],
        },
      ],
    },
  },
  // P1B-08: Shared browser-eligible packages must never re-export or transitively pull in DB packages.
  {
    files: [
      "packages/shared/**/*.{ts,tsx,js,jsx,mjs,cjs}",
      "packages/branding/**/*.{ts,tsx,js,jsx,mjs,cjs}",
      "packages/design-tokens/**/*.{ts,tsx,js,jsx,mjs,cjs}",
      "packages/themes/**/*.{ts,tsx,js,jsx,mjs,cjs}",
      "packages/logger/**/*.{ts,tsx,js,jsx,mjs,cjs}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: DB_FORBIDDEN_PATTERNS,
        },
      ],
    },
  },
  // P1B-08: Production server code must never import destructive test helpers or dev seed tooling.
  {
    files: [
      "apps/api/src/**/*.{ts,tsx,js,jsx,mjs,cjs}",
      "apps/worker/src/**/*.{ts,tsx,js,jsx,mjs,cjs}",
    ],
    ignores: ["**/*.test.*", "**/*.spec.*"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@retro-social/db/test-utils",
                "@retro-social/db/seed",
                "@retro-social/db/roles",
                "**/reset-test-db*",
                "**/test-utils*",
                "**/seed/dev*",
                "**/packages/db/src/seed/**",
                "**/packages/db/src/reset-test-db*",
                "**/packages/db/src/test-utils*",
              ],
              message:
                "Production runtime code must never import destructive test helpers or development seed tooling.",
            },
          ],
        },
      ],
    },
  },
);
