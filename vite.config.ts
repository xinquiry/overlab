import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => ({
  server: { host: "0.0.0.0" },
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: ["prototype/**", "dist/**"],
  },
  lint: {
    ignorePatterns: ["prototype/**", "dist/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
  // Project pages are served from /<repository>/ on github.io.
  base: mode === "production" ? "./" : "/",
  build: {
    target: "es2020",
    assetsInlineLimit: 4096,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "three-core", test: /three\/build\/three\.core\.js/ },
            { name: "three-webgl", test: /three\/build\/three\.module\.js/ },
            { name: "physics", test: /cannon-es/ },
            { name: "postfx", test: /postprocessing|n8ao/ },
          ],
        },
      },
    },
  },
}));
