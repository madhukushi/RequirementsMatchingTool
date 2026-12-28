import { useEffect, useState } from 'react';
import type { AiDownload, AiStatus } from '../../../shared/ask';
import { Button } from '../../components/Button';
import { ExternalLink, RefreshCw } from '../../components/icons';
import { strings } from '../../strings';
import styles from './FilesSyncScreen.module.css';

const t = strings.files.ai;

/** The free AI on this computer: is it ready, and the two steps to get it. No Figma design (docs/07 section N). */
export function AiCard({ isAdmin }: { isAdmin: boolean }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [download, setDownload] = useState<AiDownload>({ running: false, percent: null });
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void window.api.ask.status().then((res) => {
      if (!active) return;
      if (res.ok) {
        setStatus(res.data);
        setDownload(res.data.download);
      } else setError(res.message);
    });
    const stop = window.api.ask.onDownload((d) => {
      if (active) setDownload(d);
    });
    return () => {
      active = false;
      stop();
    };
  }, []);

  async function check() {
    setChecking(true);
    setError(null);
    const res = await window.api.ask.status();
    setChecking(false);
    if (res.ok) setStatus(res.data);
    else setError(res.message);
  }

  async function getModel() {
    setError(null);
    setDownload({ running: true, percent: null });
    const res = await window.api.ask.download();
    setDownload({ running: false, percent: null });
    if (res.ok) setStatus(res.data);
    else setError(res.message);
  }

  return (
    <section className={styles.card} aria-labelledby="ai-title">
      <div className={styles.cardHead}>
        <div>
          <h2 id="ai-title" className="text-heading">
            {t.title}
          </h2>
          <p className={`${styles.help} text-small`}>{t.help}</p>
        </div>
        <Button variant="quiet" icon={RefreshCw} disabled={checking} onClick={() => void check()}>
          {t.check}
        </Button>
      </div>
      {!status && !error && <p role="status">{strings.app.loading}</p>}
      {status && (
        <p role="status" className={status.state === 'ready' ? styles.on : styles.off}>
          {download.running ? t.downloading(download.percent) : t.states[status.state]}
        </p>
      )}
      {status && status.state !== 'ready' && !isAdmin && <p className="text-small">{t.askAdmin}</p>}
      {status?.state === 'notRunning' && isAdmin && (
        <div>
          <Button variant="secondary" icon={ExternalLink} onClick={() => void window.api.ask.openSite()}>
            {t.getOllama}
          </Button>
        </div>
      )}
      {status?.state === 'noModel' && isAdmin && (
        <div>
          <Button variant="secondary" disabled={download.running} onClick={() => void getModel()}>
            {t.getModel}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}
