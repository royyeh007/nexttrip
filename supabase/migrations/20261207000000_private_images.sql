-- 上傳的圖（「其他資訊」頁的圖、交通和地點的照片：票券、QR code、憑證）不再公開。
-- 原本 bucket 是公開讀的：檔名是亂數、外人列不出來，但拿到網址的人不用登入就能開。
-- 現在要登入、而且是那個行程的成員才下載得到；App 帶著登入身分下載（src/photoStore.ts）。
-- 讀取的權限是 20261115000000_hardening.sql 的 "members list info images"（authenticated ＋ is_member(那個資料夾的行程)），這裡不用再加。
update storage.buckets set public = false where id = 'info-images';
