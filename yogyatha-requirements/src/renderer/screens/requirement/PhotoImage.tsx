import { useEffect, useState } from 'react';
import type { PhotoImageKind } from '../../../shared/photos';
import { strings } from '../../strings';
import styles from './Photos.module.css';

/** Small pictures are kept for the session so scrolling back to a form does not ask for them again. */
const thumbs = new Map<string, string>();

interface PhotoImageProps {
  id: string;
  kind: PhotoImageKind;
  alt: string;
}

/**
 * One picture from the main process. While it loads (or when it cannot be had, for example offline and not yet on this
 * PC) a grey box of the same size stands in, as the design notes for the photos.
 */
export function PhotoImage({ id, kind, alt }: PhotoImageProps) {
  const key = `${kind}:${id}`;
  const [loaded, setLoaded] = useState<{ key: string; url?: string; problem?: string }>({ key: '' });

  useEffect(() => {
    if (kind === 'thumb' && thumbs.has(key)) return;
    let cancelled = false;
    void (async () => {
      const res = await window.api.photos.image(id, kind);
      if (cancelled) return;
      if (res.ok) {
        if (kind === 'thumb') thumbs.set(key, res.data.dataUrl);
        setLoaded({ key, url: res.data.dataUrl });
      } else setLoaded({ key, problem: res.code === 'OFFLINE' ? strings.photos.notOffline : res.message });
    })();
    return () => {
      cancelled = true;
    };
  }, [id, kind, key]);

  const url =
    (kind === 'thumb' ? thumbs.get(key) : undefined) ?? (loaded.key === key ? loaded.url : undefined);
  const problem = loaded.key === key ? loaded.problem : undefined;
  if (url) return <img className={styles.image} src={url} alt={alt} draggable={false} />;
  return (
    <div className={styles.placeholder} role="img" aria-label={problem ?? strings.photos.loading}>
      {problem && <span className="text-small">{problem}</span>}
    </div>
  );
}
