/** A piece of text and where it came from: "page 6", "Sheet1, row 34", "slide 3" or "paragraph 12". */
export interface TextPart {
  location: string;
  text: string;
}

export interface SheetRows {
  name: string;
  headers: string[];
  rows: { row: number; cells: string[] }[];
}

export interface Extracted {
  parts: TextPart[];
  /** Spreadsheets also give their rows, so property rows can be found. */
  sheets?: SheetRows[];
  /** The file has pages but no text on any of them (a scan). Version 1 has no OCR. */
  needsOcr?: boolean;
}
