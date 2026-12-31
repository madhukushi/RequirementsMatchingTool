// Builds a Windows installer. `practice` has sample data and needs nothing. `release` is the real app for staff: it
// has no sample data and requires Google and Microsoft desktop sign-in settings.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, Platform, Arch } from 'electron-builder';
import { loadEnv } from 'vite';

const kind = process.argv[2];
if (kind !== 'practice' && kind !== 'release') {
  console.error('Usage: node scripts/package.mjs practice|release');
  process.exit(1);
}
const release = kind === 'release';

if (release) {
  const env = loadEnv('production', process.cwd(), 'YOGYATHA_');
  const missing = [
    'YOGYATHA_GOOGLE_CLIENT_ID',
    'YOGYATHA_GOOGLE_CLIENT_SECRET',
    'YOGYATHA_MICROSOFT_CLIENT_ID',
  ].filter((k) => !(process.env[k] || env[k]));
  if (missing.length) {
    console.error(
      `The real installer was not built: ${missing.join(', ')} missing in .env.\n` +
        'These app registration settings are needed for Google and OneDrive sign-in. See .env.example.',
    );
    process.exit(1);
  }
}

execSync('pnpm build', {
  stdio: 'inherit',
  env: { ...process.env, YOGYATHA_RELEASE: release ? '1' : '0' },
});

if (release) {
  // A person from the sample data. No built file of the real app may name them.
  const leaked = readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.js'))
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => readFileSync(f, 'utf8').includes('Karthik Raman'));
  if (leaked.length) {
    console.error(`The real installer was not built: sample data found in ${leaked.join(', ')}.`);
    process.exit(1);
  }
}

// The practice app has its own name and id, so Windows keeps it, and its records, apart from the real one.
const name = release ? 'Yogyatha Requirements' : 'Yogyatha Requirements Practice';
await build({
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  config: {
    extends: './electron-builder.yml',
    appId: release ? 'in.yogyatha.requirements' : 'in.yogyatha.requirements.practice',
    productName: name,
    extraMetadata: { productName: name },
    directories: { output: `release/${kind}` },
  },
});
