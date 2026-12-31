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
pnpm package          # practice installer (sample data, shares nothing) into release/practice/
pnpm package:release  # real installer for staff into release/release/; needs .env
```

The real installer refuses to build until `.env` has `YOGYATHA_GOOGLE_CLIENT_ID`,
`YOGYATHA_GOOGLE_CLIENT_SECRET` and `YOGYATHA_MICROSOFT_CLIENT_ID` (see `.env.example`).
Admins can choose Google Sheets, Google Drive or OneDrive under Files and sync. Provider connections are independent;
switching providers does not migrate or copy records. The practice app has its own name, so its records never mix with the real ones.
After `pnpm package`, `node scripts/smoke-packaged.mjs` starts the packaged app and checks it.
Staff guide: `docs/user-guide.md`.

The installer is not code-signed yet, so Windows SmartScreen shows a warning on first run.

## Folders

`src/main` trusted Electron code, `src/preload` the typed bridge, `src/renderer` the React UI,
`src/shared` types and schemas used by both sides, `tests/unit` and `tests/e2e`.
Details: `docs/04-architecture.md`.
