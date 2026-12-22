# Copilot instructions: Yogyatha Requirements Tracker

You are building a Windows desktop app for Yogyatha, a Chennai real estate business. Staff use it to track requirements from buyers, sellers and builders. Read these files before you write code:

0. `docs/07-decisions.md` (the owner's answers; it overrides every other file where they disagree)
1. `docs/01-product-requirements.md` (what to build and why)
2. `docs/02-screens-and-design.md` (the Figma design, screen by screen)
3. `docs/03-data-model.md` (records, sheets, form configuration)
4. `docs/04-architecture.md` (stack, folders, storage, sync)
5. `docs/05-ai-and-file-search.md` (Ask AI and file indexing)
6. `docs/06-build-plan.md` (phases and acceptance checks)

## The design is the source of truth

- The Figma design decides layout, spacing, colour, copy and behaviour. Use the Figma MCP tools (`get_design_context`, `get_screenshot`) on the node linked in `docs/02-screens-and-design.md` before you build any screen.
- Do not invent screens, fields, colours or wording. If the design and the docs disagree, follow the design and tell me about the difference.
- Reuse the design's components: Button (Primary, Secondary, Quiet, Danger), Field (Default, Focus, Error), Toggle, Party tag, File tag, Nav item, Title bar. Build each once as a React component and reuse it.
- Take every colour, font size and spacing value from the design tokens in `docs/02-screens-and-design.md`. Put them in one `tokens.ts` file and one CSS variables file. Never write a raw hex value inside a component.

## Stack (do not change without asking)

- Electron, React 18, TypeScript (strict mode), Vite, Zustand for state, React Hook Form with Zod for forms.
- SQLite through `better-sqlite3` for the local cache and the file index.
- Vitest for unit tests, Playwright for end-to-end tests.
- Also approved (see `docs/07-decisions.md`): TanStack Query, TanStack Table, `chokidar`, `lucide-react`, `ulid`, `@dnd-kit/core`, `googleapis` (or `google-auth-library` with plain fetch). Add nothing else without asking.
- Package manager: pnpm.

## Rules that must always hold

1. **The form screens are generated from configuration.** Buyer, Seller and Builder forms, their fields, input types and dropdown lists come from `FormConfig` data (see `docs/03-data-model.md`). Never hard-code a field into a screen. The admin screens edit this configuration.
2. **Storage goes through one interface.** Screens never call Google, OneDrive or the file system directly. They use `StorageAdapter` in `src/main/storage/`. Google Sheets is the first adapter.
3. **Two save actions with different meaning.** `Save` keeps the draft on this computer. `Save changes` writes to the shared database. Never mix them up.
4. **Nothing is lost.** If the shared database is unreachable, keep the edit in the local queue and retry. Show the sync state in the title bar. Never discard a draft.
5. **No silent overwrites.** Every record has a `version`. If the stored version changed since the user opened it, show the conflict dialog and let the user choose.
6. **Deleting is soft.** A deleted record is hidden and can be restored by the admin for 30 days.
7. **AI is read-only.** The AI and the file indexer never change, move or delete the user's files. They only read the folders chosen on the Files and sync screen.
8. **Secrets stay out of the code.** API keys and tokens go in the operating system's secure store (Electron `safeStorage`). Never commit them. Never log them. Never put them in the renderer process.
9. **Security of the Electron app.** `contextIsolation: true`, `nodeIntegration: false`, a typed `preload` bridge, and a strict Content Security Policy. The renderer never gets raw Node access.
10. **Roles.** Two roles: `staff` and `admin`. Only `admin` sees the Form settings screens and can restore deleted records.

## Coding standards

- TypeScript strict, no `any`. Validate every value that crosses the main/renderer boundary or comes from the shared database with Zod.
- Small files, one component per file, named exports. Components in `src/renderer/components`, screens in `src/renderer/screens`.
- Keep all user-facing text in `src/renderer/strings.ts` so it can be translated later.
- Write plain, short UI text. Use the exact wording from the design.
- Every list, form and dialog has loading, empty, error and offline states.
- Keyboard support everywhere: Tab order follows the visual order, Enter submits, Esc closes dialogs, `Ctrl+K` focuses the AI search bar, `Ctrl+S` runs Save.
- Text must meet WCAG AA contrast. Every icon-only button has an accessible name.
- Add tests with each feature. A task is not done until its acceptance checks in `docs/06-build-plan.md` pass.

## How to work

- Work one phase at a time from `docs/06-build-plan.md`. Do not start the next phase until I say so.
- At the start of each task, state your plan in a short list and list the files you will create or change.
- After each task, run `pnpm lint`, `pnpm typecheck` and `pnpm test`, then tell me the results.
- If a requirement is unclear, ask me one short question before you guess.
- Use sample data from `src/shared/sampleData.ts` (names, areas and builders from the design) in tests and in demo mode.
