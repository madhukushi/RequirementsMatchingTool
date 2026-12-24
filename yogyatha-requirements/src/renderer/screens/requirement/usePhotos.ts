import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  maxPhotoBytes,
  maxPhotosPerRecord,
  type AddPhotosResult,
  type PhotoStatus,
  type PhotoView,
} from '../../../shared/photos';
import type { DroppedFile } from '../../../shared/ipc';
import { strings } from '../../strings';

/** A picture added to a form that is not shared yet. Its file waits on this PC, and the draft remembers the id. */
export interface StagedPhoto {
  id: string;
  caption: string;
}

export interface PhotoItem {
  id: string;
  caption: string;
  status: PhotoStatus;
  error?: string;
  staged: boolean;
}

interface Args {
  /** The shared record, when there is one. Otherwise the pictures are held with the draft. */
  requirementId?: string;
  pending: StagedPhoto[];
  setPending: Dispatch<SetStateAction<StagedPhoto[]>>;
}

/** How often the list is read again while a photo is still on its way to the shared folder. */
const watchMs = 3000;

/**
 * The photos of one requirement: the list, and everything that changes it. A saved record uses the main process
 * for each change. A record that is not shared yet keeps its pictures in `pending`, which is saved with the draft.
 */
export function usePhotos({ requirementId, pending, setPending }: Args) {
  const [saved, setSaved] = useState<PhotoView[]>([]);
  const [message, setMessage] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!requirementId) return;
    const res = await window.api.photos.list(requirementId);
    if (!alive.current) return;
    if (res.ok) setSaved(res.data);
    else setMessage(strings.photos.listFailed);
  }, [requirementId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!requirementId) return;
      const res = await window.api.photos.list(requirementId);
      if (cancelled) return;
      if (res.ok) setSaved(res.data);
      else setMessage(strings.photos.listFailed);
    })();
    return () => {
      cancelled = true;
    };
  }, [requirementId]);

  const items: PhotoItem[] = useMemo(
    () =>
      requirementId
        ? saved.map((p) => ({
            id: p.id,
            caption: p.caption,
            status: p.status,
            ...(p.error ? { error: p.error } : {}),
            staged: false,
          }))
        : pending.map((p) => ({ id: p.id, caption: p.caption, status: 'ready' as const, staged: true })),
    [requirementId, saved, pending],
  );

  // While something is still uploading, look again every few seconds so "Waiting to upload" turns into nothing.
  const unfinished = items.some((p) => p.status !== 'ready');
  useEffect(() => {
    if (!unfinished || !requirementId) return;
    const timer = setInterval(() => void reload(), watchMs);
    return () => clearInterval(timer);
  }, [unfinished, requirementId, reload]);

  const room = maxPhotosPerRecord - items.length;

  const apply = useCallback(
    (result: AddPhotosResult | null, replacing?: string) => {
      if (!result) return;
      if (result.skipped.length > 0) setMessage(strings.photos.skipped(result.skipped));
      else setMessage('');
      if (!requirementId && result.added.length > 0) {
        const added = result.added.map((a) => ({ id: a.id, caption: a.caption }));
        setPending((list) => {
          if (!replacing) return [...list, ...added];
          const at = list.findIndex((p) => p.id === replacing);
          const swap = added[0];
          if (at < 0 || !swap) return list;
          const next = [...list];
          next[at] = { id: swap.id, caption: list[at]?.caption ?? swap.caption };
          return next;
        });
        if (replacing) void window.api.photos.discardStaged([replacing]);
      }
      if (requirementId) void reload();
    },
    [requirementId, setPending, reload],
  );

  /** Runs a call to the main process. Returns what it gave (in a box, since that can be null), or null after showing why it failed. */
  const guard = useCallback(
    async <T>(
      work: () => Promise<{ ok: true; data: T } | { ok: false; message: string }>,
    ): Promise<{ value: T } | null> => {
      setBusy(true);
      try {
        const res = await work();
        if (!res.ok) {
          setMessage(res.message);
          return null;
        }
        return { value: res.data };
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [],
  );

  const choose = useCallback(async () => {
    if (room <= 0) return setMessage(strings.photos.maxReached);
    const res = await guard(() =>
      requirementId ? window.api.photos.choose(requirementId) : window.api.photos.chooseStaged(room),
    );
    apply(res?.value ?? null);
  }, [room, requirementId, guard, apply]);

  const drop = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      if (room <= 0) return setMessage(strings.photos.maxReached);
      const sent: DroppedFile[] = [];
      const tooBig: { name: string; reason: string }[] = [];
      for (const f of files.slice(0, maxPhotosPerRecord)) {
        if (f.size > maxPhotoBytes) tooBig.push({ name: f.name, reason: 'This photo is larger than 10 MB.' });
        else sent.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
      }
      const res =
        sent.length > 0
          ? await guard(() =>
              requirementId
                ? window.api.photos.addDropped(requirementId, sent)
                : window.api.photos.stageDropped(sent, room),
            )
          : { value: { added: [], skipped: [] } };
      if (!res) return;
      apply({ added: res.value.added, skipped: [...tooBig, ...res.value.skipped] });
    },
    [room, requirementId, guard, apply],
  );

  const setCaption = useCallback(
    async (id: string, caption: string) => {
      if (!requirementId) {
        setPending((list) => list.map((p) => (p.id === id ? { ...p, caption } : p)));
        return true;
      }
      const res = await guard(() => window.api.photos.update({ id, caption }));
      if (res) void reload();
      return !!res;
    },
    [requirementId, setPending, guard, reload],
  );

  const remove = useCallback(
    async (id: string) => {
      if (!requirementId) {
        setPending((list) => list.filter((p) => p.id !== id));
        void window.api.photos.discardStaged([id]);
        return;
      }
      const res = await guard(() => window.api.photos.remove(id));
      if (res !== null) void reload();
    },
    [requirementId, setPending, guard, reload],
  );

  const replaceWithDialog = useCallback(
    async (id: string) => {
      if (!requirementId) {
        const res = await guard(() => window.api.photos.chooseStaged(1));
        apply(res?.value ?? null, id);
        return;
      }
      const res = await guard(() => window.api.photos.chooseReplacement(id));
      if (res?.value) apply({ added: [res.value.photo], skipped: res.value.skipped });
    },
    [requirementId, guard, apply],
  );

  const replaceWithFile = useCallback(
    async (id: string, file: File) => {
      if (file.size > maxPhotoBytes)
        return setMessage(
          strings.photos.skipped([{ name: file.name, reason: 'This photo is larger than 10 MB.' }]),
        );
      const data: DroppedFile = { name: file.name, data: new Uint8Array(await file.arrayBuffer()) };
      if (!requirementId) {
        const staged = await guard(() => window.api.photos.stageDropped([data], 1));
        apply(staged?.value ?? null, id);
        return;
      }
      const res = await guard(() => window.api.photos.replaceDropped(id, data));
      if (res) apply({ added: [res.value.photo], skipped: res.value.skipped });
    },
    [requirementId, guard, apply],
  );

  const reorder = useCallback(
    async (order: string[]) => {
      if (!requirementId) {
        setPending((list) =>
          order.map((id) => list.find((p) => p.id === id)).filter((p): p is StagedPhoto => !!p),
        );
        return;
      }
      setSaved((list) => order.map((id) => list.find((p) => p.id === id)).filter((p): p is PhotoView => !!p));
      const res = await guard(() => window.api.photos.reorder({ requirementId, order }));
      if (res) setSaved(res.value);
      else void reload();
    },
    [requirementId, setPending, guard, reload],
  );

  const retry = useCallback(async () => {
    await guard(() => window.api.photos.retry());
    setTimeout(() => void reload(), 1200);
  }, [guard, reload]);

  return {
    items,
    message,
    clearMessage: () => setMessage(''),
    busy,
    room,
    choose,
    drop,
    setCaption,
    remove,
    replaceWithDialog,
    replaceWithFile,
    reorder,
    retry,
  };
}

export type PhotosControl = ReturnType<typeof usePhotos>;
