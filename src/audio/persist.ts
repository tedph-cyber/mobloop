import { del, get, set } from 'idb-keyval';

const META_KEY = 'mobloop:meta:v1';
const BLOB_KEY = 'mobloop:blob:v1';
const LIBRARY_KEY = 'mobloop:library:v2';
const itemMetaKey = (id: string) => `mobloop:item:${id}:meta`;
const itemBlobKey = (id: string) => `mobloop:item:${id}:blob`;

export interface StoredMeta {
  fileName: string;
  sourceBpm: number;
  detectedBpm: number;
  targetBpm: number;
  beatsPerBar: number;
  gridOffset: number;
  crossfadeMs: number;
  region: { start: number; end: number };
  savedAt: number;
}

export interface StoredProject extends StoredMeta {
  blob: Blob;
}

/** Everything the library list needs, without loading the audio. */
export interface LibraryEntry {
  id: string;
  name: string;
  savedAt: number;
  bars: number;
  sourceBpm: number;
  targetBpm: number;
  loopDuration: number;
  region: { start: number; end: number };
  /** normalised 0..1 peak per bucket, drawn as the row thumbnail */
  peaks?: number[];
}

/** The audio is written once per file; the settings are rewritten on edits. */
export async function saveBlob(blob: Blob): Promise<void> {
  try {
    await set(BLOB_KEY, blob);
  } catch {
    /* storage full or private mode: not fatal */
  }
}

export async function saveMeta(meta: StoredMeta): Promise<void> {
  try {
    await set(META_KEY, meta);
  } catch {
    /* ignore */
  }
}

export async function loadProject(): Promise<StoredProject | null> {
  try {
    const meta = await get<StoredMeta>(META_KEY);
    if (!meta) return null;
    const blob = await get<Blob>(BLOB_KEY);
    if (!blob) return null;
    return { ...meta, blob };
  } catch {
    return null;
  }
}

export async function clearProject(): Promise<void> {
  try {
    await del(META_KEY);
    await del(BLOB_KEY);
  } catch {
    /* ignore */
  }
}

/* ------------------------------ library ------------------------------ */

export async function listLibrary(): Promise<LibraryEntry[]> {
  try {
    return (await get<LibraryEntry[]>(LIBRARY_KEY)) ?? [];
  } catch {
    return [];
  }
}

/** Returns false when the browser refuses to store the audio (quota, private mode). */
export async function saveLibraryItem(
  entry: LibraryEntry,
  meta: StoredMeta,
  blob: Blob,
): Promise<boolean> {
  try {
    await set(itemMetaKey(entry.id), meta);
    await set(itemBlobKey(entry.id), blob);
    const index = await listLibrary();
    await set(LIBRARY_KEY, [entry, ...index.filter((item) => item.id !== entry.id)]);
    return true;
  } catch {
    // roll back a partial write so the index never points at missing audio
    await del(itemMetaKey(entry.id)).catch(() => undefined);
    await del(itemBlobKey(entry.id)).catch(() => undefined);
    return false;
  }
}

export async function readLibraryItem(
  id: string,
): Promise<{ meta: StoredMeta; blob: Blob } | null> {
  try {
    const meta = await get<StoredMeta>(itemMetaKey(id));
    const blob = await get<Blob>(itemBlobKey(id));
    if (!meta || !blob) return null;
    return { meta, blob };
  } catch {
    return null;
  }
}

export async function removeLibraryItem(id: string): Promise<void> {
  try {
    await del(itemMetaKey(id));
    await del(itemBlobKey(id));
    const index = await listLibrary();
    await set(LIBRARY_KEY, index.filter((item) => item.id !== id));
  } catch {
    /* ignore */
  }
}
