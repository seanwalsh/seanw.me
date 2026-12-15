import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";
import boundaries from "eslint-plugin-boundaries";

const __dirname = dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: __dirname });

/**
 * Layers, outermost first. An element may only import from the layers its policy lists.
 *
 *   app      Next routes under src/app: compose features
 *   shell    src/components/templates: layout shells, also compose features
 *   feature  src/features/<name>: a self-contained vertical slice
 *   shared   src/lib, src/components/{primitives,composites}
 *
 * The rule with teeth: a feature is reachable from outside ONLY through its barrel
 * (`@/features/<name>`), never by a path into its internals.
 */
const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { ignores: [".next/**", "out/**", "build/**", "next-env.d.ts", "extension/**"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "boundaries/include": ["src/**/*"],
      // Order matters: src/components/templates sits inside src/components.
      "boundaries/elements": [
        { type: "feature", pattern: "src/features/*", partialMatch: false, capture: ["feature"] },
        { type: "shell", pattern: "src/components/templates", partialMatch: false },
        { type: "shared", pattern: "src/{components,lib}", partialMatch: false },
        { type: "app", pattern: "src/app", partialMatch: false },
      ],
      // A feature's barrel is a file of the feature element, not an element of its own.
      "boundaries/files": [{ category: "barrel", pattern: "src/features/*/index.ts" }],
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            {
              from: { element: { type: "app" } },
              allow: { to: { element: { types: { anyOf: ["shared", "shell", "app"] } } } },
            },
            {
              from: { element: { type: "app" } },
              allow: { to: { element: { type: "feature" }, file: { categories: "barrel" } } },
            },
            {
              from: { element: { type: "shell" } },
              allow: { to: { element: { types: { anyOf: ["shared", "shell"] } } } },
            },
            {
              from: { element: { type: "shell" } },
              allow: { to: { element: { type: "feature" }, file: { categories: "barrel" } } },
            },
            // Inside a feature: its own internals by full path (the barrel is one of them).
            {
              from: { element: { type: "feature" } },
              allow: { to: { element: { type: "feature", captured: { feature: "{{from.captured.feature}}" } } } },
            },
            {
              from: { element: { type: "feature" } },
              allow: { to: { element: { type: "shared" } } },
            },
            // Other features only through their barrel.
            {
              from: { element: { type: "feature" } },
              allow: { to: { element: { type: "feature" }, file: { categories: "barrel" } } },
            },
            // Shared is the base layer: it never reaches up.
            {
              from: { element: { type: "shared" } },
              allow: { to: { element: { type: "shared" } } },
            },
          ],
        },
      ],
    },
  },
];

export default eslintConfig;
