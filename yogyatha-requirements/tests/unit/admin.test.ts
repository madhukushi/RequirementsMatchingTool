import { newBuyerValues, makeBackendRig } from './helpers';

const failsWith = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as { code?: string }).code).toBe(code);
    return (err as Error).message;
  }
  throw new Error('expected the call to fail');
};

const asAdmin = () => makeBackendRig('u-admin');

describe('Form settings: roles', () => {
  it('staff cannot call any admin form or list method', async () => {
    const rig = await makeBackendRig('u-priya');
    failsWith(() => rig.forms.adminAll(), 'FORBIDDEN');
    failsWith(() => rig.forms.saveDrafts([rig.forms.get('buyer')]), 'FORBIDDEN');
    failsWith(() => rig.forms.addField({ parties: ['buyer'], label: 'X', input: 'shortText' }), 'FORBIDDEN');
    failsWith(() => rig.forms.discardAll(), 'FORBIDDEN');
    failsWith(() => rig.forms.publishAll(), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.overview(), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.options('propertyTypes'), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.pending('areas'), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.createList({ name: 'Loans' }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.renameList({ listKey: 'sizes', name: 'Flat sizes' }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.setAllowNew({ listKey: 'areas', allowNew: false }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.addOption({ listKey: 'sizes', label: '5 BHK' }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.reorder({ listKey: 'sizes', ids: [] }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.deleteOption({ id: 'x' }), 'FORBIDDEN');
    failsWith(() => rig.listsAdmin.approvePending('x'), 'FORBIDDEN');
  });
});

describe('Form settings: forms', () => {
  it('adds "Loan status" as a Dropdown to the Buyer form with a new list, and publishing shows it to staff', async () => {
    const rig = await asAdmin();
    const view = rig.forms.addField({
      parties: ['buyer'],
      label: 'Loan status',
      input: 'dropdown',
      newList: true,
    });
    expect(view.changes).toBe(1);
    const field = view.forms.buyer.draft?.fields.find((f) => f.key === 'loanStatus');
    expect(field).toMatchObject({ input: 'dropdown', listKey: 'loanStatus', storeIn: 'data', shown: true });
    expect(view.forms.seller.draft).toBeNull();
    // The new list exists, empty, and no form uses it before the field is published.
    expect(rig.listsAdmin.overview().find((l) => l.list.key === 'loanStatus')).toMatchObject({
      options: 0,
      list: { name: 'Loan status', allowNew: false, mode: 'fixed' },
    });
    rig.listsAdmin.addOption({ listKey: 'loanStatus', label: 'Approved' });
    rig.listsAdmin.addOption({ listKey: 'loanStatus', label: 'Not needed' });

    // Staff still see the live form only.
    rig.session.switchDemoUser('u-priya');
    expect(rig.forms.get('buyer').fields.map((f) => f.key)).not.toContain('loanStatus');

    rig.session.switchDemoUser('u-admin');
    const published = rig.forms.publishAll();
    expect(published.changes).toBe(0);
    expect(published.forms.buyer.published.version).toBe(2);
    expect(published.forms.seller.published.version).toBe(1);

    rig.session.switchDemoUser('u-priya');
    expect(rig.forms.get('buyer').fields.at(-1)).toMatchObject({ key: 'loanStatus', label: 'Loan status' });
    expect(rig.lists.options('loanStatus').map((o) => o.label)).toEqual(['Approved', 'Not needed']);

    // A record saved with the new field keeps its answer.
    const saved = rig.requirements.saveChanges({
      values: newBuyerValues({ data: { propertyType: 'apartment', loanStatus: 'approved' } }),
    });
    expect(saved.data['loanStatus']).toBe('approved');
    await rig.settle();
    expect(rig.cache.list('auditLog').filter((a) => a.action === 'publishForm')).toHaveLength(1);
  });

  it('adds one field to several forms in one step and publishes only the forms that changed', async () => {
    const rig = await asAdmin();
    rig.forms.addField({ parties: ['buyer', 'builder'], label: 'Site visit on', input: 'date' });
    const all = rig.forms.adminAll();
    expect(all.changes).toBe(2);
    expect(all.forms.buyer.draft?.fields.at(-1)?.key).toBe('siteVisitOn');
    expect(all.forms.builder.draft?.fields.at(-1)?.key).toBe('siteVisitOn');
    const after = rig.forms.publishAll(['buyer']);
    expect(after.forms.buyer.published.version).toBe(2);
    expect(after.forms.builder.draft).not.toBeNull();
    expect(after.changes).toBe(1);
  });

  it('checks the new field: a label that is taken, one photos field per form, and a list for a dropdown', async () => {
    const rig = await asAdmin();
    failsWith(
      () => rig.forms.addField({ parties: ['buyer'], label: 'details', input: 'shortText' }),
      'VALIDATION',
    );
    failsWith(
      () => rig.forms.addField({ parties: ['buyer'], label: 'More photos', input: 'photos' }),
      'VALIDATION',
    );
    failsWith(
      () => rig.forms.addField({ parties: ['buyer'], label: 'Source', input: 'dropdown' }),
      'VALIDATION',
    );
    failsWith(
      () => rig.forms.addField({ parties: ['buyer'], label: 'Source', input: 'dropdown', listKey: 'nope' }),
      'NOT_FOUND',
    );
    expect(rig.forms.adminAll().changes).toBe(0);
  });

  it('never reuses a key: not one a record already holds, and not one the record itself uses', async () => {
    const rig = await asAdmin();
    rig.requirements.saveChanges({
      values: newBuyerValues({ data: { propertyType: 'apartment', loanStatus: 'old meaning' } }),
    });
    const view = rig.forms.addField({ parties: ['buyer'], label: 'Loan status', input: 'shortText' });
    expect(view.forms.buyer.draft?.fields.at(-1)?.key).toBe('loanStatus2');
    const second = rig.forms.addField({ parties: ['buyer'], label: 'Stage', input: 'shortText' });
    expect(second.forms.buyer.draft?.fields.at(-1)?.key).toBe('stage2');
  });

  it('saves the drafts of several forms together or not at all', async () => {
    const rig = await asAdmin();
    const buyer = structuredClone(rig.forms.get('buyer'));
    buyer.fields.find((f) => f.key === 'details')!.label = 'Notes';
    const seller = structuredClone(rig.forms.get('seller'));
    seller.fields.find((f) => f.key === 'contact')!.shown = false; // not allowed
    failsWith(() => rig.forms.saveDrafts([buyer, seller]), 'VALIDATION');
    expect(rig.forms.adminAll().changes).toBe(0);

    seller.fields.find((f) => f.key === 'contact')!.shown = true;
    seller.fields.find((f) => f.key === 'details')!.label = 'Notes';
    const saved = rig.forms.saveDrafts([buyer, seller]);
    expect(saved.changes).toBe(2);
    failsWith(() => rig.forms.saveDrafts([buyer, buyer]), 'VALIDATION');
  });

  it('a draft that equals the live form again is dropped, and discard throws the rest away', async () => {
    const rig = await asAdmin();
    const buyer = structuredClone(rig.forms.get('buyer'));
    buyer.fields.find((f) => f.key === 'details')!.required = true;
    expect(rig.forms.saveDrafts([buyer]).changes).toBe(1);
    buyer.fields.find((f) => f.key === 'details')!.required = false;
    const undone = rig.forms.saveDrafts([buyer]);
    expect(undone.changes).toBe(0);
    expect(undone.forms.buyer.draft).toBeNull();

    rig.forms.addField({ parties: ['seller'], label: 'Floor', input: 'number' });
    expect(rig.forms.discardAll().changes).toBe(0);
    failsWith(() => rig.forms.publishAll(), 'VALIDATION');
  });

  it('keeps the rules for locked fields, lists and photos', async () => {
    const rig = await asAdmin();
    const unrequire = structuredClone(rig.forms.get('buyer'));
    unrequire.fields.find((f) => f.key === 'contact')!.required = false;
    failsWith(() => rig.forms.saveDrafts([unrequire]), 'VALIDATION');

    const otherList = structuredClone(rig.forms.get('buyer'));
    otherList.fields.find((f) => f.key === 'propertyType')!.listKey = 'sizes';
    failsWith(() => rig.forms.saveDrafts([otherList]), 'VALIDATION');

    const noList = structuredClone(rig.forms.get('buyer'));
    noList.fields.push({
      key: 'source',
      label: 'Source',
      input: 'dropdown',
      listKey: 'missing',
      required: false,
      shown: true,
      storeIn: 'data',
    });
    failsWith(() => rig.forms.saveDrafts([noList]), 'VALIDATION');

    const twoPhotos = structuredClone(rig.forms.get('buyer'));
    twoPhotos.fields.push({
      ...twoPhotos.fields.find((f) => f.key === 'photos')!,
      key: 'photos2',
      label: 'More',
    });
    failsWith(() => rig.forms.saveDrafts([twoPhotos]), 'VALIDATION');

    const sameLabel = structuredClone(rig.forms.get('buyer'));
    sameLabel.fields.find((f) => f.key === 'altContact')!.label = 'Contact';
    failsWith(() => rig.forms.saveDrafts([sameLabel]), 'VALIDATION');
  });

  it('hiding or removing a field keeps what records already saved in it', async () => {
    const rig = await asAdmin();
    const rec = rig.requirements.saveChanges({
      values: newBuyerValues({ data: { propertyType: 'apartment', details: 'Near the metro' } }),
    });
    const buyer = structuredClone(rig.forms.get('buyer'));
    buyer.fields.find((f) => f.key === 'details')!.shown = false;
    rig.forms.saveDrafts([buyer]);
    rig.forms.publishAll();
    expect(rig.requirements.get(rec.id).requirement?.data['details']).toBe('Near the metro');

    const removed = structuredClone(rig.forms.get('buyer'));
    removed.fields = removed.fields.filter((f) => f.key !== 'details');
    rig.forms.saveDrafts([removed]);
    rig.forms.publishAll();
    expect(rig.requirements.get(rec.id).requirement?.data['details']).toBe('Near the metro');
    // Saving the record again from a form without the field does not wipe it.
    const again = rig.requirements.saveChanges({
      id: rec.id,
      baseVersion: rig.requirements.get(rec.id).requirement?.version,
      values: { ...newBuyerValues({ data: rec.data }), name: 'Rajesh K' },
    });
    expect(again.data['details']).toBe('Near the metro');
  });
});

describe('Form settings: dropdown lists', () => {
  it('lists every list with its option count, pending count and where it is used', async () => {
    const rig = await asAdmin();
    const all = rig.listsAdmin.overview();
    const types = all.find((l) => l.list.key === 'propertyTypes')!;
    expect(types.options).toBe(4);
    expect(types.uses.map((u) => u.party).sort()).toEqual(['builder', 'buyer', 'seller']);
    expect(types.uses[0]).toMatchObject({ fieldLabel: 'Property type' });
    expect(all.find((l) => l.list.key === 'stages')?.builtIn).toBe('stage');
    expect(all.find((l) => l.list.key === 'callWith')?.builtIn).toBe('callNotes');
    expect(all.find((l) => l.list.key === 'areas')?.options).toBe(14);
  });

  it('counts the records that use each option from the data', async () => {
    const rig = await asAdmin();
    const live = rig.requirements.list({});
    const villas = live.filter((r) => r.data['propertyType'] === 'villa').length;
    expect(villas).toBeGreaterThan(0);
    const options = rig.listsAdmin.options('propertyTypes');
    expect(options.find((o) => o.option.value === 'villa')?.records).toBe(villas);
    const stages = rig.listsAdmin.options('stages');
    expect(stages.find((o) => o.option.value === 'siteVisit')?.records).toBe(
      live.filter((r) => r.stage === 'siteVisit').length,
    );
    expect(stages.filter((o) => o.locked).map((o) => o.option.value)).toEqual(['new', 'closed']);
    const areas = rig.listsAdmin.options('areas');
    expect(areas.find((o) => o.option.value === 'velachery')?.records).toBe(
      live.filter((r) => r.locationId === areas.find((o) => o.option.value === 'velachery')?.option.id)
        .length,
    );
    const chips = rig.listsAdmin.options('documents');
    expect(chips.find((o) => o.option.value === 'patta')?.records).toBe(
      live.filter((r) => Array.isArray(r.data['documents']) && r.data['documents'].includes('patta')).length,
    );
  });

  it('adds, renames and orders options; the value never changes when the label does', async () => {
    const rig = await asAdmin();
    const added = rig.listsAdmin.addOption({ listKey: 'propertyTypes', label: 'Farm house' });
    expect(added).toMatchObject({ value: 'farmHouse', status: 'active', position: 4 });
    failsWith(
      () => rig.listsAdmin.addOption({ listKey: 'propertyTypes', label: ' farm  house ' }),
      'VALIDATION',
    );

    const renamed = rig.listsAdmin.renameOption({ id: added.id, label: 'Farmhouse' });
    expect(renamed).toMatchObject({ label: 'Farmhouse', value: 'farmHouse' });

    const ids = rig.listsAdmin.options('propertyTypes').map((o) => o.option.id);
    const reordered = rig.listsAdmin.reorder({ listKey: 'propertyTypes', ids: [...ids].reverse() });
    expect(reordered.map((o) => o.option.id)).toEqual([...ids].reverse());
    failsWith(() => rig.listsAdmin.reorder({ listKey: 'propertyTypes', ids: ids.slice(1) }), 'VALIDATION');
    // Staff see the new order.
    rig.session.switchDemoUser('u-priya');
    expect(rig.lists.options('propertyTypes')[0]?.label).toBe('Farmhouse');
  });

  it('keeps the first and last stage in place, and a new stage goes before Closed', async () => {
    const rig = await asAdmin();
    const stage = rig.listsAdmin.addOption({ listKey: 'stages', label: 'Documents ready' });
    const order = rig.listsAdmin.options('stages').map((o) => o.option.value);
    expect(order).toEqual(['new', 'called', 'siteVisit', 'negotiation', 'documentsReady', 'closed']);
    expect(stage.meta).toMatchObject({ waitingOn: 'team' });

    const ids = rig.listsAdmin.options('stages').map((o) => o.option.id);
    failsWith(() => rig.listsAdmin.reorder({ listKey: 'stages', ids: [...ids].reverse() }), 'VALIDATION');
    const swapped = [ids[0]!, ids[2]!, ids[1]!, ...ids.slice(3)];
    expect(rig.listsAdmin.reorder({ listKey: 'stages', ids: swapped })).toHaveLength(6);

    const first = rig.listsAdmin.options('stages')[0]!.option;
    failsWith(() => rig.listsAdmin.renameOption({ id: first.id, label: 'Fresh' }), 'VALIDATION');
    failsWith(() => rig.listsAdmin.deleteOption({ id: first.id }), 'VALIDATION');
  });

  it('asks for a replacement before deleting an option that records use, and moves them', async () => {
    const rig = await asAdmin();
    const villa = rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'villa')!;
    const house = rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'house')!;
    expect(villa.records).toBeGreaterThan(0);
    const before = rig.listsAdmin.options('propertyTypes').find((o) => o.option.value === 'house')!.records;

    failsWith(() => rig.listsAdmin.deleteOption({ id: villa.option.id }), 'VALIDATION');
    failsWith(
      () => rig.listsAdmin.deleteOption({ id: villa.option.id, replacementId: villa.option.id }),
      'VALIDATION',
    );
    const moved = rig.listsAdmin.deleteOption({ id: villa.option.id, replacementId: house.option.id });
    expect(moved).toBe(villa.records);

    const after = rig.listsAdmin.options('propertyTypes');
    expect(after.map((o) => o.option.value)).not.toContain('villa');
    expect(after.find((o) => o.option.value === 'house')?.records).toBe(before + villa.records);
    expect(rig.requirements.list({}).some((r) => r.data['propertyType'] === 'villa')).toBe(false);

    const unused = rig.listsAdmin.addOption({ listKey: 'propertyTypes', label: 'Warehouse' });
    expect(rig.listsAdmin.deleteOption({ id: unused.id })).toBe(0);
    await rig.settle();
    expect(
      rig.cache.list('auditLog').some((a) => /moved \d+ records to "Independent house"/.test(a.summary)),
    ).toBe(true);
  });

  it('renaming an area keeps the records that use it in step', async () => {
    const rig = await asAdmin();
    const velachery = rig.listsAdmin.options('areas').find((o) => o.option.value === 'velachery')!;
    rig.listsAdmin.renameOption({ id: velachery.option.id, label: 'Velachery East, Chennai' });
    const linked = rig.requirements.list({}).filter((r) => r.locationId === velachery.option.id);
    expect(linked.length).toBe(velachery.records);
    expect(linked.every((r) => r.locationText === 'Velachery East, Chennai')).toBe(true);
  });

  it('lets a list that staff can type into learn new options, and refuses it for a fixed list', async () => {
    const rig = await asAdmin();
    expect(rig.listsAdmin.setAllowNew({ listKey: 'areas', allowNew: false }).allowNew).toBe(false);
    failsWith(() => rig.listsAdmin.setAllowNew({ listKey: 'sizes', allowNew: true }), 'VALIDATION');
    rig.session.switchDemoUser('u-priya');
    expect(rig.lists.suggest('areas', 'Velach').allowNew).toBe(false);
  });

  it('creates and renames lists, and refuses a name that is taken', async () => {
    const rig = await asAdmin();
    const list = rig.listsAdmin.createList({ name: 'Facing' });
    expect(list).toMatchObject({ key: 'facing', allowNew: false, mode: 'fixed' });
    failsWith(() => rig.listsAdmin.createList({ name: ' facing ' }), 'VALIDATION');
    expect(rig.listsAdmin.renameList({ listKey: 'facing', name: 'Plot facing' }).name).toBe('Plot facing');
    failsWith(() => rig.listsAdmin.renameList({ listKey: 'facing', name: 'Sizes' }), 'VALIDATION');
    failsWith(() => rig.listsAdmin.renameList({ listKey: 'nope', name: 'X' }), 'NOT_FOUND');
  });

  it('reviews areas typed by staff: add one to the list, or merge a spelling mistake into an area', async () => {
    const rig = await asAdmin();
    rig.session.switchDemoUser('u-priya');
    rig.requirements.saveChanges({ values: newBuyerValues({ name: 'A', locationText: 'Karapakkam' }) });
    rig.requirements.saveChanges({
      values: newBuyerValues({ name: 'B', locationText: 'Karapakkam', contact: '9840011111' }),
    });
    rig.requirements.saveChanges({
      values: newBuyerValues({ name: 'C', locationText: 'Velachary', contact: '9840022222' }),
    });
    rig.session.switchDemoUser('u-admin');

    expect(rig.listsAdmin.overview().find((l) => l.list.key === 'areas')?.pending).toBe(2);
    const pending = rig.listsAdmin.pending('areas');
    const karapakkam = pending.find((p) => p.option.label === 'Karapakkam')!;
    const velachary = pending.find((p) => p.option.label === 'Velachary')!;
    expect(karapakkam.records).toBe(2);

    const added = rig.listsAdmin.approvePending(karapakkam.option.id);
    expect(added.status).toBe('active');
    expect(rig.requirements.list({ search: 'Karapakkam' }).every((r) => r.locationId === added.id)).toBe(
      true,
    );
    expect(rig.listsAdmin.options('areas').find((o) => o.option.id === added.id)?.records).toBe(2);

    const target = rig.listsAdmin.options('areas').find((o) => o.option.value === 'velachery')!;
    expect(rig.listsAdmin.mergePending({ id: velachary.option.id, intoId: target.option.id })).toBe(1);
    const fixed = rig.requirements.list({ search: 'Velachary' });
    expect(fixed).toHaveLength(0);
    expect(
      rig.listsAdmin.options('areas').find((o) => o.option.id === target.option.id)?.option.aliases,
    ).toContain('Velachary');
    expect(rig.listsAdmin.overview().find((l) => l.list.key === 'areas')?.pending).toBe(0);
    // The misspelling now matches Velachery for the next person who types it.
    rig.session.switchDemoUser('u-priya');
    expect(rig.lists.suggest('areas', 'Velachary').matched?.value).toBe('velachery');
  });
});
