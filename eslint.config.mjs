import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Structured logging only: free-text console output is forbidden,
      // except inside the logger helpers (see docs/PLAN.md §4.5).
      "no-console": "error",
    },
  },
  {
    files: ["convex/lib/logger.ts", "lib/logger.ts"],
    rules: { "no-console": "off" },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "convex/_generated/**",
    "coverage/**",
  ]),
]);

export default eslintConfig;
