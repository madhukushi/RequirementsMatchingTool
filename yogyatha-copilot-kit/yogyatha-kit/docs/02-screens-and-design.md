# 02 Screens and design

Figma file: https://www.figma.com/design/AqjrUkzNgfe9MYC0H0TFrp

Open the file on the page **Yogyatha desktop app**. The component library is in the section **Components** (node `2:29`).

To link a single screen, use `https://www.figma.com/design/AqjrUkzNgfe9MYC0H0TFrp?node-id=<id with a dash>`. Example for node `3:125`: `?node-id=3-125`. In the Figma tools, use the id with a colon.

## 1. Screen map

All screens are 1440 by 900 pixels. Minimum supported window: 1100 by 700.

| #   | Screen                                              | Node id   | Build in phase |
| --- | --------------------------------------------------- | --------- | -------------- |
| 1A  | Buyer form (open record)                            | `3:125`   | 3              |
| 1B  | Seller form                                         | `21:1199` | 3              |
| 1C  | Builder form                                        | `21:1584` | 3              |
| 2   | All requirements (list)                             | `4:187`   | 4              |
| 3   | Workflow board                                      | `4:539`   | 7              |
| 4   | Matches                                             | `4:754`   | 8              |
| 5   | Ask AI                                              | `6:560`   | 9              |
| 6   | Files and sync                                      | `6:732`   | 10             |
| 7   | New requirement, typing a location                  | `6:923`   | 3              |
| 8   | Delete a requirement (dialog)                       | `6:1203`  | 4              |
| 9   | View photos (viewer)                                | `6:1465`  | 6              |
| 10  | How the smart fields behave (board of field states) | `6:2033`  | 3              |
| 11  | Admin: form fields                                  | `22:1513` | 5              |
| 12  | Admin: add a field (dialog)                         | `22:1948` | 5              |
| 13  | Admin: dropdown lists                               | `22:2348` | 5              |

## 2. App shell (on every screen)

- **Title bar**, 48 px high, dark plum. Left: "Yogyatha Requirements". Centre: the AI search bar (600 px wide, white, sparkle icon, placeholder "Search records, or ask AI about any file", shortcut hint "Ctrl K"). Right: sync status with a cloud icon ("Shared database up to date") and window controls.
- **Left navigation**, 208 px wide, dark plum. Top: a "New requirement" button (Secondary style, plus icon). Then the items Requirements, Workflow, Matches, Ask AI, Files and sync. The active item has a lighter plum background. Bottom: the signed-in user's name and team.
- **Admin only**: below the items, a small label "Admin" with a divider, then "Form settings". The bottom user block shows a lock icon with "Admin, Managing director".
- **Main area**: a white page header (title 24 px, one-line subtitle 13 px, actions on the right), then content on the grey canvas.

## 3. Design tokens

Put these in `src/renderer/styles/tokens.ts` and as CSS variables.

### Colours

| Token                 | Hex                   | Use                           |
| --------------------- | --------------------- | ----------------------------- |
| canvas                | `#F3F3F7`             | Page background               |
| surface               | `#FFFFFF`             | Cards, fields, headers        |
| line                  | `#DCDBE4`             | Dividers and card borders     |
| field                 | `#8C8A9B`             | Input borders                 |
| ink                   | `#1E1B29`             | Main text                     |
| muted                 | `#595668`             | Secondary text                |
| primary               | `#5B1F4B`             | Primary buttons, links, focus |
| primarySoft           | `#F6EBF3`             | Selected rows, soft highlight |
| nav                   | `#34122C`             | Title bar, left navigation    |
| navActive             | `#5B1F4B`             | Active navigation item        |
| navText               | `#E9DCE6`             | Text on the navigation        |
| onDark                | `#FFFFFF`             | Text on dark colours          |
| buyer / buyerSoft     | `#1B5FAA` / `#E6F0FA` | Buyer tag and switch          |
| seller / sellerSoft   | `#8A4F00` / `#FBF0DC` | Seller tag, warnings          |
| builder / builderSoft | `#1C6E46` / `#E3F3EA` | Builder tag, success text     |
| danger / dangerSoft   | `#B3261E` / `#FCEBEA` | Delete, errors                |

Dialog background dimmer: ink at 55% opacity. Dialog shadow: 0 8 24, colour `#1E1B29` at 18%.

### Typography

Font family: **Hind Madurai** (weights 400, 500, 600). It supports Latin and Tamil. Bundle the font with the app.

| Style        | Weight | Size / line height |
| ------------ | ------ | ------------------ |
| Title        | 600    | 24 / 32            |
| Heading      | 600    | 17 / 24            |
| Body         | 400    | 15 / 21            |
| Body strong  | 600    | 15 / 21            |
| Small        | 400    | 13 / 18            |
| Small strong | 600    | 13 / 18            |

### Shape and spacing

- Corner radius: fields and buttons 6 px, cards 8 px, dialogs 10 px, tags 4 px, chips 16 px.
- Spacing steps: 4, 8, 12, 16, 20, 24. Page padding 20 px. Card padding 20 px.
- Field height 36 px. Table row height 58 px (list) and 42 px (admin tables).
- Field border: 1 px `field`. Focus: 2 px `primary`. Error: 2 px `danger`.
- Icons: Lucide icon set, 18 px by default (14 or 16 px inside small controls, 20 to 22 px in empty states).

## 4. Components

Build each once in `src/renderer/components/` and match the Figma component of the same name.

| Component        | Variants and notes                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Button           | Type: Primary (plum fill), Secondary (white, grey border), Quiet (text only, plum), Danger (red fill). Optional left icon. Padding 14 by 7. |
| Field            | State: Default, Focus, Error. Optional right icon (chevron for dropdowns, map pin, phone, search, rupee).                                   |
| Toggle           | On (plum) and Off (grey), 36 by 20.                                                                                                         |
| Party tag        | Buyer (blue), Seller (amber), Builder (green).                                                                                              |
| File tag         | Small outlined tag with the file type: XLSX, PDF, DOCX, PPTX, MD.                                                                           |
| Nav item         | Default and Active. Icon plus label.                                                                                                        |
| Title bar        | As described above.                                                                                                                         |
| Chip             | Selected (plum border, soft fill, tick) and not selected (grey border, plus icon).                                                          |
| Segmented switch | Party choice: selected segment is filled with the party colour.                                                                             |
| Photo thumbnail  | 156 by 104 (list) with caption, edit and delete icons below.                                                                                |
| Dialog           | White, 10 px radius, dimmed background, title, body, buttons right aligned.                                                                 |

## 5. Screen notes

### 1A, 1B, 1C Forms

- Two columns inside the page: the form (left, about 668 px, white card) and call notes plus matches (right, flexible).
- Each form row has a label column (about 130 px, Body strong) and the control column.
- Labels: "This is for", "Location", "GPS URL", "Builder", "Contact", "Alternate contact", "Requirement", "Details", "Photos".
- Under Location, a green helper line with a tick: "Matched to a saved area. New places are kept as you type them." Under Builder: "Registered builder with 4 projects on file".
- Below the call notes card: a pink strip "3 properties fit this requirement" (Buyer), "4 buyers fit this property" (Seller), "6 buyers want a 3 BHK in Velachery" (Builder), with a See matches button.
- Bottom save bar: Delete (Quiet, left). Right: helper text "Save keeps progress on this PC. Save changes shares it with the team.", then Save (Secondary) and Save changes (Primary with tick).
- Clicking the party switch changes the form (Buyer, Seller, Builder).

### 7 New requirement

Same as the form, empty, with placeholders in muted text, a dashed "Drop photos here" box, View photos disabled, and the header "New requirement / Not saved yet". The Location field is focused and shows the suggestion list: matched areas with counts, then "Keep "Vel" as typed / Saves it as a new place".

### 10 Field behaviour board

Shows three states to implement exactly:

1. Builder found in the list: suggestions with project counts, last row "Keep "Mar" as typed / Not registered yet".
2. Builder not in the list: the typed name stays, with an amber note "New name, kept as typed. Register this builder to link projects and phone numbers."
3. Contact wrong number: red field and the message "This number has only 8 digits. A mobile number needs 10."

### 2 List

Filter row, then a white table card. Selected row has the soft plum background. Footer text "Showing 10 of 152. Scroll for more." (use virtual scrolling, so show real counts).

### 3 Workflow

Counter strip (three counters with large plum numbers), then five equal columns. Cards use the grey canvas colour on a white column. "Waiting on the MD" is shown in red; the other waiting states use plum; Closed shows a green tick with "Sale registered".

### 4 Matches, 5 Ask AI, 6 Files and sync

Follow the layouts in Figma. Behaviour is in the requirements and in `docs/05-ai-and-file-search.md`.

### 11, 12, 13 Admin

- The page header has an amber "N changes not published" note, Preview form (Secondary) and Publish changes (Primary).
- Tabs "Form fields" and "Dropdown lists" with a plum underline on the active tab.
- On the form fields screen the selected field row has a soft plum background and a plum left edge, and the right panel shows its settings.
- The add field dialog shows the 12 input types as a 4 by 3 grid of cards, the selected card has a plum border.

## 6. Prototype links in Figma

The Figma file is clickable (press Play). The links show the intended navigation: the left menu goes to each page, rows in the list go to the form, Delete opens screen 8, View photos opens screen 9, the party switch changes between 1A, 1B and 1C, Add a field opens screen 12, and the two admin tabs switch screens 11 and 13. Use the same navigation in the app.

## 7. Sample content

The design uses sample names, prices and files (for example Karthik Raman, Marudham Homes, Velachery). Put them in `src/shared/sampleData.ts` for demo mode and tests. They are not real data. Do not ship them in a production build.

## 8. Known differences to handle

- In the design, some counts on admin screens are placeholders (for example "6 options" for Stages while the board shows five). The app must show real counts from the data.
- The Figma photos are drawn placeholders. The app shows real uploaded images, with a grey placeholder while loading.
