# Yogyatha Requirements Tracker: Copilot kit

This kit tells GitHub Copilot's agent what to build: a Windows desktop app that tracks buyer, seller and builder requirements for Yogyatha, with a shared database, admin-editable forms, file matching and an AI helper.

Design: https://www.figma.com/design/AqjrUkzNgfe9MYC0H0TFrp

## What is in the kit

| File | Purpose |
|---|---|
| `.github/copilot-instructions.md` | Rules Copilot follows on every task. Copilot loads it automatically. |
| `docs/01-product-requirements.md` | What the app does, for whom, and what it does not do. |
| `docs/02-screens-and-design.md` | Screen list with Figma node ids, colours, fonts and components. |
| `docs/03-data-model.md` | Tables, types and the form configuration format. |
| `docs/04-architecture.md` | Stack, folders, storage, sync, security. |
| `docs/05-ai-and-file-search.md` | File indexing, Ask AI and requirement matching. |
| `docs/06-build-plan.md` | 12 phases with checks that say when each is done. |
| `PROMPTS.md` | The prompts to paste into Copilot, in order. |

## How to start

1. Create a GitHub repository and open it in VS Code with GitHub Copilot enabled.
2. Copy `.github/`, `docs/`, `PROMPTS.md` and this `README.md` into the repository root and commit.
3. Add the Figma MCP server (`.vscode/mcp.json`):
   ```json
   { "servers": { "figma": { "type": "http", "url": "https://mcp.figma.com/mcp" } } }
   ```
   Sign in with the Figma account that owns the design file.
4. Open Copilot Chat, switch to Agent mode, and check the Figma tools with `#get_design_context`.
5. Paste Prompt 1 from `PROMPTS.md`. Answer Copilot's questions. Then run the phases in order.

## Decisions to make with the owner

These are listed in `docs/01-product-requirements.md` section 7:

1. Which AI provider and model, and who pays for it.
2. Whether the file index is shared across computers.
3. Whether the Google Sheet is the long-term database.
4. How staff sign in.

## Keep the kit current

If the Figma design changes, update `docs/02-screens-and-design.md` (node ids, tokens). If behaviour changes, update the matching file in `docs/` in the same commit, so Copilot always reads the truth.
