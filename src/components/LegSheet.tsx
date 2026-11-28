import { useEffect, useRef, useState } from "react";
import { useTrip } from "../trip";
import { isLeg } from "../data";
import type { Day, Leg, Mode, Status, Stop } from "../data";
import { MODE } from "../maps";
import { editDayItems, findStop } from "../dayEdit";
import { LEG_NOTE_MAX, LEG_PHOTOS_MAX, legNote, legPhotoProblem, legPhotoUrl, legPhotos, sweepLegPhotos, uploadLegPhoto, withLegExtra } from "../legNotes";
import { openImage } from "../md";
import { MenuIcon } from "./Logo";
import { t, wk } from "../i18n";

const STATUS: { v: Status | ""; l: string }[] = [{ v: "", l: t("不用訂") }, { v: "ok", l: t("已訂") }, { v: "todo", l: t("要訂") }, { v: "tbd", l: t("待定") }];

/**
 * 直接改兩站之間的交通：點交通那一段就打開（`leg` 有值），或點「＋ 加交通」（`leg` 是 null，加在 `next` 這一站前面）。
 * 原本只能繞去點後面那一站 → 編輯 → 捲到表單最下面，而且「已訂／要訂」改不了。
 */
export function LegSheet({ day, leg, next, onClose }: { day: Day; leg: Leg | null; next: Stop; onClose: () => void }) {
  const { current, reload } = useTrip();
  const [mode, setMode] = useState<Mode>(leg?.leg ?? "walk");
  const [txt, setTxt] = useState(leg?.txt ?? "");
  const [st, setSt] = useState<Status | "">(leg?.st ?? "");
  const [note, setNote] = useState(leg ? legNote(leg) : "");
  const [photos, setPhotos] = useState<string[]>(leg ? legPhotos(leg) : []);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** Pictures uploaded while this sheet is open; the ones that never get saved are deleted when it closes. */
  const fresh = useRef<string[]>([]);
  const kept = useRef<string[] | null>(null);
  useEffect(() => () => {
    const drop = fresh.current.filter((p) => !kept.current?.includes(p));
    if (drop.length && current) void sweepLegPhotos(current.id, drop);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const addPhotos = async (files: FileList | null) => {
    const list = [...(files ?? [])];
    if (input.current) input.current.value = "";
    if (!list.length || !current) return;
    setUploading(true); setErr(null);
    let have = photos.length;
    try {
      for (const f of list) {
        const problem = legPhotoProblem(f, have);
        if (problem) { setErr(problem); break; }
        const path = await uploadLegPhoto(current.id, f);
        fresh.current.push(path);
        setPhotos((p) => [...p, path]);
        have++;
      }
    } catch (e) { setErr(t("圖片上傳失敗：{msg}", { msg: e instanceof Error ? e.message : String(e) })); } finally { setUploading(false); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Where this leg is in the day as it is now (someone may have changed the day since the page loaded). */
  const locate = (items: Day["items"]) => (leg ? items.findIndex((it) => isLeg(it) && it.leg === leg.leg && it.txt === leg.txt) : -1);
  const write = async (change: "save" | "remove") => {
    if (!current || busy || uploading) return;
    if (change === "save" && !txt.trim()) { setErr(t("寫一下怎麼去，例如「計程車約 10 分鐘」")); return; }
    setBusy(true); setErr(null);
    const e = await editDayItems(current.id, day, (items) => {
      const out = [...items];
      if (leg) {
        const i = locate(items);
        if (i < 0) return null;
        if (change === "remove") out.splice(i, 1);
        else { const nextLeg: Leg = { leg: mode, txt: txt.trim() }; if (st) nextLeg.st = st; out[i] = withLegExtra(nextLeg, note, photos); }
      } else {
        const i = findStop(items, next);
        if (i < 0) return null;
        const added: Leg = { leg: mode, txt: txt.trim() }; if (st) added.st = st;
        out.splice(i, 0, withLegExtra(added, note, photos));
      }
      return out;
    });
    setBusy(false);
    if (e) { setErr(e === t("這個地點已經被改掉了，重新打開再試") ? t("這一天剛剛被改過，關掉再試一次") : e); return; }
    kept.current = change === "save" ? photos : [];
    await reload();
    onClose();
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="sheet" role="dialog" aria-modal="true" aria-labelledby="leg-title">
        <header>
          <div className="hd">
            <div className="st">{t("{d}（{w}）・到「{name}」", { d: day.d, w: wk(day.w), name: next.n.length > 14 ? next.n.slice(0, 14) + "…" : next.n })}</div>
            <h3 id="leg-title">{leg ? t("改交通") : t("加交通")}</h3>
          </div>
          <button className="x" type="button" aria-label={t("關閉")} onClick={onClose}>×</button>
        </header>
        <div className="body">
          <div className="sec editor">
            <div className="formgrid">
              <label>{t("怎麼去")}
                <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  {(Object.keys(MODE) as Mode[]).map((m) => <option key={m} value={m}>{MODE[m].label}</option>)}
                </select>
              </label>
              <label>{t("要不要訂票")}
                <select value={st} onChange={(e) => setSt(e.target.value as Status | "")}>{STATUS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
              </label>
            </div>
            <label className="full">{t("說明")}<input value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={t("例：丸ノ内線 新宿 → 銀座，約 17 分")} autoFocus onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) write("save"); }} /></label>
            {mode === "flight" && <p className="note">{t("航班照「日航 JL96 9:00 → 羽田 T3 12:50」這樣寫，行程上會顯示成航班卡片並帶出即時狀態。")}</p>}
            <label className="full">{t("備註（取票代碼、月台、座位…）")}<textarea rows={Math.min(8, Math.max(2, note.split("\n").length))} maxLength={LEG_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("例：取票代碼 1234567890，搭車前先到售票機取票")} /></label>
            <div className="legphotoedit">
              <div className="lab">{t("照片（{n}／{max}）", { n: photos.length, max: LEG_PHOTOS_MAX })}</div>
              <div className="pthumbs">
                {photos.map((path, i) => (
                  <figure key={path}>
                    <button type="button" className="pthumb" onClick={() => openImage(legPhotoUrl(path), txt)} title={t("點一下放大")}>
                      <img src={legPhotoUrl(path)} alt={t("{name} 的照片 {i}", { name: txt || t("交通"), i: i + 1 })} loading="lazy" decoding="async" />
                    </button>
                    <button type="button" className="link danger" disabled={busy || uploading} onClick={() => setPhotos((p) => p.filter((x) => x !== path))}>{t("拿掉")}</button>
                  </figure>
                ))}
                {photos.length < LEG_PHOTOS_MAX && (
                  <label className={`pthumb add${uploading ? " busy" : ""}`}>
                    <MenuIcon name="image" size={24} />
                    <span>{uploading ? t("上傳中…") : t("加照片")}</span>
                    <input ref={input} type="file" accept="image/*" multiple hidden disabled={busy || uploading} onChange={(e) => addPhotos(e.target.files)} />
                  </label>
                )}
              </div>
              <p className="note">{t("例如車票的 QR code。最多 {max} 張，會自動縮小。備註和照片，這個行程的每個人都看得到；按「儲存」才會存。", { max: LEG_PHOTOS_MAX })}</p>
            </div>
            {err && <p className="err">{err}</p>}
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => write("save")} disabled={busy || uploading}>{busy ? t("儲存中…") : leg ? t("儲存") : t("加入#add")}</button>
              <button type="button" className="btn" onClick={onClose} disabled={busy}>{t("取消")}</button>
              {leg && <button type="button" className="btn danger" onClick={() => { if (confirm(t("拿掉這一段交通？"))) write("remove"); }} disabled={busy}>{t("拿掉這一段")}</button>}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
