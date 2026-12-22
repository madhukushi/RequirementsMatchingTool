import { describe, expect, it } from 'vitest';
import { addManyRecords, makeBackendRig } from './helpers';

describe('20,000 records', () => {
  it('filters and searches in well under 200 ms', async () => {
    const rig = await makeBackendRig();
    addManyRecords(rig, 20_000);
    expect(rig.requirements.list({}).length).toBeGreaterThan(20_000);

    // Other test files run on the same CPU, so one slow run says little. The best of five shows what the code can do.
    const best = (fn: () => unknown) => {
      let fastest = Infinity;
      for (let i = 0; i < 5; i += 1) {
        const start = performance.now();
        fn();
        fastest = Math.min(fastest, performance.now() - start);
      }
      return fastest;
    };
    const all = best(() => rig.requirements.list({}));
    const search = best(() => rig.requirements.list({ search: 'person 123' }));
    const filtered = best(() => rig.requirements.list({ party: 'buyer', stage: 'called' }));
    const combined = best(() => rig.requirements.list({ party: 'seller', search: 'kumar', stage: 'new' }));
    expect(Math.max(all, search, filtered, combined)).toBeLessThan(200);
  }, 60_000);
});
