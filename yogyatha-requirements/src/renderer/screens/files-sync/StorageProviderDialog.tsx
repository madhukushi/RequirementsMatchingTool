import { useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { strings } from '../../strings';

export type StorageProvider = 'googleDrive' | 'oneDrive';

interface Props {
  provider: StorageProvider | null;
  onClose: () => void;
}

export function StorageProviderDialog({ provider, onClose }: Props) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = strings.files.providerSetup;

  async function connect() {
    if (!provider) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        provider === 'googleDrive'
          ? await window.api.connection.useGoogleDrive({ folderLink: link.trim() || undefined })
          : await window.api.connection.useOneDrive({ workbookLink: link.trim() || undefined });
      if (result.ok) onClose();
      else setError(result.message || t.failed);
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  const isGoogleDrive = provider === 'googleDrive';
  return (
    <Dialog
      open={provider !== null}
      title={isGoogleDrive ? t.driveTitle : t.oneDriveTitle}
      onClose={onClose}
      closeLabel={strings.common.close}
      actions={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {strings.common.cancel}
          </Button>
          <Button disabled={busy} onClick={() => void connect()}>
            {busy ? t.connecting : t.connect}
          </Button>
        </>
      }
    >
      <p>{isGoogleDrive ? t.driveBody : t.oneDriveBody}</p>
      <p className="text-small">{t.noMigration}</p>
      <label htmlFor="shared-store-link" className="text-small-strong">
        {isGoogleDrive ? t.folderLabel : t.workbookLabel}
      </label>
      <Field
        id="shared-store-link"
        label={isGoogleDrive ? t.folderLabel : t.workbookLabel}
        value={link}
        placeholder={isGoogleDrive ? t.folderPlaceholder : t.workbookPlaceholder}
        autoComplete="off"
        onChange={(event) => setLink(event.target.value)}
      />
      <p className="text-small">{t.emptyLinkHelp}</p>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
