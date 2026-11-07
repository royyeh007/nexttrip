// 範例：seed/trip.ts 長這樣（真正的 trip.ts 不進 git）。
import type { Day, Family } from "../src/data";

export const FAMILIES: Family[] = [
  { id: "wang", name: "Wang", label: "王家", flights: ["去 JL96 12/26 松山 09:00 → 羽田 T3 12:50"] },
  { id: "chen", name: "Alex", label: "陳家", flights: [] },
  { id: "lin", name: "Emma", label: "林家", flights: [] },
  { id: "nina", name: "Nina", label: "張家", flights: [] },
];
export const SHARED_NOTE = "中間幾天大家一起";

export const DAYS: Day[] = [
  { id: "d1226", fam: ["wang"], d: "12/26", w: "六", city: "東京", title: "抵達東京", hotel: "Tokyo Station Hotel", items: [
    { t: "11:00", n: "抵達羽田 T3", q: "羽田空港第3ターミナル", k: "move" },
    { leg: "train", txt: "京急直通 → 新橋，約 30 分鐘" },
    { t: "12:40", n: "飯店 寄放行李", q: "東京駅", k: "hotel" },
  ]},
  { id: "d1228", d: "12/28", w: "一", city: "長野", title: "新幹線到長野", hotel: "範例飯店", items: [] },
];
export const TODO: [string, string, string, boolean?][] = [["vjw", "12/12 前", "Visit Japan Web 全家填好"]];
export const CONTACTS: [string, string][] = [["範例旅館 訂房專線", "+81-00-0000-0000"]];
