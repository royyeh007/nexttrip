import { useEffect, useRef, useState } from "react";
import { canEdit } from "../data";
import type { Day, Stop } from "../data";
import { editDayItems, findStop } from "../dayEdit";
import { legPhotoProblem, legPhotoUrl, stopPhotoMax, stopPhotos, sweepLegPhotos, uploadLegPhoto } from "../legNotes";
import { syncShared } from "../shared";
import { openImage } from "../md";
import { useTrip } from "../trip";
import { MenuIcon } from "./Logo";
import { t } from "../i18n";

/**
 * Pictures on a stop (tickets, QR codes): everyone sees them, tap to see one big. Whoever can edit this day adds and removes them;
 * each change is saved right away, on the stop as it is in the database now. A stop shared with other families changes in every copy.
 */
export function StopPhotos({ day, stop }: { day: Day; stop: Stop }) {
  const { member, current, reload } = useTrip();
  const [photos, setPhotos] = useState<string[]>(() => stopPhotos(stop));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editable = canEdit(day.fam, member);
  const max = stopPhotoMax(stop);
  useEffect(() => { setPhotos(stopPhotos(stop)); }, [stop]);
  if (!photos.length && !editable) return null;

  const write = async (change: (fresh: string[]) => string[] | null): Promise<boolean> => {
    if (!current) return false;
    let saved: string[] | null = null;
    const e = await editDayItems(current.id, day, (items) => {
      const idx = findStop(items, stop);
      if (idx < 0) return null;
      const next = change(stopPhotos(items[idx] as Stop));
      if (!next) return null;
      saved = next;
      return items.map((it, i) => { if (i !== idx) return it; const s = { ...(it as Stop) }; if (next.length) s.photos = next; else delete s.photos; return s; });
    });
    if (e || !saved) { setErr(e ?? t("這個地點已經被改掉了，重新打開再試")); return false; }
    setPhotos(saved);
    const warn = await syncShared(current.id, day, stop.sid, { photos: (saved as string[]).length ? saved : null });
    if (warn) setErr(warn);
    return true;
  };
  const add = async (files: FileList | null) => {
    const list = [...(files ?? [])];
    if (input.current) input.current.value = "";
    if (!list.length || !current || busy) return;
    setBusy(true); setErr(null);
    let have = photos.length;
    try {
      for (const f of list) {
        const problem = legPhotoProblem(f, have, max);
        if (problem) { setErr(problem); break; }
        const path = await uploadLegPhoto(current.id, f, "stop");
        // someone else may have filled the last places meanwhile: then this one is not kept
        const ok = await write((fresh) => (fresh.length >= max ? null : [...fresh, path]));
        if (!ok) { await sweepLegPhotos(current.id, [path]); break; }
        have++;
      }
    } catch (e) { setErr(t("圖片上傳失敗：{msg}", { msg: e instanceof Error ? e.message : String(e) })); }
    setBusy(false);
    reload();
  };
  const remove = async (path: string) => {
    if (busy || !current || !confirm(t("刪掉這張照片？"))) return;
    setBusy(true); setErr(null);
    const ok = await write((fresh) => fresh.filter((p) => p !== path));
    // editDayItems deletes the file when no day shows it any more; a shared stop's other copies were only just changed, so look again
    if (ok && stop.sid) await sweepLegPhotos(current.id, [path]);
    setBusy(false);
    reload();
  };
  return (
    <div className="sec stopphotos">
      <h4>{t("照片（{n}／{max}）", { n: photos.length, max })}</h4>
      <div className="pthumbs">
        {photos.map((path, i) => (
          <figure key={path}>
            <button type="button" className="pthumb" onClick={() => openImage(legPhotoUrl(path), t("{name}（{i}／{n}）", { name: stop.n, i: i + 1, n: photos.length }))} title={t("點一下放大")}>
              <img src={legPhotoUrl(path)} alt={t("{name} 的照片 {i}", { name: stop.n, i: i + 1 })} loading="lazy" decoding="async" />
            </button>
            {editable ? <button type="button" className="link danger" disabled={busy} onClick={() => remove(path)}>{t("刪除")}</button> : <figcaption>{i + 1}</figcaption>}
          </figure>
        ))}
        {editable && photos.length < max && (
          <label className={`pthumb add${busy ? " busy" : ""}`}>
            <MenuIcon name="image" size={24} />
            <span>{busy ? t("上傳中…") : t("加照片")}</span>
            <input ref={input} type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => add(e.target.files)} />
          </label>
        )}
      </div>
      {editable && <p className="note">{t("例如門票的 QR code。最多 {max} 張，會自動縮小；這個行程的每個人都看得到。", { max })}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
