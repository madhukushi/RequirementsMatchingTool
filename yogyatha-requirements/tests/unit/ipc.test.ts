import { appInfoSchema } from '../../src/shared/ipc';

describe('appInfoSchema', () => {
  it('accepts a valid app info object', () => {
    const info = { name: 'Yogyatha Requirements', version: '0.1.0', electron: '45.0.0', sqlite: '3.50.0' };
    expect(appInfoSchema.parse(info)).toEqual(info);
  });

  it('rejects a missing field', () => {
    expect(() => appInfoSchema.parse({ name: 'x' })).toThrow();
  });
});
