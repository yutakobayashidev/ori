import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { configDefaults, defineConfig } from "vite-plus";
import { mcpApp } from "./scripts/mcp-app-plugin";

// Unit tests run without the app plugins and load the MCP App from a fixture.
const isTest = process.env.VITEST === "true";

export default defineConfig({
  plugins: isTest
    ? []
    : [
        mcpApp(),
        tailwindcss(),
        nitro({
          plugins: [
            "./src/features/observability/nitro-plugin.ts",
            "./src/features/mcp-events/nitro-plugin.ts",
          ],
        }),
        tanstackStart(),
        viteReact(),
      ],
  resolve: isTest
    ? {
        alias: {
          "#": path.resolve(import.meta.dirname, "src"),
          "virtual:workspace-mcp-app": path.resolve(
            import.meta.dirname,
            "tests/fixtures/mcp-app.ts",
          ),
        },
      }
    : undefined,
  staged: {
    "*": "vp check --fix",
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    exclude: [...configDefaults.exclude, ".direnv/**", "e2e/**"],
  },
  fmt: {
    ignorePatterns: [
      ".output/**",
      ".tanstack/**",
      ".direnv/**",
      "drizzle/meta/**",
      "src/routeTree.gen.ts",
    ],
  },
  lint: {
    categories: {
      correctness: "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    plugins: [
      "eslint",
      "typescript",
      "unicorn",
      "oxc",
      "import",
      "node",
      "promise",
      "react",
      "react-perf",
      "jsx-a11y",
    ],
    jsPlugins: [
      "@shadcn/lint",
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
    rules: {
      "no-console": "error",
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
        },
      ],
      "typescript/consistent-type-exports": "error",
      "typescript/consistent-type-imports": [
        "error",
        {
          disallowTypeAnnotations: false,
        },
      ],
      "typescript/no-non-null-assertion": "error",
      "typescript/no-explicit-any": "error",
      "unicorn/no-useless-spread": "error",
      "jsx-a11y/no-autofocus": "error",
      "jsx-a11y/no-static-element-interactions": "error",
      "jsx-a11y/prefer-tag-over-role": "off",
      "react/exhaustive-deps": "error",
      "react/purity": "error",
      "react/rules-of-hooks": "error",
      "react/set-state-in-effect": "error",
      "shadcn/no-arbitrary-values": [
        "error",
        {
          allow: ["layout"],
        },
      ],
      "shadcn/no-inline-styles": "error",
      "shadcn/no-raw-colors": "error",
      "shadcn/no-restyle": [
        "error",
        {
          allow: ["layout"],
          contracts: [
            {
              pattern: "^Sidebar$",
              allow: ["layout", "border-r", "border-r-0", "border-border", "transition-none"],
            },
            {
              pattern: "^SidebarHeader$",
              allow: ["layout", "py-4", "gap-4", "border-b", "p-5"],
            },
            {
              pattern: "^SidebarGroup$",
              allow: ["layout", "px-3"],
            },
            {
              pattern: "^SidebarFooter$",
              allow: ["layout", "px-3", "pb-4"],
            },
            {
              pattern: "^SidebarMenuButton$",
              allow: ["layout", "p-0"],
            },
            {
              pattern: "^Label$",
              allow: ["layout", "gap-2", "text-sm", "text-xs", "text-muted-foreground"],
            },
            {
              pattern: "^MessageScrollerContent$",
              allow: ["layout", "gap-5", "p-4"],
            },
            {
              pattern: "^(Marker|Collapsible)$",
              allow: ["layout", "text-research-label", "text-muted-foreground"],
            },
            {
              pattern: "^SidebarProvider$",
              allow: ["layout", "bg-vital-bg", "text-vital-text", "font-arial"],
            },
            {
              pattern: "^Button$",
              allow: ["layout", "px-2"],
            },
            {
              pattern: "^Input$",
              allow: ["layout", "pl-9"],
            },
            {
              pattern: "^SidebarContent$",
              allow: ["layout", "gap-0"],
            },
            {
              pattern: "^Badge$",
              allow: ["layout", "gap-1"],
            },
          ],
        },
      ],
      "shadcn/no-unknown-classes": "error",
      "shadcn/require-static-classes": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    overrides: [
      {
        files: ["scripts/**"],
        rules: {
          "no-console": "off",
        },
      },
      {
        files: ["src/components/ui/**"],
        rules: {
          "shadcn/no-arbitrary-values": "off",
          "shadcn/no-restyle": "off",
          "shadcn/require-static-classes": "off",
        },
      },
      {
        files: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{ts,tsx}"],
        plugins: ["vitest"],
        rules: {
          "typescript/unbound-method": "error",
          "vitest/expect-expect": "error",
          "vitest/no-conditional-expect": "error",
          "vitest/no-standalone-expect": "error",
          "vitest/require-mock-type-parameters": "error",
        },
      },
      {
        files: ["e2e/**/*.{ts,tsx}"],
        rules: {
          "react/rules-of-hooks": "off",
        },
      },
    ],
    ignorePatterns: [
      "**/.pnpm-store/**",
      "**/.direnv/**",
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/.vercel/**",
      "**/drizzle/**",
      "**/*.tsbuildinfo",
      ".output/**",
      ".tanstack/**",
      "src/routeTree.gen.ts",
      "e2e/generated/**",
      "src/features/storage/migrations.generated.ts",
    ],
  },
});
