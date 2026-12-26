<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

## Project Architecture

Overlab (胡闹实验室) is a TypeScript + Three.js static 3D web game built with Vite+ and deployed to GitHub Pages (`dist/`).

- `src/engine/`: Pure game simulation (navigation, recipes, hazards, state updates, level validator). Keep it DOM-free so tests can run headless simulations.
- `src/content/`: Declarative game data (`disciplines/`, `levels/`, `characters/`, `assets.ts`). One file per level/discipline to keep parallel edits conflict-free. Store icons as real files in `src/assets/` and 3D assets as GLBs in `public/models/` rather than Base64 strings.
- `src/render/`, `src/scenes/`, `src/input/`, `src/audio/`, `src/ui/`, `src/storage/`: Native-resolution 3D laboratory rendering (LabReplica GLBs, cleanroom specialist rigs, pooled VFX), interactive third-person & free-orbit cameras, solo / solo-dual / local 2P co-op & gamepad input, WebAudio, and versioned `localStorage` persistence.
- `docs/gameplay-design.md`: Living gameplay, discipline, level, hazard, and character design doc.
- `prototype/legacy.html`: Preserved original single-file prototype for regression reference (ignored by lint/format).

Before finishing changes, verify with `vp check`, `vp test`, and `vp build`. Every registered level in `src/content/levels/` is automatically validated for crafting solvability, spawn/dock reachability, and headless bot completion by `tests/levels/validate-levels.test.ts`.
