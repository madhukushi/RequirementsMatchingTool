import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export type SharedStorageKind = 'googleSheet' | 'googleDrive' | 'oneDrive';

export interface ActiveStorage {
  kind: SharedStorageKind;
  targetId: string;
  email: string;
  driveId?: string;
  sharedUrl?: string;
}

interface StoredStorage {
  active: SharedStorageKind | null;
  providers: Partial<Record<SharedStorageKind, Omit<ActiveStorage, 'kind'>>>;
}

/** Remembers the active shared store. Authentication tokens remain in their separate encrypted stores. */
export class ActiveStorageStore {
  constructor(private readonly file: string) {}

  loadActive(): ActiveStorage | null {
    const stored = this.load();
    if (!stored?.active) return null;
    return this.config(stored, stored.active);
  }

  get(kind: SharedStorageKind): ActiveStorage | null {
    const stored = this.load();
    return this.config(stored, kind);
  }

  private config(stored: StoredStorage | null, kind: SharedStorageKind): ActiveStorage | null {
    const config = stored?.providers[kind];
    return config ? { kind, ...config } : null;
  }

  private load(): StoredStorage | null {
    if (!existsSync(this.file)) return null;
    try {
      const value = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoredStorage & ActiveStorage>;
      const isKind = (kind: unknown): kind is SharedStorageKind =>
        kind === 'googleSheet' || kind === 'googleDrive' || kind === 'oneDrive';
      const validConfig = (config: unknown): config is Omit<ActiveStorage, 'kind'> => {
        if (!config || typeof config !== 'object') return false;
        const candidate = config as Partial<Omit<ActiveStorage, 'kind'>>;
        return (
          typeof candidate.targetId === 'string' &&
          candidate.targetId.length > 0 &&
          typeof candidate.email === 'string' &&
          candidate.email.length > 0 &&
          (candidate.driveId === undefined || typeof candidate.driveId === 'string') &&
          (candidate.sharedUrl === undefined || typeof candidate.sharedUrl === 'string')
        );
      };
      if (value.providers && typeof value.providers === 'object') {
        const providers: StoredStorage['providers'] = {};
        for (const kind of ['googleSheet', 'googleDrive', 'oneDrive'] as const) {
          if (validConfig(value.providers[kind])) providers[kind] = value.providers[kind];
        }
        return { active: isKind(value.active) ? value.active : null, providers };
      }
      // Accept the early single-provider file format if a development build wrote one.
      const legacyKind = value.kind;
      if (isKind(legacyKind) && validConfig(value)) {
        return {
          active: legacyKind,
          providers: {
            [legacyKind]: {
              targetId: value.targetId,
              email: value.email,
              ...(typeof value.driveId === 'string' ? { driveId: value.driveId } : {}),
              ...(typeof value.sharedUrl === 'string' ? { sharedUrl: value.sharedUrl } : {}),
            },
          },
        };
      }
      return { active: null, providers: {} };
    } catch {
      return { active: null, providers: {} };
    }
  }

  activate(config: ActiveStorage): void {
    const stored = this.load() ?? { active: null, providers: {} };
    stored.providers[config.kind] = {
      targetId: config.targetId,
      email: config.email,
      ...(config.driveId ? { driveId: config.driveId } : {}),
      ...(config.sharedUrl ? { sharedUrl: config.sharedUrl } : {}),
    };
    stored.active = config.kind;
    this.write(stored);
  }

  select(kind: SharedStorageKind): void {
    const stored = this.load() ?? { active: null, providers: {} };
    if (!stored.providers[kind]) throw new Error(`No ${kind} connection has been saved on this computer.`);
    stored.active = kind;
    this.write(stored);
  }

  clearActive(): void {
    const stored = this.load() ?? { active: null, providers: {} };
    stored.active = null;
    this.write(stored);
  }

  private write(stored: StoredStorage): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(stored));
    renameSync(tmp, this.file);
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
