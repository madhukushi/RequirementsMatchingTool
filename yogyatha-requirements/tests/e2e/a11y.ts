import type { Page } from '@playwright/test';

/** Roles a person operates, plus pictures. Each needs a name a screen reader can say. */
const named = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'switch',
  'checkbox',
  'radio',
  'tab',
  'image',
  'img',
  'dialog',
  'table',
  'radiogroup',
  'tablist',
]);

interface AxNode {
  ignored: boolean;
  role?: { value: string };
  name?: { value: string };
  backendDOMNodeId?: number;
}

/** Problems on the screen as it stands. Empty means none. Everything is read from the running window. */
export async function auditScreen(win: Page): Promise<string[]> {
  const problems: string[] = [];

  // Names, from the tree Chromium gives to a screen reader.
  const cdp = await win.context().newCDPSession(win);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as unknown as { nodes: AxNode[] };
  for (const n of nodes) {
    const role = n.role?.value ?? '';
    if (n.ignored || !named.has(role) || n.name?.value?.trim()) continue;
    const { outerHTML } = (await cdp.send('DOM.getOuterHTML', {
      backendNodeId: n.backendDOMNodeId ?? 0,
    })) as { outerHTML: string };
    problems.push(`no name: ${role} ${outerHTML.slice(0, 160)}`);
  }
  await cdp.detach();

  problems.push(
    ...(await win.evaluate(() => {
      const out: string[] = [];
      const top = document.querySelector('dialog[open]') ?? document;
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
      };

      // Ids: used once, and every reference points at something.
      const seen = new Set<string>();
      for (const el of document.querySelectorAll('[id]')) {
        if (seen.has(el.id)) out.push(`id used twice: ${el.id}`);
        seen.add(el.id);
      }
      for (const attr of [
        'aria-labelledby',
        'aria-describedby',
        'aria-controls',
        'for',
        'aria-activedescendant',
      ])
        for (const el of document.querySelectorAll(`[${attr}]`))
          for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean))
            if (!seen.has(id)) out.push(`${attr} points at nothing: ${id}`);

      // One page title, and no heading level skipped.
      if (top === document) {
        const h1 = [...document.querySelectorAll('h1')].filter(visible);
        if (h1.length !== 1) out.push(`${h1.length} page titles`);
      }
      let level = 0;
      for (const h of [...document.querySelectorAll('main h1, main h2, main h3, main h4')].filter(visible)) {
        const at = Number(h.tagName[1]);
        if (level && at > level + 1) out.push(`heading skips from ${level} to ${at}: ${h.textContent}`);
        level = at;
      }

      // Contrast (WCAG AA): 4.5 to 1, or 3 to 1 for large text. Controls that are off are exempt.
      type Rgb = [number, number, number, number];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const pen = canvas.getContext('2d', { willReadFrequently: true });
      const parse = (css: string): Rgb => {
        if (!pen) return [0, 0, 0, 1];
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = css;
        pen.fillRect(0, 0, 1, 1);
        const d = pen.getImageData(0, 0, 1, 1).data;
        return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
      };
      const over = (a: Rgb, b: Rgb): Rgb => {
        const mix = (i: 0 | 1 | 2) => a[i] * a[3] + b[i] * (1 - a[3]);
        return [mix(0), mix(1), mix(2), 1];
      };
      const light = (c: Rgb) => {
        const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      const behind = (el: Element): Rgb => {
        const layers: Rgb[] = [];
        for (let e: Element | null = el; e; e = e.parentElement) {
          const c = parse(getComputedStyle(e).backgroundColor);
          if (c[3] > 0) layers.push(c);
          if (c[3] === 1) break;
        }
        return layers.reduceRight<Rgb>((under, c) => over(c, under), [255, 255, 255, 1]);
      };
      const walker = document.createTreeWalker(top === document ? document.body : top, NodeFilter.SHOW_TEXT);
      const told = new Set<string>();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        const text = n.textContent?.trim();
        if (!el || !text || !visible(el) || el.closest(':disabled, [aria-disabled="true"], option')) continue;
        const s = getComputedStyle(el);
        const bg = behind(el);
        const fg = over(parse(s.color), bg);
        const [hi, lo] = [light(fg), light(bg)].sort((a, b) => b - a) as [number, number];
        const ratio = (hi + 0.05) / (lo + 0.05);
        const size = parseFloat(s.fontSize);
        const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
        const line = `contrast ${ratio.toFixed(2)}: "${text.slice(0, 40)}" ${s.color}`;
        if (ratio < need && !told.has(line)) {
          told.add(line);
          out.push(line);
        }
      }

      // Nothing to press is cut off by the edge of the window, unless its own area scrolls to it.
      const page = document.documentElement;
      if (page.scrollWidth > page.clientWidth) out.push(`the page is ${page.scrollWidth}px wide`);
      const scrolls = (e: Element) => {
        const s = getComputedStyle(e);
        return {
          x: /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth,
          y: /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight,
        };
      };
      for (const el of top.querySelectorAll('button, a[href], input, select, textarea')) {
        if (!visible(el) || el.closest('.visually-hidden')) continue;
        const r = el.getBoundingClientRect();
        let x = false;
        let y = false;
        for (let e = el.parentElement; e; e = e.parentElement) {
          const s = scrolls(e);
          x ||= s.x;
          y ||= s.y;
        }
        const name = el.getAttribute('aria-label') ?? el.textContent ?? '';
        if (!x && (r.left < -1 || r.right > innerWidth + 1))
          out.push(`cut off at the side: ${name.slice(0, 60)}`);
        if (!y && (r.top < -1 || r.bottom > innerHeight + 1))
          out.push(`cut off at the bottom: ${name.slice(0, 60)}`);
      }
      return out;
    })),
  );
  return problems;
}

/**
 * Presses Tab through the screen like a person without a mouse. Reports a stop with no visible focus, a stop off the
 * screen, and a screen where Tab gets stuck. Returns how many stops there were too.
 */
export async function auditKeyboard(win: Page, limit = 80): Promise<{ stops: number; problems: string[] }> {
  const problems: string[] = [];
  const seen = new Set<string>();
  // How every control looks without the focus, to compare with later. Taking the focus away while tabbing would not do:
  // a date box would start again from its day, and Tab would never leave it.
  await win.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    const look = (e: Element | null | undefined) => {
      if (!e) return '';
      const s = getComputedStyle(e);
      const outline =
        s.outlineStyle === 'none' ? '' : [s.outlineStyle, s.outlineWidth, s.outlineColor].join();
      return [outline, s.borderColor, s.borderWidth, s.boxShadow].join();
    };
    const store = window as unknown as { looks: Map<Element, string>; lookOf: (el: Element) => string };
    store.lookOf = (el) => {
      const around: string[] = [];
      for (let e: Element | null = el, i = 0; e && i < 4; e = e.parentElement, i += 1) around.push(look(e));
      return around.join('|');
    };
    store.looks = new Map(
      [...document.querySelectorAll('button, a, input, select, textarea, [tabindex]')].map((el) => [
        el,
        store.lookOf(el),
      ]),
    );
  });
  let last = '';
  let stuck = 0;
  for (let i = 0; i < limit; i += 1) {
    await win.keyboard.press('Tab');
    const at = await win.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const store = window as unknown as { looks: Map<Element, string>; lookOf: (el: Element) => string };
      const r = el.getBoundingClientRect();
      const path: number[] = [];
      for (let e: Element | null = el; e?.parentElement; e = e.parentElement)
        path.unshift([...e.parentElement.children].indexOf(e));
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
      return {
        key: path.join('.'),
        name: `${el.tagName.toLowerCase()} ${name.slice(0, 50)}`,
        shows: store.lookOf(el) !== store.looks.get(el),
        onScreen: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0,
      };
    });
    if (!at) continue;
    stuck = at.key === last ? stuck + 1 : 0;
    last = at.key;
    // Date boxes have three stops inside one control.
    if (stuck > 5) {
      problems.push(`Tab is stuck at ${at.name}`);
      break;
    }
    if (seen.has(at.key)) {
      if (stuck === 0 && seen.size > 1) break; // back at the start
      continue;
    }
    seen.add(at.key);
    if (!at.shows) problems.push(`focus cannot be seen: ${at.name}`);
    if (!at.onScreen) problems.push(`focus is off the screen: ${at.name}`);
  }
  return { stops: seen.size, problems };
}
