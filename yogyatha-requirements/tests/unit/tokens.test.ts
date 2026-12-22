import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from '../../src/renderer/styles/tokens';

const css = readFileSync('src/renderer/styles/tokens.css', 'utf8');
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe('design tokens', () => {
  it('tokens.css has every colour in tokens.ts with the same value', () => {
    for (const [name, hex] of Object.entries(colors)) {
      const match = css.match(new RegExp(`--color-${kebab(name)}:\\s*(#[0-9a-fA-F]{6});`));
      expect(match, `--color-${kebab(name)} missing`).not.toBeNull();
      expect(match?.[1]?.toLowerCase()).toBe(hex.toLowerCase());
    }
  });

  it('has no raw hex values outside the token files', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(tsx?|css)$/.test(entry) && !full.includes('tokens.')) {
          if (/#[0-9a-fA-F]{3,8}\b/.test(readFileSync(full, 'utf8'))) offenders.push(full);
        }
      }
    };
    walk('src/renderer');
    expect(offenders).toEqual([]);
  });
});
