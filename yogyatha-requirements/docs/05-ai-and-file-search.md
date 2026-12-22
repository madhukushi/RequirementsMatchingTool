# 05 AI and file search

Covers the AI search bar, the Ask AI screen, requirement matching and the file indexer.

## 1. Principles

1. **Read-only.** The AI and the indexer only read files from folders the admin chose. They never edit, move, rename or delete a file.
2. **Sources always shown.** Every answer lists the files it used, with page or row and which computer holds the file.
3. **Say what was not checked.** If a computer is off or a folder is not indexed yet, say so in the answer.
4. **No guessing.** If nothing in the files supports an answer, say "I could not find this in the files" and suggest a different question. Never invent prices, areas or phone numbers.
5. **Private data stays minimal.** Send the AI only the snippets needed for the question, never whole files or the whole database.

## 2. File indexing

Each computer indexes its own chosen folders.

**What is indexed**: `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.md`, `.txt`. Ignore temporary files (`~$*`), hidden folders and files over 50 MB.

**Pipeline** (in a worker thread):

1. Scan the chosen folders. Store `path`, `size`, `modifiedAt`, `hash` in the `files` table.
2. Watch for changes (`chokidar`). Re-read only files whose hash changed.
3. Extract text by file type:
   - PDF: text per page. If a page has no text (scanned), mark it `needsOcr` and skip in version 1.
   - DOCX: paragraphs and tables.
   - XLSX: every sheet, row by row. Keep the header row so each row can be read as `column: value` pairs. Keep the sheet name and row number.
   - PPTX: text per slide, including notes.
   - MD and TXT: by heading section.
4. Split into chunks of about 500 to 800 characters, keeping page, sheet, row or slide number.
5. Save chunks into SQLite FTS5: `chunks(fileId, location, text)`.
6. For spreadsheets, also detect **property rows**: rows that have a price, a size or an area, and store them in a `properties` table (`title`, `locationText`, `price`, `sizeSqft`, `bhk`, `facing`, `floor`, `builder`, `fileId`, `rowRef`). This makes matching fast and reliable.

**Progress** shows on Files and sync: files indexed, files waiting, last run time, pause and resume.

## 3. Searching all computers

The app must search files on every computer that has it installed. Recommended design (confirm with the owner before building):

- The **files stay where they are**. Only a search index is shared.
- Each computer writes its index as a compressed file `index-<computerId>.sqlite.gz` into the shared Drive folder `Yogyatha/Index/`, at most every 10 minutes after changes.
- Each computer downloads the other computers' index files and searches them together with its own.
- A result from another computer shows the computer name. **Open file** works only on the computer that holds the file. On other computers show "This file is on Arun K's PC" and a button to copy its path.
- The `Computers` table shows each computer's last seen time. A computer that has not synced for more than 24 hours is listed as "Off since ..." and its index may be out of date. Say so in answers.
- An admin can remove a computer's index at any time.

Alternative if the owner prefers: each computer searches only its own files. Keep the search code behind a `SearchScope` option so both work.

## 4. Ask AI (question answering)

### Flow

1. User types a question (AI search bar or Ask AI page).
2. `AskService` works out what to look at:
   - structured data: requirements, call notes, properties table (SQL queries);
   - documents: FTS5 search across all indexes, top 20 chunks.
3. The service sends the question and only those snippets to the model. The prompt asks for a short answer, a table when useful, and a source id for every statement.
4. The answer is shown with a results table, the files used (type tag, name, page or row, computer) and next steps: **Match with buyers**, **Save as Excel**, **Copy answer**.
5. If any computer was offline or any folder was still indexing, show an amber warning with the number of files not checked.

### Model prompt (system message, keep in `src/main/ai/prompts.ts`)

```
You help a Chennai real estate team find information in their own records and files.
Use only the snippets and data provided below. Do not use outside knowledge for prices, areas or availability.
If the snippets do not answer the question, say you could not find it.
Answer in short plain sentences. Use Indian formats: rupees in lakh and crore, area in sq ft and grounds (1 ground = 2,400 sq ft).
Give every fact a source id like [S3]. Do not invent source ids.
When the answer lists properties or people, return them in the "table" field as rows.
Never include phone numbers unless the user asked for them.
```

The model replies in JSON: `{ "answer": string, "table": { "columns": string[], "rows": string[][] } | null, "sources": string[], "followUps": string[] }`. Validate it with Zod. If validation fails, retry once, then show the plain text.

### Suggested questions

Show three suggestions above the input (they can come from the data):
"Who has not been called this week?", "Draft a reply to <current customer>", "Which builders have 3 BHK ready?"

### Safety

- Strip phone numbers and email addresses from snippets unless the question needs them.
- Cap each call (for example 20 snippets, 12,000 characters) and show a friendly message if the limit is hit.
- Store the provider key in `safeStorage`. Keep the AI call in the main process.
- Log only the question length and timing, never the content.
- If the AI service is not configured or offline, the search bar still does keyword search and says "AI is not available. Showing keyword results."

## 5. Matching requirements with properties

`MatchService.match(requirement)` returns the best properties and explains each one.

### Step 1: turn the requirement into needs

Read the configured fields of the requirement into a list of needs. Example for a buyer:

| Need               | Rule                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| property type      | property row type equals the requirement type                                         |
| size (BHK)         | equal; one BHK more or less counts as a near match                                    |
| budget             | price between min and max; up to 5% over counts as a near match                       |
| area               | same area, or within the distance entered in Details (default 3 km) when GPS is known |
| must-have features | words found in Details like "lift", "car park" matched in the property row or chunk   |
| preference         | words like "east facing", "higher floor" count as nice-to-have                        |

Parsing numbers from the Details text can use the AI, but the final yes or no for each need must come from the simple rules above so the result is predictable and can be tested.

### Step 2: search

1. SQL query on the `properties` table for hard needs (type, budget, area).
2. FTS5 search for features in matching chunks.
3. Optional AI step to read brochure PDFs when no structured row exists.

### Step 3: score and show

- `score = needs met / total needs`. Show as "Fits all 6 needs", "Fits 5 of 6 needs".
- Sort by score, then price closeness.
- For each match, list every need with a green tick or red cross and the reason ("1.1 km from station", "North facing, 4th floor").
- Show the source file, row or page, and computer.
- A **seller** record matches against buyer requirements ("4 buyers fit this property"). A **builder** record matches against buyer requirements too ("6 buyers want a 3 BHK in Velachery").
- Save results to the `Matches` cache. **Check again** rebuilds it. Show the checked time.
- **Plan site visit** creates a call note and moves the stage to Site visit (ask first with a small confirm dialog).

### Tests to write

- 12 sample properties and 5 sample requirements with known right answers. Check score, order and reasons.
- A requirement with no matches shows the empty state "Nothing fits yet. We will check again when new files arrive."

## 6. Privacy and permissions

- The admin chooses folders per computer on Files and sync. Nothing outside those folders is read.
- Show once per computer: "AI will read the files in these folders and share a search index with the team's other computers."
- Removing a folder removes its chunks from the index and from the shared index file on the next sync.
