// 上傳的圖（「其他資訊」頁的圖、交通和地點的照片）要登入、而且是那個行程的成員才讀得到：
// bucket 不公開，圖是帶著登入身分下載的，不是一個誰拿到都能開的網址。
// 下載過的留一份在這支手機上（沒訊號時票券的 QR code 還打得開），登出時清掉。
import { useEffect, useState } from "react";
import { IMAGE_BUCKET } from "./images";
import { supabase } from "./supabase";

/** Also listed in public/sw.js, which deletes every cache it does not know when it updates. */
const CACHE = "photos-v1";
const keyOf = (path: string) => `${location.origin}/__photo/${IMAGE_BUCKET}/${path}`;
/** path → an address this page can show (a blob held in memory) */
const urls = new Map<string, string>();
const loading = new Map<string, Promise<string>>();
const saved = async (): Promise<Cache | null> => { try { return typeof caches === "undefined" ? null : await caches.open(CACHE); } catch { return null; } };

/** The picture at this bucket path, as an address an <img> can show. Rejects when it is neither saved on this device nor downloadable now. */
export function loadPhoto(path: string): Promise<string> {
  const have = urls.get(path);
  if (have) return Promise.resolve(have);
  const running = loading.get(path);
  if (running) return running;
  const p = (async () => {
    const store = await saved();
    let blob: Blob | null = null;
    try { const hit = await store?.match(keyOf(path)); if (hit) blob = await hit.blob(); } catch { /* not saved: download */ }
    if (!blob) {
      if (!supabase) throw new Error("Supabase 還沒設定");
      const { data, error } = await supabase.storage.from(IMAGE_BUCKET).download(path);
      if (error || !data) throw new Error(error?.message ?? "download failed");
      blob = data;
      try { await store?.put(keyOf(path), new Response(blob, { headers: { "content-type": blob.type || "image/jpeg" } })); } catch { /* storage full or blocked: still shown this time */ }
    }
    const url = URL.createObjectURL(blob);
    urls.set(path, url);
    return url;
  })();
  loading.set(path, p);
  const done = () => { loading.delete(path); };
  p.then(done, done);
  return p;
}

/** For an <img>: "" until the picture is there (and it stays "" when it cannot be read). `when` false = do not fetch yet (off screen). */
export function usePhoto(path: string, when = true): string {
  const [got, setGot] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!when || urls.has(path)) return;
    let live = true;
    loadPhoto(path).then((url) => { if (live) setGot({ path, url }); }, () => { /* placeholder stays */ });
    return () => { live = false; };
  }, [path, when]);
  return urls.get(path) ?? (got?.path === path ? got.url : "");
}

/** Fetch these in the background so they open without signal later (tickets at a gate in the mountains). One at a time, failures skipped. */
export function prefetchPhotos(paths: string[]) {
  void (async () => { for (const p of paths) { try { await loadPhoto(p); } catch { /* next visit */ } } })();
}

/** These files were deleted: drop the copies kept on this device. */
export function dropPhotos(paths: string[]) {
  for (const p of paths) { const u = urls.get(p); if (u) { URL.revokeObjectURL(u); urls.delete(p); } }
  void saved().then((store) => { for (const p of paths) void store?.delete(keyOf(p)); });
}

/** Sign-out: no picture of this person's trips stays on a shared phone. */
export function forgetPhotos() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  try { if (typeof caches !== "undefined") void caches.delete(CACHE).catch(() => { /* blocked */ }); } catch { /* blocked */ }
}
