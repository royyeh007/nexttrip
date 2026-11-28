// 型別和小工具。行程內容本身在 Supabase 資料庫（本機的 seed/trip.ts 用 `make seed` 推上去）。
export type Kind = "food" | "sight" | "hotel" | "shop" | "move";
export type Status = "ok" | "todo" | "tbd";
export type Mode = "taxi" | "walk" | "train" | "bus" | "charter" | "shuttle" | "flight";
/** A note someone added to a stop from the detail sheet. */
export interface Memo { by: string; name: string; text: string; at: string }
/** `ll` = [lat, lon], filled in once the place has been located (route optimisation). */
/** `ref` = this stop points at another trip (e.g. 「出發前往日本」→ the Japan trip); people who are in both trips can see and open it. */
export interface Stop { t: string; n: string; q: string; k: Kind; st?: Status; who?: string; /** trip_people ids of who takes part in this stop; missing = everyone on this day */ people?: string[]; /** set when this stop is shared with other families: every family's copy carries the same id (src/shared.ts) */ sid?: string; /** 分頭行動：stops next to each other with the same `par` happen at the same time, each with its own group of people */ par?: string; s?: string; info?: string[]; book?: string[]; rec?: string[]; tips?: string[]; addr?: string; tel?: string; memo?: Memo[]; /** up to 3 pictures (tickets, QR codes): paths in the info-images bucket, see src/legNotes.ts */ photos?: string[]; /** a stop that is allowed more pictures than usual (set by hand for special cases, e.g. one ticket per person) */ photoMax?: number; ll?: [number, number]; ref?: { trip: string; name: string } }
export interface Leg { leg: Mode; txt: string; st?: Status; /** 備註（取票代碼、月台、座位…），see src/legNotes.ts */ note?: string; /** up to 3 pictures: paths in the info-images bucket */ photos?: string[] }
export type Item = Stop | Leg;
/**
 * One date's itinerary. `id` is the date (YYYY-MM-DD). `fam` missing = everyone's shared day; otherwise only those families have this version.
 * `rowId` is the database row (several rows can share a date: the shared one, a family's own, a joint one), so every write names its row exactly.
 */
export interface Day { id: string; d: string; w: string; city: string; title: string; hotel: string; /** where each family sleeps when several families use this same row and stay in different hotels; a family not listed stays at `hotel` */ hotels?: Record<FamilyId, string>; items: Item[]; fam?: FamilyId[] | null; rowId?: string }
/** Where this family sleeps that night. */
export const hotelFor = (d: Pick<Day, "hotel" | "hotels">, f: FamilyId | null | undefined) => (f && d.hotels?.[f]) || d.hotel;
/** 「王家＋陳家」 for a row several families share; used wherever a day says whose version it is. */
export const famNames = (fam: FamilyId[], labelOf: (f: FamilyId) => string) => fam.map(labelOf).join("＋");
export const isLeg = (i: Item): i is Leg => "leg" in i;

/** Family ids are short slugs chosen per trip (e.g. "wang", "f3a9c1"). */
export type FamilyId = string;
export interface Family { id: FamilyId; name: string; label: string; flights: string[] }
export const labelOf = (families: Family[], id: FamilyId) => families.find((f) => f.id === id)?.label ?? id;

export const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
/** "2026-12-26" + 3 → "2026-12-29" */
export const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** "2026-12-26" -> { d: "12/26", w: "六" } */
export function dateOf(iso: string) {
  const dt = new Date(iso + "T00:00:00Z");
  return { d: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`, w: WEEKDAY[dt.getUTCDay()] };
}
/** "2026-12-26" → "2026.12.26" */
export const dotDate = (iso: string) => iso.replace(/-0?/g, ".");
export const daysBetween = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);

// 航班文字上只有「12/26」：年份怎麼判斷、航班號怎麼解析，和 Edge Function 共用同一份
export { resolveDate } from "../supabase/functions/_shared/flightText";
export type { DateRange } from "../supabase/functions/_shared/flightText";
import type { DateRange } from "../supabase/functions/_shared/flightText";
import { t } from "./i18n";

/** Does this family have an itinerary for this day? */
export const hasDay = (d: Day, f: FamilyId) => !d.fam || d.fam.includes(f);

/** The days this family sees, one per date, in trip order: its own version of a date wins over a shared one. */
export function daysFor(days: Day[], f: FamilyId): Day[] {
  const byDate = new Map<string, Day>();
  // preference: the family's own row > a joint row shared with other families > the everyone row
  const rank = (d: Day) => (!d.fam ? 0 : d.fam.length === 1 ? 2 : 1);
  for (const d of days) {
    if (!hasDay(d, f)) continue;
    const cur = byDate.get(d.id);
    if (!cur || rank(d) > rank(cur)) byDate.set(d.id, d);
  }
  return [...byDate.values()].sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- trips & people ----------
/** admin 管理員、member 成員（改自己家和大家一起的）、viewer 觀察員（只能看，不能用聊天機器人） */
export type Role = "member" | "admin" | "viewer";
export const ROLE_LABEL: Record<Role, string> = { admin: t("管理員"), member: t("成員"), viewer: t("觀察員") };
export const isViewer = (m: { role: Role } | null | undefined) => m?.role === "viewer";
/** `icon`: the picture the admin picked for this trip (an id from src/tripIcons.tsx). */
export interface TripSettings { day_places?: Record<string, string[]>; icon?: string }
export interface Trip { id: string; name: string; start_date: string; end_date: string; place: string; tz: string; settings: TripSettings; created_by?: string | null; created_at?: string }
/** One row of `members` (this person in one trip). */
export interface Member { trip_id: string; user_id: string; email: string | null; family_id: FamilyId; role: Role; name: string | null; last_opened_at?: string | null }
/** A trip this person belongs to, with their membership row. */
export interface Membership extends Member { trip: Trip }

export const tripRange = (t: Trip): DateRange => ({ start: t.start_date, end: t.end_date });
/** Every date the site may show for this trip (families add days before/after): start − 14 .. end + 14. */
export function tripDates(t: Trip): string[] {
  const out: string[] = [];
  for (let d = addDays(t.start_date, -14); d <= addDays(t.end_date, 14); d = addDays(d, 1)) out.push(d);
  return out;
}
export const tripLength = (t: Trip) => daysBetween(t.start_date, t.end_date) + 1;
export const COMMON_TZ = ["Asia/Tokyo", "Asia/Taipei", "Asia/Seoul", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Bangkok", "Asia/Singapore", "Asia/Kolkata", "Asia/Dubai", "Europe/London", "Europe/Paris", "Europe/Rome", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Vancouver", "Australia/Sydney", "Pacific/Auckland", "Pacific/Honolulu"];

/** Rows of the todos / contacts tables. `fam` null = everyone's. */
export interface TodoRow { id: string; fam: FamilyId[] | null; due: string; text: string; done: boolean; sort: number; created_at: string }
export interface ContactRow { id: string; fam: FamilyId[] | null; name: string; value: string; sort: number; created_at: string }
/** Can this member change the item (shared, their own family's, or admin)? */
export const canEdit = (fam: FamilyId[] | null | undefined, m: Member | null) => !!m && m.role !== "viewer" && (!fam || fam.includes(m.family_id) || m.role === "admin");

/** What the AI produces from an upload or a chat, waiting for the person to confirm. */
export interface Proposal {
  family_id: FamilyId;
  flights: string[];
  days: (Day & { scope: "family" | "shared" })[];
  joins: { date_id: string; with: FamilyId; from: string | null }[];
  summary: string;
  notes: string[];
  /** set when the proposal wants the trip's dates widened (admin confirms) */
  extend_to?: { start_date: string | null; end_date: string | null } | null;
}
export interface Upload { id: string; family_id: FamilyId; uploaded_by: string; kind: string; path: string | null; status: "pending" | "approved" | "rejected" | "failed"; parsed: Proposal | null; error: string | null; created_at: string }
export interface InviteRow { code: string; role: Role; family_id: string | null; uses: number; max_uses: number; note: string | null; expires_at: string | null; created_at: string }

/** Phone numbers and emails that appear in a set of days' stops, deduped, with the stop they belong to. */
export function contactsFromDays(days: Day[]): { name: string; value: string; d: string }[] {
  const out: { name: string; value: string; d: string }[] = [];
  const seen = new Set<string>();
  const push = (name: string, value: string, d: string) => { const v = value.trim(); if (v && !seen.has(v)) { seen.add(v); out.push({ name, value: v, d }); } };
  for (const day of days) {
    for (const it of day.items) {
      if (isLeg(it)) continue;
      const name = it.n.replace(/^(早餐|午餐|晚餐|下午茶|點心|元旦餐|宵夜)[：:]\s*/, "");
      if (it.tel) push(name, it.tel, day.d);
      for (const line of [...(it.book ?? []), ...(it.info ?? []), ...(it.tips ?? [])]) {
        const m = line.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
        if (m) push(name, m[0], day.d);
      }
    }
  }
  return out;
}

/** Legacy "其他資訊" structured content (pages seeded before they became Markdown). */
export type InfoBlock =
  | { type: "p"; text: string }
  | { type: "list"; h?: string; items: string[] }
  | { type: "table"; h?: string; cols: string[]; rows: string[][] }
  | { type: "flow"; h?: string; steps: { t: string; d: string }[]; branch?: { after: number; options: { tone: "ok" | "bad" | "neutral"; label: string; t: string; d: string }[] } }
  | { type: "sources"; items: { t: string; u: string }[] };
/** One 其他資訊 page (info_pages). `body` is Markdown written by members; `blocks` only on seeded pages nobody has edited yet. */
export interface InfoPage { id: string; title: string; body: string; blocks: InfoBlock[] | null; sort: number; updated_at: string; updated_by_name: string | null }
