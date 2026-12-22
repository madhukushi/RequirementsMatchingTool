# Prompts for GitHub Copilot

Use these in **VS Code, Copilot Chat, Agent mode**, with the Figma MCP server connected.

Before the first prompt:

1. Create a new GitHub repository (for example `yogyatha-requirements`) and open it in VS Code.
2. Copy this kit into it: `.github/copilot-instructions.md`, the `docs/` folder and `README.md`.
3. Commit them. Copilot reads `.github/copilot-instructions.md` automatically.
4. Check the Figma tools: in the chat, type `#get_design_context`.

---

## Prompt 1: the master prompt (paste this first)

```
You are the lead engineer building the Yogyatha Requirements Tracker, a Windows desktop app for a Chennai real estate business.

Read these files completely before doing anything else:
- .github/copilot-instructions.md
- docs/01-product-requirements.md
- docs/02-screens-and-design.md
- docs/03-data-model.md
- docs/04-architecture.md
- docs/05-ai-and-file-search.md
- docs/06-build-plan.md

The visual design is in Figma: https://www.figma.com/design/AqjrUkzNgfe9MYC0H0TFrp
The design is the source of truth for layout, colour, spacing, wording and behaviour. Use the Figma tools to read each screen before you build it.

Do this now, and only this:
1. Summarise the product in 8 lines or fewer, in your own words.
2. List anything in the docs that is unclear, contradictory or missing. Ask me no more than 5 questions, most important first.
3. List the risks you see (technical or product), with a one-line fix for each.
4. Confirm the tech stack and folder structure you will use.
5. Then stop and wait for my answers. Do not write code yet.
```

---

## Prompt 2: Phase 0 (project setup)

```
Start Phase 0 from docs/06-build-plan.md: project setup.

Before coding, show me your plan as a short list with the files you will create.
Then:
- Create the folder structure from docs/04-architecture.md.
- Set up Electron, React 18, TypeScript strict, Vite, pnpm, ESLint, Prettier, Vitest and Playwright.
- Apply the secure Electron settings (contextIsolation, no nodeIntegration, sandbox, Content Security Policy).
- Add one typed example call from the renderer to the main process through the preload bridge.
- Add the GitHub Actions workflow for lint, typecheck and tests.
- Write a README with how to install, run, test and build.

When finished, run pnpm lint, pnpm typecheck and pnpm test. Report the results and check each "Done when" item for Phase 0. Then stop.
```

---

## Prompt 3: Phase 1 (design system and shell)

```
Start Phase 1 from docs/06-build-plan.md: design system and app shell.

First, use the Figma tools on the component section (node 2:29) and on the Buyer form screen (node 3:125). Take a screenshot of each so you can compare later.

Build:
- tokens.ts and tokens.css from the table in docs/02-screens-and-design.md. No raw hex values in components.
- Bundle the Hind Madurai font (400, 500, 600).
- The components listed in Phase 1, each with every variant and state from Figma.
- The app shell: title bar with the AI search bar and sync status, left navigation, routing, and the admin-only items.
- A /design page that shows all components in all states.

Compare your result with the Figma screenshot and fix differences in spacing, colour and type. List any difference you could not fix and why. Run lint, typecheck and tests, check each "Done when" item, then stop.
```

---

## Prompt 4: any later phase (template)

Replace `N`, the screen names and the node ids from the table in `docs/02-screens-and-design.md`.

```
Start Phase N from docs/06-build-plan.md.

Screens in this phase: <screen names>. Figma nodes: <node ids>.
Read each node with the Figma tools (get_design_context and get_screenshot) before you build it.

Rules:
- Follow .github/copilot-instructions.md and the docs. The design wins over the docs if they differ. Tell me about the difference.
- Forms must be drawn from FormDefinition data. No hard-coded fields.
- Add loading, empty, error and offline states.
- Write unit tests, and one Playwright test for the main user journey of this phase.

Start with a short plan and the list of files you will change. Build it. Then run pnpm lint, pnpm typecheck and pnpm test and report the results. Go through every "Done when" item for the phase and tell me pass or fail for each one, with how you checked. Stop when done and wait for my approval.
```

---

## Prompt 5: design check (use after any screen is built)

```
Compare the screen you just built with the Figma node <node id>.
Use get_screenshot on the node and take a screenshot of the running app at 1440 by 900.
List every difference in layout, spacing, colour, font size, wording, icons and states. Fix them all.
Then show me the final differences you did not fix, and why.
```

---

## Prompt 6: code review (use before merging a phase)

```
Review the changes in this branch as a strict senior engineer.
Check against .github/copilot-instructions.md and the docs. Look for:
- hard-coded form fields, raw colour values, secrets in code
- renderer code that reaches Node or the file system directly
- unvalidated data crossing the IPC boundary or coming from the shared database
- missing offline, error, empty or loading states
- places where Save and Save changes could be confused
- silent overwrites, lost drafts, missing audit log entries
- missing tests, accessibility problems, slow lists
Give me a list of problems ranked by risk, then fix the high-risk ones.
```

---

## Prompt 7: when Copilot gets stuck or drifts

```
Stop. Re-read .github/copilot-instructions.md and the doc for this phase.
Tell me in 5 lines what you are trying to do, what is failing, and what you have already tried.
Then propose two ways forward and recommend one. Do not change code until I choose.
```

---

## Tips

- Keep one chat per phase. Start a new chat for the next phase and paste Prompt 4.
- Give Copilot one screen link at a time. Long lists of screens make it skip details.
- If the Figma tools hit a usage limit, export the screens as images from Figma and attach them in the chat. Keep the node ids in your prompt anyway.
- Commit after every phase. Ask Copilot to write the commit message from the diff.
- Put the real Google API client id and AI key in a local `.env` file that is in `.gitignore`. Never paste keys into the chat.
