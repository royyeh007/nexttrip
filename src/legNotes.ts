// 交通那一段的備註和照片（車票的取票代碼、QR code、乘車位置…）。
// 照片存在 info-images bucket 的 <trip_id>/ 底下（跟「其他資訊」的圖同一個地方），leg.photos 記的是 bucket 裡的路徑。
// 圖片網址是公開的（檔名是亂數），所以拿掉的照片要真的刪掉。
import { isLeg } from "./data";
import type { Item, Leg, Stop } from "./data";
import { IMAGE_BUCKET, removeImages, shrink } from "./images";
import { supabase } from "./supabase";
import { t } from "./i18n";

export const LEG_NOTE_MAX = 1000;
export const LEG_PHOTOS_MAX = 3;
/** A stop marked as a special case (`photoMax`) can hold more, but never more than this. */
export const STOP_PHOTOS_HARD_MAX = 20;
const PHOTO_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{6,60}\.(jpg|png|webp)$/;

/** Only our own uploads (a plain file in a trip's folder): what is in the row could have been written by anything. */
export const legPhotos = (leg: Pick<Leg, "photos">): string[] => (Array.isArray(leg.photos) ? leg.photos.filter((p) => typeof p === "string" && PHOTO_PATH.test(p)).slice(0, LEG_PHOTOS_MAX) : []);
/** How many pictures this stop may hold: 3, unless it was marked as a special case. */
export const stopPhotoMax = (stop: Pick<Stop, "photoMax">): number => (typeof stop.photoMax === "number" && Number.isInteger(stop.photoMax) && stop.photoMax > LEG_PHOTOS_MAX ? Math.min(stop.photoMax, STOP_PHOTOS_HARD_MAX) : LEG_PHOTOS_MAX);
export const stopPhotos = (stop: Pick<Stop, "photos" | "photoMax">): string[] => (Array.isArray(stop.photos) ? stop.photos.filter((p) => typeof p === "string" && PHOTO_PATH.test(p)).slice(0, stopPhotoMax(stop)) : []);
export const legNote = (leg: Pick<Leg, "note">): string => (typeof leg.note === "string" ? leg.note.trim() : "");
export const hasLegExtra = (leg: Leg) => !!legNote(leg) || legPhotos(leg).length > 0;

/** A leg with this note and these photos (empty ones leave no key behind). */
export function withLegExtra(leg: Leg, note: string, photos: string[]): Leg {
  const out: Leg = { ...leg };
  const n = note.trim().slice(0, LEG_NOTE_MAX);
  if (n) out.note = n; else delete out.note;
  const p = photos.slice(0, LEG_PHOTOS_MAX);
  if (p.length) out.photos = p; else delete out.photos;
  return out;
}

/** Every picture these items show (on transport legs and on stops). */
export const legPhotosIn = (items: Item[]): string[] => [...new Set(items.flatMap((it) => (isLeg(it) ? legPhotos(it) : stopPhotos(it))))];

/**
 * The AI hands back a whole day without notes or photos (it never sees a way to write them): put them back on the legs that are still there.
 * A leg is "the same" when its text is unchanged, or when it still leads into the same stop by the same kind of transport.
 */
export function keepLegExtras(next: Item[], before: Item[] | undefined): Item[] {
  if (!before?.some((it) => isLeg(it) && hasLegExtra(it))) return next;
  const intoOf = (items: Item[], i: number) => { const s = items.slice(i + 1).find((x) => !isLeg(x)); return s && !isLeg(s) ? s.n : null; };
  const old = before.map((it, i) => (isLeg(it) && hasLegExtra(it) ? { leg: it, into: intoOf(before, i), used: false } : null)).filter((x): x is { leg: Leg; into: string | null; used: boolean } => !!x);
  return next.map((it, i) => {
    if (!isLeg(it) || hasLegExtra(it)) return it;
    const into = intoOf(next, i);
    const m = old.find((o) => !o.used && o.leg.leg === it.leg && o.leg.txt === it.txt) ?? old.find((o) => !o.used && o.leg.leg === it.leg && o.into !== null && o.into === into);
    if (!m) return it;
    m.used = true;
    return withLegExtra(it, legNote(m.leg), legPhotos(m.leg));
  });
}

export const legPhotoUrl = (path: string) => supabase?.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl ?? "";

export function legPhotoProblem(f: { name: string; type: string; size: number }, have: number, max = LEG_PHOTOS_MAX): string | null {
  if (have >= max) return t("最多 {n} 張照片，先刪掉一張再加", { n: max });
  const ext = f.name.includes(".") ? f.name.split(".").pop()!.toLowerCase() : "";
  if (ext === "heic" || ext === "heif" || /heic|heif/i.test(f.type)) return t("iPhone 的 HEIC 照片不支援。請改傳截圖，或在相機設定選「最相容」再拍一次");
  if (!f.type.startsWith("image/")) return t("只能放照片（JPG、PNG、WebP）");
  if (f.size > 25 * 1024 * 1024) return t("照片太大（原檔上限 25 MB）");
  return null;
}

const rand = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return [...a].map((b) => b.toString(16).padStart(2, "0")).join(""); };

/** Shrink and upload one picture into the trip's folder; returns its path in the bucket. */
export async function uploadLegPhoto(tripId: string, file: File, prefix: "leg" | "stop" = "leg"): Promise<string> {
  if (!supabase) throw new Error(t("Supabase 還沒設定"));
  let blob = await shrink(file, 1600);
  if (blob.size > 2 * 1024 * 1024) blob = await shrink(file, 1100);
  if (blob.size > 2 * 1024 * 1024) throw new Error(t("照片縮小後還是超過 2 MB，換一張小一點的"));
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type)) throw new Error(t("只能放照片（JPG、PNG、WebP）"));
  const path = `${tripId}/${prefix}${rand()}.${ext}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (error) throw new Error(/mime|type/i.test(error.message) ? t("這種圖片格式不支援，請用 JPG 或 PNG") : error.message);
  return path;
}

/**
 * Delete from storage the leg photos that no day of this trip shows any more (a forked day shares its photos with the day it was copied from,
 * so "gone from this row" is not enough). Only files in this trip's own folder. Best effort.
 */
export async function sweepLegPhotos(tripId: string, gone: string[]) {
  const mine = gone.filter((p) => PHOTO_PATH.test(p) && p.startsWith(`${tripId}/`));
  if (!supabase || !mine.length) return;
  try {
    const { data, error } = await supabase.from("days").select("items").eq("trip_id", tripId);
    if (error || !data) return;
    const used = new Set(data.flatMap((r) => legPhotosIn((r.items ?? []) as Item[])));
    await removeImages(mine.filter((p) => !used.has(p)));
  } catch { /* ignore */ }
}
