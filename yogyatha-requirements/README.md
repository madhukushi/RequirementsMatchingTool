# Yogyatha Requirements Tracker

Windows desktop app (Electron, React 18, TypeScript) for tracking buyer, seller and builder requirements.
Specs are in [docs/](docs/). Start with `docs/07-decisions.md`, which overrides the other files.

## Requirements

- Windows 10 or 11
- Node.js 22 or newer
- pnpm 12 (`npm i -g pnpm`)

No C++ build tools are needed: `better-sqlite3` ships prebuilt Windows binaries.

## Install

```
pnpm install
```

## Run

```
pnpm dev        # starts Vite and opens the Electron window
```

## Check

```
pnpm lint       # ESLint
pnpm typecheck  # TypeScript strict
pnpm test       # Vitest unit tests
pnpm e2e        # builds, then runs Playwright against the real Electron app
```

## Build

```
pnpm build      # compiles main, preload and renderer into dist/
pnpm package    # builds the Windows installer into release/
```

The installer is not code-signed yet, so Windows SmartScreen shows a warning on first run.

## Folders

`src/main` trusted Electron code, `src/preload` the typed bridge, `src/renderer` the React UI,
`src/shared` types and schemas used by both sides, `tests/unit` and `tests/e2e`.
Details: `docs/04-architecture.md`.
