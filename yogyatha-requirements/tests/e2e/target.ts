/** What a test starts: the built app, or the packaged one when YOGYATHA_E2E_EXE names its .exe. */
export const target = process.env['YOGYATHA_E2E_EXE']
  ? { executablePath: process.env['YOGYATHA_E2E_EXE'] }
  : { args: ['.'] };
