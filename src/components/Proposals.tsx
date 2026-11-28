/* eslint-disable react-refresh/only-export-components -- this file deliberately pairs the proposal UI with the apply logic it needs */
import { MenuIcon } from "./Logo";
import { useState } from "react";
import { dateOf, isLeg, labelOf as labelIn } from "../data";
import type { Day, Family, Proposal, Stop, Upload as UploadRow } from "../data";
import { invoke, supabase } from "../supabase";
import { useTrip } from "../trip";
import { fillTripDays } from "../days";
import { whereDay } from "../dayEdit";
import { keepLegExtras } from "../legNotes";
import { t, tr, wk } from "../i18n";

export const STATUS: Record<UploadRow["status"], string> = { pending: t("等你確認"), approved: t("已更新"), rejected: t("已取消"), failed: t("解析失敗") };

/** Compact read-only rendering of a proposal. */
export function ProposalDays({ p }: { p: Proposal }) {
  const { labelOf } = useTrip();
  return (
    <div className="preview">
      {p.summary && <p><b>{p.summary}</b></p>}
      {p.flights.length > 0 && <p>{t("航班：{flights}", { flights: p.flights.join("／") })}</p>}
      {p.joins.map((j, i) => <p key={i}>{j.from ? t("{date}：跟{family}一起（{from} 起）", { date: dateOf(j.date_id).d, family: labelOf(j.with), from: j.from }) : t("{date}：跟{family}一起", { date: dateOf(j.date_id).d, family: labelOf(j.with) })}</p>)}
      {p.days.map((day) => (
        <details key={day.id + day.scope} open={p.days.length <= 2}>
          <summary>{t("{d}（{w}）", { d: day.d, w: wk(day.w) })}・{day.scope === "shared" ? t("大家一起") : labelOf(p.family_id)} ・ {day.title}{day.hotel && ` ・ ${t("住 {hotel}", { hotel: day.hotel })}`}</summary>
          <ul>
            {day.items.map((it, i) => isLeg(it)
              ? <li key={i} className="pl">→ {it.txt}</li>
              : <li key={i}><b>{it.t}</b> {it.n}{it.st && ` [${it.st}]`}{it.book?.length ? `：${it.book.join("；")}` : ""}</li>)}
          </ul>
        </details>
      ))}
      {p.notes.length > 0 && <ul className="notes">{p.notes.map((n, i) => <li key={i}><MenuIcon name="warn" size={14} />{n}</li>)}</ul>}
    </div>
  );
}

/** Write a confirmed proposal into the live itinerary of one trip (RLS limits members to their own family's days and shared days). */
export async function applyProposal(id: string, p: Proposal, tripId: string, days: Day[], families: Family[], reviewedBy: string) {
  if (!supabase) throw new Error(t("Supabase 還沒設定"));
  const now = new Date().toISOString();
  for (const day of p.days) {
    const fam = day.scope === "shared" ? null : [p.family_id];
    // If this family currently shares a joint version of the day with other families (e.g. fam ["wang","chen"]),
    // take the family out of that row first so the new version does not leave two competing rows behind.
    if (fam) {
      const joint = days.find((d) => d.id === day.id && d.fam && d.fam.length > 1 && d.fam.includes(p.family_id));
      if (joint?.fam) {
        const rest = joint.fam.filter((f) => f !== p.family_id);
        const { error: je } = await whereDay(supabase.from("days").update({ fam: rest, updated_at: now }), tripId, joint);
        if (je) throw new Error(je.message);
      }
    }
    // keep notes people wrote on stops that still exist (matched by name), and the map search string:
    // the chat doesn't see q (saves tokens) and leaves it empty for stops it kept, so take the old one
    const existing = days.find((d) => d.id === day.id && (fam ? d.fam?.includes(p.family_id) : !d.fam)) ?? days.find((d) => d.id === day.id);
    const mapped = day.items.map((it) => {
      if (isLeg(it)) return it;
      const prev = existing?.items.find((e): e is Stop => !isLeg(e) && e.n === it.n);
      // a stop shared with other families: the AI only decides where it sits in our day; its content stays exactly as it is,
      // otherwise our copy would stop matching the other families' (those are changed together, from the stop's own page)
      if (prev?.sid) return prev;
      const q = it.q || prev?.q || it.n;
      const keep = { q, ...(prev?.ll ? { ll: prev.ll } : {}), ...(prev?.ref ? { ref: prev.ref } : {}), ...(prev?.memo?.length ? { memo: prev.memo } : {}), ...(prev?.photos?.length ? { photos: prev.photos } : {}), ...(prev?.photoMax ? { photoMax: prev.photoMax } : {}), ...(prev?.people ? { people: prev.people } : {}), ...(prev?.par ? { par: prev.par } : {}) };
      return { ...it, ...keep };
    });
    // notes and pictures on the transport legs (ticket pickup code…): the AI's version has none, keep the ones already there
    const items = keepLegExtras(mapped, existing?.items);
    const { d, w } = dateOf(day.id);
    const { error } = await supabase.from("days").upsert(
      { trip_id: tripId, date_id: day.id, fam, d, w, city: day.city, title: day.title, hotel: day.hotel, items, updated_at: now },
      { onConflict: "trip_id,date_id,fam" },
    );
    if (error) throw new Error(error.message);
  }
  for (const j of p.joins) {
    const target = days.find((d) => d.id === j.date_id && d.fam?.includes(j.with)) ?? days.find((d) => d.id === j.date_id && !d.fam);
    if (!target || !target.fam) continue; // missing, or already a shared day
    if (!j.from) {
      // This same proposal also carries the family's own version of that date: that one wins, joining as well would leave two rows.
      if (p.days.some((d) => d.id === j.date_id && d.scope === "family")) continue;
      let joined = target.fam.includes(p.family_id);
      if (!joined) {
        const { data, error } = await whereDay(supabase.from("days").update({ fam: [...target.fam, p.family_id], updated_at: now }), tripId, target).select("id");
        if (error) throw new Error(error.message);
        // 0 rows = not allowed: only that family (or an admin) may add another family to its row. It used to look like
        // a success while nothing had happened.
        joined = !!data?.length;
      }
      const own = days.find((d) => d.id === j.date_id && d.fam?.length === 1 && d.fam[0] === p.family_id);
      if (joined) {
        // "We go with them all day" replaces the family's own version of that date. Left in place it would keep being the
        // one on screen (own beats joint), and deleting it later used to take the joint row with it.
        if (own) {
          const { error } = await whereDay(supabase.from("days").delete(), tripId, own);
          if (error) throw new Error(error.message);
        }
      } else {
        // Fallback that this person is allowed to do: their own version of the day, copied from the other family's
        // (it will not follow later changes over there; an admin, or that family, can make it a real joint day).
        const { error } = await supabase.from("days").upsert(
          { trip_id: tripId, date_id: j.date_id, fam: [p.family_id], d: target.d, w: target.w, city: target.city, title: t("和{family}一起：{title}", { family: labelIn(families, j.with), title: target.title }).slice(0, 80), hotel: target.hotel, items: target.items, updated_at: now },
          { onConflict: "trip_id,date_id,fam" },
        );
        if (error) throw new Error(error.message);
      }
    } else {
      const idx = target.items.findIndex((it) => !isLeg(it) && it.t === j.from);
      const items = idx >= 0 ? target.items.slice(idx) : target.items;
      const { error } = await supabase.from("days").upsert(
        { trip_id: tripId, date_id: j.date_id, fam: [p.family_id], d: target.d, w: target.w, city: target.city, title: t("{from} 起和{family}一起", { from: j.from, family: labelIn(families, j.with) }), hotel: target.hotel, items, updated_at: now },
        { onConflict: "trip_id,date_id,fam" },
      );
      if (error) throw new Error(error.message);
    }
  }
  if (p.flights.length > 0) {
    const { error } = await supabase.from("families").update({ flights: p.flights }).eq("trip_id", tripId).eq("id", p.family_id);
    if (error) throw new Error(error.message);
    invoke("flight-refresh", { trip_id: tripId, flights: p.flights }).catch(() => { /* best effort: the 15-minute schedule will pick it up */ });
  }
  const { error } = await supabase.from("uploads").update({ status: "approved", reviewed_at: now, reviewed_by: reviewedBy }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function cancelProposal(id: string, reviewedBy: string) {
  if (!supabase) return;
  const { error } = await supabase.from("uploads").update({ status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: reviewedBy }).eq("id", id);
  if (error) throw new Error(error.message);
}

/** A proposal with 確認更新 / 取消 buttons. `onDone` fires after either. */
export function ProposalCard({ id, proposal, meta, onDone }: { id: string; proposal: Proposal; meta?: string; onDone?: (status: "approved" | "rejected") => void }) {
  const { trip, current, member, reload, refreshMemberships } = useTrip();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"approved" | "rejected" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Days (or a requested extension) outside the trip's dates: admins can widen the trip while confirming
  const outside = current ? proposal.days.filter((d) => d.id < current.start_date || d.id > current.end_date).map((d) => d.id) : [];
  const wantStart = [proposal.extend_to?.start_date, ...outside].filter((x): x is string => !!x).sort()[0];
  const wantEnd = [proposal.extend_to?.end_date, ...outside].filter((x): x is string => !!x).sort().reverse()[0];
  const newStart = current && wantStart && wantStart < current.start_date ? wantStart : current?.start_date;
  const newEnd = current && wantEnd && wantEnd > current.end_date ? wantEnd : current?.end_date;
  const widens = !!current && (newStart !== current.start_date || newEnd !== current.end_date);
  const [extend, setExtend] = useState(true);
  const act = async (ok: boolean) => {
    if (!member || !current) return;
    setBusy(true); setErr(null);
    try {
      if (ok) {
        await applyProposal(id, proposal, current.id, trip.days, trip.families, member.user_id);
        if (widens && extend && member.role === "admin" && supabase && newStart && newEnd) {
          const { error } = await supabase.from("trips").update({ start_date: newStart, end_date: newEnd }).eq("id", current.id);
          if (error) throw new Error(t("行程日期沒改成：{msg}", { msg: t(error.message) }));
          try { await fillTripDays(current.id, newStart, newEnd, current.place, trip.days.filter((d) => !d.fam).map((d) => d.id)); } catch { /* days can be added later */ }
          await refreshMemberships();
        }
        await reload();
      }
      else await cancelProposal(id, member.user_id);
      setDone(ok ? "approved" : "rejected");
      onDone?.(ok ? "approved" : "rejected");
    } catch (e) { setErr(e instanceof Error ? t(e.message) : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="review">
      {meta && <div className="meta"><span>{meta}</span></div>}
      <ProposalDays p={proposal} />
      {widens && !done && current && (
        member?.role === "admin" ? (
          <label className="extendrow">
            <input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} />
            <span>{tr("同時把行程日期改成 <b>{from} – {to}</b>（原本 {oldFrom} – {oldTo}），多出來的日子會補上空白的「大家一起」版本", { b: (c) => <b>{c}</b> }, { from: dateOf(newStart!).d, to: dateOf(newEnd!).d, oldFrom: dateOf(current.start_date).d, oldTo: dateOf(current.end_date).d })}</span>
          </label>
        ) : (
          <p className="note extendrow">{t("有日期在行程範圍（{from} – {to}）之外：確認後會加進你們家的行程；要延長整個行程的日期請找管理員。", { from: dateOf(current.start_date).d, to: dateOf(current.end_date).d })}</p>
        )
      )}
      {done ? (
        <span className={`status ${done}`}>{STATUS[done]}</span>
      ) : (
        <div className="actions">
          <button type="button" className="btn primary" disabled={busy} onClick={() => act(true)}>{busy ? t("更新中…") : t("確認，更新行程")}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => act(false)}>{t("取消")}</button>
        </div>
      )}
      {err && <p className="err">{err}</p>}
    </div>
  );
}
