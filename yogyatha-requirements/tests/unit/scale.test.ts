import { writeFileSync } from 'node:fs';
import { IndexStore } from '../../src/main/files/IndexStore';
import { buildSampleProperties } from '../../src/shared/sampleData';
import { addManyRecords, makeBackendRig } from './helpers';

/** docs/06 Phase 11: 20,000 requirements with 100,000 chunks of file text, and as many property rows. */
it('stays quick with 20,000 requirements and 100,000 chunks', async () => {
  const rig = await makeBackendRig('u-priya');
  addManyRecords(rig, 20_000);

  const sample = buildSampleProperties(rig.ctx.clock());
  const properties = Array.from({ length: 20_000 }, (_, i) => {
    const p = sample[i % sample.length]!;
    return { ...p, id: `${p.id}-${i}` };
  });
  rig.cache.replaceProperties(properties, rig.ctx.clock().toISOString());

  // Its own index: the rig's indexer clears files that are in no chosen folder.
  const store = IndexStore.open(':memory:');
  rig.ctx.indexStore = store;
  const places = ['Velachery', 'Adyar', 'Sholinganallur', 'Perungudi', 'Tambaram', 'Medavakkam'];
  for (let f = 0; f < 200; f += 1) {
    const chunks = Array.from({ length: 500 }, (_, i) => ({
      location: `page ${i + 1}`,
      text: `Plot ${f}-${i} near ${places[(f + i) % places.length]}, 2 grounds of land, approved, price ${40 + (i % 60)} lakh.`,
    }));
    const row = {
      path: `C:/files/list ${f}.pdf`,
      size: 1,
      modifiedAt: 1,
      hash: `${f}`,
      ext: 'pdf',
      status: 'ok',
    };
    store.saveFile(row as Parameters<typeof store.saveFile>[0], chunks, [], rig.ctx.clock().toISOString());
  }

  const times: Record<string, number> = {};
  /** The best of three: the other test files share this CPU. */
  const best = async (name: string, fn: () => unknown, before?: () => void) => {
    let fastest = Infinity;
    for (let i = 0; i < 3; i += 1) {
      before?.();
      const start = performance.now();
      await fn();
      fastest = Math.min(fastest, performance.now() - start);
    }
    times[name] = Math.round(fastest);
  };
  const buyer = rig.requirements.list({ party: 'buyer' })[0]!;
  const seller = rig.requirements.list({ party: 'seller' })[0]!;

  await best('search the list', () => rig.requirements.list({ search: 'person 123' }));
  expect(rig.index.search({ query: 'land near Sholinganallur', limit: 20 })).toHaveLength(20);
  await best('search the files', () => rig.index.search({ query: 'land near Sholinganallur', limit: 20 }));
  await best('ask about land', () => rig.ask.find({ question: 'land near Sholinganallur above 2 grounds' }));
  await best('ask about a person', () => rig.ask.find({ question: 'What did Person 1234 Kumar say?' }));
  await best('ask who was not called', () =>
    rig.ask.find({ question: 'Who has not been called this week?' }),
  );
  await best('ask suggestions', () => rig.ask.suggestions());
  await best('match a buyer', () => rig.matches.check({ requirementId: buyer.id }));
  await best('match a seller', () => rig.matches.check({ requirementId: seller.id }));
  await best('open saved matches', () => rig.matches.view({ requirementId: buyer.id }));

  if (process.env.SCALE_REPORT) writeFileSync(process.env.SCALE_REPORT, JSON.stringify(times, null, 1));
  // Limits are wide on purpose: they catch something that has become many times slower, not a busy computer.
  for (const [name, ms] of Object.entries(times)) expect(ms, name).toBeLessThan(5000);
  expect(times['search the list']).toBeLessThan(1000);
  expect(times['search the files']).toBeLessThan(2000);
}, 180_000);
