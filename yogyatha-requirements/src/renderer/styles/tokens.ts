/** Design tokens from docs/02-screens-and-design.md. The same values live in tokens.css; a unit test keeps them equal. */
export const colors = {
  canvas: '#F3F3F7',
  surface: '#FFFFFF',
  line: '#DCDBE4',
  field: '#8C8A9B',
  ink: '#1E1B29',
  muted: '#595668',
  primary: '#5B1F4B',
  primarySoft: '#F6EBF3',
  nav: '#34122C',
  navActive: '#5B1F4B',
  navText: '#E9DCE6',
  onDark: '#FFFFFF',
  buyer: '#1B5FAA',
  buyerSoft: '#E6F0FA',
  seller: '#8A4F00',
  sellerSoft: '#FBF0DC',
  builder: '#1C6E46',
  builderSoft: '#E3F3EA',
  danger: '#B3261E',
  dangerSoft: '#FCEBEA',
} as const;

export const radius = { field: 6, card: 8, dialog: 10, tag: 4, chip: 16 } as const;

export const spacing = { s1: 4, s2: 8, s3: 12, s4: 16, s5: 20, s6: 24 } as const;

export const sizes = {
  fieldHeight: 36,
  rowList: 58,
  rowAdmin: 42,
  titleBar: 48,
  nav: 208,
  searchBar: 600,
} as const;

export const fontFamily = "'Hind Madurai', system-ui, sans-serif";

export const typography = {
  title: { weight: 600, size: 24, line: 32 },
  heading: { weight: 600, size: 17, line: 24 },
  body: { weight: 400, size: 15, line: 21 },
  bodyStrong: { weight: 600, size: 15, line: 21 },
  small: { weight: 400, size: 13, line: 18 },
  smallStrong: { weight: 600, size: 13, line: 18 },
} as const;

/** Dimmer behind dialogs: ink at 55% opacity. Dialog shadow: 0 8 24 in ink at 18%. */
export const overlay = { dimmerOpacity: 0.55, shadowOpacity: 0.18 } as const;
