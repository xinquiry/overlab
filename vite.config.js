import { defineConfig } from 'vite-plus';

export default defineConfig(({ mode }) => ({
  staged: {
    "*": "vp check --fix"
  },
  fmt: {},
  lint: {"jsPlugins":[{"name":"vite-plus","specifier":"vite-plus/oxlint-plugin"}],"rules":{"vite-plus/prefer-vite-plus-imports":"error"},"options":{"typeAware":true,"typeCheck":true}},
  // Project pages are served from /<repository>/ on github.io.
  base: mode === 'production' ? './' : '/',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0
  }
}));
