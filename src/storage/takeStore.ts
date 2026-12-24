import type { Recording } from '../audio/recorder';

export interface TakeInfo {
  id: string;
  name: string;
  createdAt: number;
  seconds: number;
}

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('omnivox', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('takes', { keyPath: 'id' });
      request.result.createObjectStore('audio');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listTakes(): Promise<TakeInfo[]> {
  const db = await open();
  const takes = await result<TakeInfo[]>(db.transaction('takes').objectStore('takes').getAll());
  return takes.sort((a, b) => b.createdAt - a.createdAt);
}

/** Uses add(), which refuses to overwrite: an original take is written once. */
export async function saveTake(info: TakeInfo, recording: Recording): Promise<void> {
  const tx = (await open()).transaction(['takes', 'audio'], 'readwrite');
  tx.objectStore('takes').add(info);
  tx.objectStore('audio').add(recording, info.id);
  await done(tx);
}

export async function loadAudio(id: string): Promise<Recording> {
  const db = await open();
  const recording = await result<Recording | undefined>(db.transaction('audio').objectStore('audio').get(id));
  if (!recording) throw new Error('This recording is no longer on the device.');
  return recording;
}

export async function deleteTake(id: string): Promise<void> {
  const tx = (await open()).transaction(['takes', 'audio'], 'readwrite');
  tx.objectStore('takes').delete(id);
  tx.objectStore('audio').delete(id);
  await done(tx);
}
