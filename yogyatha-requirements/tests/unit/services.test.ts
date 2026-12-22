import { ServiceError } from '../../src/main/services/errors';
import { makeBackendRig, newBuyerValues } from './helpers';

const failsWith = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ServiceError);
    expect((e as ServiceError).code).toBe(code);
    return (e as ServiceError).message;
  }
  throw new Error(`Expected ${code}`);
};

describe('demo mode', () => {
  it('loads 30 sample requirements, with call notes, lists and forms', async () => {
    const rig = await makeBackendRig();
    const all = rig.requirements.list();
    expect(all).toHaveLength(30);
    expect(all.filter((r) => r.party === 'buyer').length).toBeGreaterThan(5);
    expect(all.filter((r) => r.party === 'seller').length).toBeGreaterThan(3);
    expect(all.filter((r) => r.party === 'builder').length).toBeGreaterThan(3);
    expect(rig.callNotes.list(all.find((r) => r.number === 'YR-0148')!.id)).toHaveLength(3);
    expect(rig.forms.get('buyer').fields[1]?.key).toBe('name');
    expect(rig.lists.all().map((l) => l.list.key)).toContain('stages');
  });

  it('every sample requirement has a valid 10-digit contact and a known stage', async () => {
    const rig = await makeBackendRig();
    const stages = new Set(rig.lists.options('stages').map((o) => o.value));
    for (const r of rig.requirements.list()) {
      expect(r.contact).toMatch(/^\d{10}$/);
      expect(stages.has(r.stage)).toBe(true);
    }
  });
});

describe('requirements: list and search', () => {
  it('filters by party, stage and text, newest first', async () => {
    const rig = await makeBackendRig();
    expect(rig.requirements.list({ party: 'builder' }).every((r) => r.party === 'builder')).toBe(true);
    expect(rig.requirements.list({ stage: 'closed' }).map((r) => r.number)).toContain('YR-0144');
    expect(rig.requirements.list({ search: 'karthik' }).map((r) => r.number)).toEqual(['YR-0148']);
    expect(rig.requirements.list({ search: 'yr-0151' })[0]?.name).toBe('Marudham Homes');
    expect(rig.requirements.list({ search: 'sholingan' }).length).toBeGreaterThan(1);
    // The list runs from the highest record number down, as in the design.
    const numbers = rig.requirements.list().map((r) => r.number);
    expect(numbers.slice(0, 4)).toEqual(['YR-0152', 'YR-0151', 'YR-0150', 'YR-0149']);
    expect([...numbers].sort().reverse()).toEqual(numbers);
  });
});

describe('requirements: Save (draft) and Save changes', () => {
  it('Save keeps a draft on this PC and sends nothing to the shared database', async () => {
    const rig = await makeBackendRig();
    const { id } = rig.requirements.saveDraft({ values: { name: 'Half typed', contact: '98400' } });
    expect(rig.cache.outboxCount()).toBe(0);
    expect(rig.requirements.list()).toHaveLength(30);
    const opened = rig.requirements.get(id);
    expect(opened.requirement).toBeNull();
    expect(opened.draft?.values).toMatchObject({ name: 'Half typed', contact: '98400' });
    expect(rig.requirements.drafts()).toEqual([
      expect.objectContaining({ id, name: 'Half typed', isNew: true }),
    ]);
  });

  it('Save changes on a new requirement uses the draft id, clears the draft and gets a real number after sync', async () => {
    const rig = await makeBackendRig();
    const { id } = rig.requirements.saveDraft({ values: { name: 'Rajesh Kumar' } });
    const saved = rig.requirements.saveChanges({ id, values: newBuyerValues() });
    expect(saved.id).toBe(id);
    expect(saved.number).toMatch(/^YR-new-[0-9A-Z]{4}$/);
    expect(saved.version).toBe(0);
    expect(saved.contact).toBe('9840000999');
    expect(rig.requirements.drafts()).toHaveLength(0);
    expect(rig.cache.outbox().some((e) => e.table === 'requirements' && e.op === 'create')).toBe(true);

    await rig.settle();
    const shared = rig.cache.get('requirements', id);
    expect(shared).toMatchObject({ number: 'YR-0153', version: 1 });
    expect(rig.cache.outboxCount()).toBe(0);
  });

  it('writes audit entries for create, update, delete and restore', async () => {
    const rig = await makeBackendRig('u-admin');
    const saved = rig.requirements.saveChanges({ values: newBuyerValues() });
    await rig.settle();
    rig.requirements.saveChanges({
      id: saved.id,
      baseVersion: 1,
      values: newBuyerValues({ name: 'Rajesh K' }),
    });
    rig.requirements.softDelete(saved.id);
    rig.requirements.restore(saved.id);
    await rig.settle();
    const actions = rig.cache.list('auditLog').map((a) => a.action);
    expect(actions).toEqual(['create', 'update', 'delete', 'restore']);
    expect((await rig.adapter.list('auditLog')).length).toBe(4);
  });

  it('rejects a short mobile number with the message from the design', async () => {
    const rig = await makeBackendRig();
    const message = failsWith(
      () => rig.requirements.saveChanges({ values: newBuyerValues({ contact: '90030 001' }) }),
      'VALIDATION',
    );
    expect(message).toBe('This number has only 8 digits. A mobile number needs 10.');
    expect(rig.requirements.list()).toHaveLength(30);
  });

  it('requires a name, a location and a valid map link', async () => {
    const rig = await makeBackendRig();
    failsWith(() => rig.requirements.saveChanges({ values: newBuyerValues({ name: '  ' }) }), 'VALIDATION');
    failsWith(
      () => rig.requirements.saveChanges({ values: newBuyerValues({ locationText: '' }) }),
      'VALIDATION',
    );
    failsWith(
      () => rig.requirements.saveChanges({ values: newBuyerValues({ gpsUrl: 'not a link' }) }),
      'VALIDATION',
    );
    expect(() =>
      rig.requirements.saveChanges({ values: newBuyerValues({ gpsUrl: '12.9815, 80.2180' }) }),
    ).not.toThrow();
  });

  it('alternate contact is optional but checked when given', async () => {
    const rig = await makeBackendRig();
    expect(
      rig.requirements.saveChanges({ values: newBuyerValues({ altContact: '' }) }).altContact,
    ).toBeUndefined();
    failsWith(
      () => rig.requirements.saveChanges({ values: newBuyerValues({ altContact: '12345' }) }),
      'VALIDATION',
    );
  });

  it('links a typed location to a saved area, or keeps it as typed and queues it for admin review', async () => {
    const rig = await makeBackendRig();
    const linked = rig.requirements.saveChanges({ values: newBuyerValues({ locationText: 'velachery' }) });
    expect(linked.locationText).toBe('Velachery, Chennai');
    expect(linked.locationId).toBeDefined();

    const typed = rig.requirements.saveChanges({ values: newBuyerValues({ locationText: 'Kovilambakkam' }) });
    expect(typed.locationText).toBe('Kovilambakkam');
    expect(typed.locationId).toBeUndefined();
    const pending = rig.lists.options('areas', 'pending');
    expect(pending.map((o) => o.label)).toEqual(['Kovilambakkam']);

    rig.requirements.saveChanges({ values: newBuyerValues({ locationText: 'kovilambakkam' }) });
    expect(rig.lists.options('areas', 'pending')).toHaveLength(1);
  });

  it('matches a Tamil spelling of an area', async () => {
    const rig = await makeBackendRig();
    const saved = rig.requirements.saveChanges({ values: newBuyerValues({ locationText: 'வேளச்சேரி' }) });
    expect(saved.locationText).toBe('Velachery, Chennai');
  });

  it('for a builder record the name links to the registered builder and builderText stays empty', async () => {
    const rig = await makeBackendRig();
    const saved = rig.requirements.saveChanges({
      values: { ...newBuyerValues({ party: 'builder', name: 'marudham homes' }), builderText: 'ignored' },
    });
    expect(saved.name).toBe('Marudham Homes');
    expect(saved.builderId).toBeDefined();
    expect(saved.builderText).toBeUndefined();
  });

  it('a buyer form links the preferred builder', async () => {
    const rig = await makeBackendRig();
    const saved = rig.requirements.saveChanges({ values: newBuyerValues({ builderText: 'Marudham Homes' }) });
    expect(saved).toMatchObject({ builderText: 'Marudham Homes' });
    expect(saved.builderId).toBeDefined();
    const typed = rig.requirements.saveChanges({ values: newBuyerValues({ builderText: 'Pon Vayal' }) });
    expect(typed.builderId).toBeUndefined();
    expect(typed.builderText).toBe('Pon Vayal');
  });

  it('clearing the location link on edit really clears it', async () => {
    const rig = await makeBackendRig();
    const saved = rig.requirements.saveChanges({ values: newBuyerValues({ locationText: 'Velachery' }) });
    await rig.settle();
    const edited = rig.requirements.saveChanges({
      id: saved.id,
      baseVersion: 1,
      values: newBuyerValues({ locationText: 'Somewhere new' }),
    });
    expect(edited.locationId).toBeUndefined();
  });
});

describe('requirements: Waiting on', () => {
  it('is set from the stage on create', async () => {
    const rig = await makeBackendRig();
    expect(rig.requirements.saveChanges({ values: newBuyerValues({ stage: 'negotiation' }) }).waitingOn).toBe(
      'md',
    );
    expect(rig.requirements.saveChanges({ values: newBuyerValues({ stage: 'siteVisit' }) }).waitingOn).toBe(
      'customer',
    );
    expect(rig.requirements.saveChanges({ values: newBuyerValues({ stage: 'closed' }) }).waitingOn).toBe(
      'none',
    );
    expect(rig.requirements.saveChanges({ values: newBuyerValues({ stage: 'called' }) }).waitingOn).toBe(
      'team',
    );
  });

  it('follows a stage change, and staff can override it', async () => {
    const rig = await makeBackendRig();
    const a = rig.requirements.saveChanges({ values: newBuyerValues() });
    await rig.settle();
    const moved = rig.requirements.saveChanges({
      id: a.id,
      baseVersion: 1,
      values: newBuyerValues({ stage: 'negotiation', waitingOn: 'team' }),
    });
    expect(moved.waitingOn).toBe('md');
    await rig.settle();
    const overridden = rig.requirements.saveChanges({
      id: a.id,
      baseVersion: 2,
      values: newBuyerValues({ stage: 'siteVisit', waitingOn: 'team' }),
    });
    expect(overridden.waitingOn).toBe('team');
    await rig.settle();
    const kept = rig.requirements.saveChanges({
      id: a.id,
      baseVersion: 3,
      values: newBuyerValues({ stage: 'siteVisit', waitingOn: 'team', name: 'Edited' }),
    });
    expect(kept.waitingOn).toBe('team');
  });
});

describe('requirements: someone else changed the record', () => {
  it('Save changes refuses with STALE unless the user chooses to save anyway', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0]!;
    await rig.adapter.writeAsOtherComputer('requirements', { ...karthik, name: 'Karthik R (other PC)' });
    await rig.settle();
    expect(rig.cache.get('requirements', karthik.id)?.version).toBe(2);

    const values = newBuyerValues({ name: 'Karthik Raman' });
    failsWith(() => rig.requirements.saveChanges({ id: karthik.id, baseVersion: 1, values }), 'STALE');
    expect(() =>
      rig.requirements.saveChanges({ id: karthik.id, baseVersion: 1, force: true, values }),
    ).not.toThrow();
  });

  it('a draft knows when the shared record moved on', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0]!;
    rig.requirements.saveDraft({ id: karthik.id, values: { name: 'Draft name' } });
    expect(rig.requirements.get(karthik.id).draft?.stale).toBe(false);
    await rig.adapter.writeAsOtherComputer('requirements', { ...karthik, stage: 'closed' });
    await rig.settle();
    const opened = rig.requirements.get(karthik.id);
    expect(opened.draft).toMatchObject({ stale: true, baseVersion: 1 });
  });
});

describe('requirements: delete, restore, purge', () => {
  it('staff can delete; the record is hidden from lists and staff cannot reopen it', async () => {
    const rig = await makeBackendRig();
    const r = rig.requirements.list({ search: 'farida' })[0]!;
    rig.requirements.softDelete(r.id);
    expect(rig.requirements.list()).toHaveLength(29);
    failsWith(() => rig.requirements.get(r.id), 'NOT_FOUND');
    await rig.settle();
    expect((await rig.adapter.get('requirements', r.id))?.deletedAt).toBeDefined();
  });

  it('only an admin can restore or see the recycle list', async () => {
    const rig = await makeBackendRig();
    const r = rig.requirements.list({ search: 'farida' })[0]!;
    rig.requirements.softDelete(r.id);
    failsWith(() => rig.requirements.restore(r.id), 'FORBIDDEN');
    failsWith(() => rig.requirements.listDeleted(), 'FORBIDDEN');
    rig.session.switchDemoUser('u-admin');
    const deleted = rig.requirements.listDeleted();
    expect(deleted).toHaveLength(1);
    expect(
      new Date(deleted[0]!.purgeAt).getTime() - new Date(deleted[0]!.requirement.deletedAt!).getTime(),
    ).toBe(30 * 86_400_000);
    rig.requirements.restore(r.id);
    expect(rig.requirements.list()).toHaveLength(30);
  });

  it('purges records deleted more than 30 days ago, with their notes, and logs it', async () => {
    const rig = await makeBackendRig('u-admin');
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0]!;
    const fresh = rig.requirements.list({ search: 'YR-0150' })[0]!;
    rig.requirements.softDelete(karthik.id);
    await rig.settle();
    rig.advanceDays(20);
    rig.requirements.softDelete(fresh.id);
    rig.advanceDays(11); // Karthik: 31 days. Farida: 11 days.
    expect(await rig.requirements.purgeExpired()).toBe(1);
    expect(rig.cache.get('requirements', karthik.id)).toBeNull();
    expect(
      rig.cache.list('callNotes', { includeDeleted: true }).filter((n) => n.requirementId === karthik.id),
    ).toHaveLength(0);
    expect(await rig.adapter.get('requirements', karthik.id)).toBeNull();
    expect(rig.requirements.listDeleted().map((d) => d.requirement.id)).toEqual([fresh.id]);
    expect(rig.cache.list('auditLog').some((a) => a.action === 'purge')).toBe(true);
  });

  it('purge is skipped while offline and works later', async () => {
    const rig = await makeBackendRig('u-admin');
    const r = rig.requirements.list({ search: 'YR-0150' })[0]!;
    rig.requirements.softDelete(r.id);
    await rig.settle();
    rig.advanceDays(31);
    rig.adapter.setOffline(true);
    expect(await rig.requirements.purgeExpired()).toBe(0);
    expect(rig.cache.get('requirements', r.id)).not.toBeNull();
    rig.adapter.setOffline(false);
    expect(await rig.requirements.purgeExpired()).toBe(1);
  });

  it('staff cannot purge', async () => {
    const rig = await makeBackendRig();
    await expect(rig.requirements.purgeExpired()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('call notes', () => {
  it('adds, lists newest first, edits and deletes', async () => {
    const rig = await makeBackendRig();
    const r = rig.requirements.list({ search: 'YR-0150' })[0]!;
    const a = rig.callNotes.add({
      requirementId: r.id,
      callWith: 'buyer',
      body: 'First note',
      notedAt: '2026-12-21T05:00:00.000Z',
    });
    const b = rig.callNotes.add({
      requirementId: r.id,
      callWith: 'seller',
      body: 'Second note',
      notedAt: '2026-12-22T05:00:00.000Z',
    });
    expect(rig.callNotes.list(r.id).map((n) => n.body)).toEqual([
      'Second note',
      'First note',
      'Wants a ground floor flat for her parents.',
    ]);
    rig.callNotes.update({ id: a.id, body: 'Edited' });
    expect(rig.callNotes.list(r.id).find((n) => n.id === a.id)?.body).toBe('Edited');
    rig.callNotes.remove(b.id);
    expect(rig.callNotes.list(r.id).some((n) => n.id === b.id)).toBe(false);
    await rig.settle();
    expect((await rig.adapter.get('callNotes', b.id))?.deletedAt).toBeDefined();
  });

  it('needs text and an existing requirement', async () => {
    const rig = await makeBackendRig();
    const r = rig.requirements.list()[0]!;
    failsWith(() => rig.callNotes.add({ requirementId: r.id, callWith: 'buyer', body: '   ' }), 'VALIDATION');
    failsWith(
      () => rig.callNotes.add({ requirementId: 'missing', callWith: 'buyer', body: 'Hi' }),
      'NOT_FOUND',
    );
  });
});

describe('lists and smart fields', () => {
  it('typing "Vel" suggests three areas with record counts computed from the data', async () => {
    const rig = await makeBackendRig();
    const result = rig.lists.suggest('areas', 'Vel');
    expect(result.suggestions.map((s) => s.option.label)).toEqual([
      'Velachery, Chennai',
      'Velappanchavadi, Chennai',
      'Vellore',
    ]);
    const velachery = rig.requirements.list({ search: 'Velachery' }).length;
    expect(result.suggestions[0]?.count).toBe(
      rig.requirements.list().filter((r) => r.locationText.startsWith('Velachery')).length,
    );
    expect(velachery).toBeGreaterThan(0);
    expect(result.allowNew).toBe(true);
    expect(result.matched).toBeNull();
  });

  it('a full area name is reported as a match', async () => {
    const rig = await makeBackendRig();
    expect(rig.lists.suggest('areas', 'Velachery').matched?.label).toBe('Velachery, Chennai');
    expect(rig.lists.suggest('areas', 'வேளச்சேரி').matched?.label).toBe('Velachery, Chennai');
  });

  it('typing "Mar" suggests registered builders with their project counts', async () => {
    const rig = await makeBackendRig();
    const found = rig.lists.suggest('builders', 'Mar').suggestions;
    expect(Object.fromEntries(found.map((s) => [s.option.label, s.count]))).toEqual({
      'Marudham Homes': 4,
      'Marina Bay Builders': 1,
      'Marutham Constructions': 2,
    });
    expect(rig.lists.suggest('builders', 'Pon Vayal').suggestions).toHaveLength(0);
  });

  it('shows where each list is used', async () => {
    const rig = await makeBackendRig();
    const areas = rig.lists.all().find((l) => l.list.key === 'areas');
    expect(areas?.usedIn).toEqual(
      expect.arrayContaining(['buyer: Location', 'seller: Location', 'builder: Location']),
    );
    expect(areas?.activeCount).toBe(14);
  });
});

describe('forms and roles', () => {
  it('staff read the published form but cannot reach admin calls', async () => {
    const rig = await makeBackendRig();
    expect(rig.forms.get('seller').fields.map((f) => f.key)).toContain('documents');
    failsWith(() => rig.forms.getAdmin('buyer'), 'FORBIDDEN');
    failsWith(() => rig.forms.saveDraft('buyer', rig.forms.get('buyer')), 'FORBIDDEN');
    failsWith(() => rig.forms.publish('buyer'), 'FORBIDDEN');
    failsWith(() => rig.forms.discardDraft('buyer'), 'FORBIDDEN');
  });

  it('an admin edits a draft that staff cannot see, then publishes it for everyone', async () => {
    const rig = await makeBackendRig('u-admin');
    const form = structuredClone(rig.forms.get('buyer'));
    form.fields.splice(-2, 0, {
      key: 'loanStatus',
      label: 'Loan status',
      input: 'dropdown',
      listKey: 'propertyTypes',
      required: false,
      shown: true,
      storeIn: 'data',
    });
    const view = rig.forms.saveDraft('buyer', form);
    expect(view.changes).toBe(1);
    expect(view.draft?.fields.map((f) => f.key)).toContain('loanStatus');

    rig.session.switchDemoUser('u-priya');
    expect(rig.forms.get('buyer').fields.map((f) => f.key)).not.toContain('loanStatus');

    rig.session.switchDemoUser('u-admin');
    const live = rig.forms.publish('buyer');
    expect(live.version).toBe(2);
    expect(rig.forms.getAdmin('buyer')).toMatchObject({ draft: null, changes: 0 });
    rig.session.switchDemoUser('u-priya');
    expect(rig.forms.get('buyer').fields.map((f) => f.key)).toContain('loanStatus');

    await rig.settle();
    expect(rig.cache.list('auditLog').map((a) => a.action)).toContain('publishForm');
  });

  it('locked fields cannot be hidden or removed, and a field keeps its input type', async () => {
    const rig = await makeBackendRig('u-admin');
    const hideContact = structuredClone(rig.forms.get('buyer'));
    hideContact.fields.find((f) => f.key === 'contact')!.shown = false;
    failsWith(() => rig.forms.saveDraft('buyer', hideContact), 'VALIDATION');

    const removeName = structuredClone(rig.forms.get('buyer'));
    removeName.fields = removeName.fields.filter((f) => f.key !== 'name');
    failsWith(() => rig.forms.saveDraft('buyer', removeName), 'VALIDATION');

    const retype = structuredClone(rig.forms.get('buyer'));
    retype.fields.find((f) => f.key === 'details')!.input = 'number';
    failsWith(() => rig.forms.saveDraft('buyer', retype), 'VALIDATION');

    const dup = structuredClone(rig.forms.get('buyer'));
    dup.fields.push({ ...dup.fields[1]!, locked: false });
    failsWith(() => rig.forms.saveDraft('buyer', dup), 'VALIDATION');
  });

  it('hiding a field keeps the data already saved in records', async () => {
    const rig = await makeBackendRig('u-admin');
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0]!;
    const form = structuredClone(rig.forms.get('buyer'));
    form.fields.find((f) => f.key === 'details')!.shown = false;
    rig.forms.saveDraft('buyer', form);
    rig.forms.publish('buyer');
    expect(rig.forms.get('buyer').fields.find((f) => f.key === 'details')?.shown).toBe(false);
    expect(rig.requirements.get(karthik.id).requirement?.data['details']).toContain('East facing');
  });

  it('publishing with no draft is an error', async () => {
    const rig = await makeBackendRig('u-admin');
    failsWith(() => rig.forms.publish('buyer'), 'VALIDATION');
  });

  it('discarding the draft clears the unpublished changes', async () => {
    const rig = await makeBackendRig('u-admin');
    const form = structuredClone(rig.forms.get('seller'));
    form.fields.find((f) => f.key === 'details')!.required = true;
    expect(rig.forms.saveDraft('seller', form).changes).toBe(1);
    expect(rig.forms.discardDraft('seller')).toMatchObject({ draft: null, changes: 0 });
  });

  it('new records are stamped with the published form version', async () => {
    const rig = await makeBackendRig('u-admin');
    const form = structuredClone(rig.forms.get('buyer'));
    form.fields.find((f) => f.key === 'details')!.required = true;
    rig.forms.saveDraft('buyer', form);
    rig.forms.publish('buyer');
    expect(rig.requirements.saveChanges({ values: newBuyerValues() }).formVersion).toBe(2);
  });
});

describe('session', () => {
  it('reports the user and role, and switching is demo-only', async () => {
    const rig = await makeBackendRig();
    expect(rig.session.current()).toMatchObject({ role: 'staff', demo: true, user: { name: 'Priya S' } });
    expect(rig.session.switchDemoUser('u-admin').role).toBe('admin');
    failsWith(() => rig.session.switchDemoUser('nobody'), 'NOT_FOUND');
  });

  it('nothing works without a signed-in user', async () => {
    const rig = await makeBackendRig('nobody');
    expect(rig.session.current()).toBeNull();
    failsWith(() => rig.requirements.list(), 'NOT_SIGNED_IN');
    failsWith(() => rig.forms.get('buyer'), 'NOT_SIGNED_IN');
  });
});
