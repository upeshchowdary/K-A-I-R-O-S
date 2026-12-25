"use client";
/** Photos of bills, kept on this phone only. A large photo is made smaller first, so a season of bills stays light. */
const NAME = "kairos-bills", BOX = "bills";
export const MAX_FILE = 12 * 1024 * 1024;
export const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

const open = () => new Promise<IDBDatabase>((yes, no) => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(BOX); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
async function box<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((yes, no) => { const t = db.transaction(BOX, mode), r = run(t.objectStore(BOX)); t.oncomplete = () => yes(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); } finally { db.close(); }
}
async function smaller(file: Blob): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const picture = await createImageBitmap(file), by = Math.min(1, 1600 / Math.max(picture.width, picture.height));
    const c = document.createElement("canvas");
    c.width = Math.round(picture.width * by); c.height = Math.round(picture.height * by);
    c.getContext("2d")!.drawImage(picture, 0, 0, c.width, c.height);
    picture.close();
    return await new Promise<Blob>((yes) => c.toBlob((b) => yes(b && b.size < file.size ? b : file), "image/jpeg", 0.82));
  } catch { return file; }
}
export const keepBill = async (id: string, file: Blob) => { await box("readwrite", (b) => b.put(file, id)); };
export const readBill = (id: string) => box<Blob | undefined>("readonly", (b) => b.get(id)).catch(() => undefined);
export const dropBill = (id: string) => box("readwrite", (b) => b.delete(id)).catch(() => undefined);
export { smaller };
