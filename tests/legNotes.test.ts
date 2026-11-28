import { test } from "node:test";
import assert from "node:assert/strict";
import { hasLegExtra, keepLegExtras, legPhotoProblem, legPhotos, legPhotosIn, stopPhotoMax, stopPhotos, withLegExtra } from "../src/legNotes";
import type { Item, Leg, Stop } from "../src/data";

const T = "6f1d2c3b-4a5e-4f60-9b7c-8d9e0f1a2b3c";
const stop = (t: string, n: string): Stop => ({ t, n, q: n, k: "sight" });

test("交通備註：空的不留欄位，太長會截掉，照片最多三張", () => {
  const leg: Leg = { leg: "train", txt: "新幹線", st: "ok" };
  assert.deepEqual(withLegExtra(leg, "  ", []), leg);
  const full = withLegExtra(leg, " 取票代碼 123 ", [`${T}/legaaaaaa.jpg`, `${T}/legbbbbbb.png`, `${T}/legcccccc.webp`, `${T}/legdddddd.jpg`]);
  assert.equal(full.note, "取票代碼 123");
  assert.equal(full.photos?.length, 3);
  assert.equal(full.st, "ok");
  assert.equal(withLegExtra(leg, "字".repeat(1500), []).note?.length, 1000);
  assert.deepEqual(withLegExtra(full, "", []), leg);
  assert.equal(hasLegExtra(leg), false);
  assert.equal(hasLegExtra(full), true);
});

test("交通照片：只認自己上傳的路徑", () => {
  const leg = { photos: [`${T}/legaaaaaa.jpg`, "https://evil.example/x.jpg", `${T}/../x.jpg`, `${T}/a/b.jpg`, "nope/legaaaaaa.jpg", 5 as unknown as string] };
  assert.deepEqual(legPhotos(leg), [`${T}/legaaaaaa.jpg`]);
  assert.deepEqual(legPhotos({ photos: "x" as unknown as string[] }), []);
  const items: Item[] = [stop("8:00", "A"), { leg: "train", txt: "x", photos: [`${T}/legaaaaaa.jpg`] }, stop("9:00", "B"), { leg: "bus", txt: "y", photos: [`${T}/legaaaaaa.jpg`, `${T}/legbbbbbb.jpg`] }];
  assert.deepEqual(legPhotosIn(items), [`${T}/legaaaaaa.jpg`, `${T}/legbbbbbb.jpg`]);
});

test("AI 重排一天：交通的備註和照片留著", () => {
  const before: Item[] = [stop("8:40", "東京站"), { leg: "train", txt: "新幹線 9:04 東京 → 10:41 長野", st: "ok", note: "取票代碼 123", photos: [`${T}/legaaaaaa.jpg`] }, stop("10:50", "寄行李"), { leg: "bus", txt: "巴士 15 分" }, stop("11:30", "午餐")];
  // 文字沒變
  const same = keepLegExtras([stop("8:30", "東京站"), { leg: "train", txt: "新幹線 9:04 東京 → 10:41 長野" }, stop("10:50", "寄行李")], before);
  assert.equal((same[1] as Leg).note, "取票代碼 123");
  assert.deepEqual((same[1] as Leg).photos, [`${T}/legaaaaaa.jpg`]);
  // 文字被改寫，但還是同一種交通到同一站
  const reworded = keepLegExtras([stop("8:30", "東京站"), { leg: "train", txt: "北陸新幹線，約 1 小時 37 分" }, stop("10:50", "寄行李"), { leg: "bus", txt: "巴士" }, stop("11:30", "午餐")], before);
  assert.equal((reworded[1] as Leg).note, "取票代碼 123");
  assert.equal((reworded[3] as Leg).note, undefined);
  // 換了交通方式、也不是到同一站：不帶
  const other = keepLegExtras([stop("8:30", "東京站"), { leg: "taxi", txt: "計程車" }, stop("9:00", "別的地方")], before);
  assert.equal((other[1] as Leg).note, undefined);
  // 同一個備註不會貼到兩段
  const twice = keepLegExtras([stop("8:30", "東京站"), { leg: "train", txt: "A" }, stop("10:50", "寄行李"), { leg: "train", txt: "B" }, stop("10:50", "寄行李")], before);
  assert.equal(twice.filter((it) => "leg" in it && (it as Leg).note).length, 1);
  // 沒有備註的日子原樣回來
  const plain: Item[] = [stop("8:00", "A"), { leg: "walk", txt: "走路" }, stop("9:00", "B")];
  assert.equal(keepLegExtras(plain, plain), plain);
  assert.equal(keepLegExtras(plain, undefined), plain);
});

test("交通照片：HEIC、不是圖片、太大、超過三張會擋", () => {
  assert.equal(legPhotoProblem({ name: "a.jpg", type: "image/jpeg", size: 1000 }, 0), null);
  assert.ok(legPhotoProblem({ name: "a.jpg", type: "image/jpeg", size: 1000 }, 3));
  assert.ok(legPhotoProblem({ name: "a.HEIC", type: "", size: 1000 }, 0));
  assert.ok(legPhotoProblem({ name: "a.pdf", type: "application/pdf", size: 1000 }, 0));
  assert.ok(legPhotoProblem({ name: "a.jpg", type: "image/jpeg", size: 26 * 1024 * 1024 }, 0));
});

test("地點的照片：平常三張，特例的地點可以更多（最多 20），刪照片時地點的也算在用", () => {
  const paths = Array.from({ length: 25 }, (_, i) => `${T}/stop${String(i).padStart(6, "0")}aa.png`);
  assert.equal(stopPhotoMax({}), 3);
  assert.equal(stopPhotoMax({ photoMax: 12 }), 12);
  assert.equal(stopPhotoMax({ photoMax: 99 }), 20);
  assert.equal(stopPhotoMax({ photoMax: 1 }), 3);
  assert.equal(stopPhotoMax({ photoMax: "12" as unknown as number }), 3);
  assert.equal(stopPhotos({ photos: paths }).length, 3);
  assert.equal(stopPhotos({ photos: paths, photoMax: 12 }).length, 12);
  assert.deepEqual(stopPhotos({ photos: ["https://evil.example/a.png", paths[0]] }), [paths[0]]);
  assert.deepEqual(legPhotosIn([{ ...stop("9:30", "猴子"), photos: [paths[0]] }, { leg: "walk", txt: "走", photos: [paths[1]] }]), [paths[0], paths[1]]);
  assert.equal(legPhotoProblem({ name: "a.png", type: "image/png", size: 10 }, 3, 12), null);
  assert.ok(legPhotoProblem({ name: "a.png", type: "image/png", size: 10 }, 12, 12));
});
