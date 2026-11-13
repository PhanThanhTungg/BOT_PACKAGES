# 05 — Tín hiệu theo tài khoản ở login (M2)

> Package: `bot-server`. Chỉ site tự host có mount `middleware()`.

## Mục đích

Dò mật khẩu hàng loạt (credential stuffing) dùng danh sách email / mật khẩu bị lộ và **xoay hàng nghìn IP dân cư**: mỗi IP vài request, mỗi session một request. `api.burst-session` / `api.burst-ip` ([00 §4](00-scope.md#botmiddleware)) vì vậy không thấy. Thứ bot không giấu được là **kết quả**: tỷ lệ đăng nhập sai rất cao, trải trên rất nhiều tài khoản. Package không biết login đúng hay sai → site báo lại.

## 1. API

```js
app.post('/api/login', async (req, res) => {
  const ok = await checkPassword(req.body.email, req.body.password)
  bot.reportOutcome(req, { ok, key: req.body.email })
  // …
})
```

- Gọi sau `middleware()`: lấy session, IP, route từ request và `req.bot`. Không throw, không chờ. Không có `req.bot` (quên mount `middleware()`) → bỏ qua, báo `onError` một lần.
- `key` là định danh tài khoản. Package chỉ giữ `sha256(siteId + key viết thường)`, và chỉ trong bộ đếm có TTL ≤ 1 giờ; không ghi vào session / store.
- Option `authKey(req)` (ví dụ `req => req.body?.email`, cần body đã được parse trước `middleware()`): cho phép `middleware()` biết key của request **hiện tại** để gắn `auth.key-targeted`. Không có option thì tín hiệu này không có.

## 2. Bộ đếm

Đếm số phần tử khác nhau bằng Set: RAM dùng `lru-cache`; có `redis` thì `SADD` + `EXPIRE` + `SCARD` trong một pipeline.

| Khoá | Đếm | Cửa sổ |
|---|---|---|
| `af:s:<sessionId>` | Số key khác nhau đăng nhập sai | 10 phút |
| `af:i:<ip>` | Số key khác nhau đăng nhập sai | 10 phút |
| `af:k:<keyHash>` | Số IP khác nhau đăng nhập sai vào key | 15 phút |
| `af:r:<route>` | Số lượt và số lượt sai | 15 phút |

## 3. Tín hiệu

| id | Điều kiện | Trọng số | Nhóm | Ghi vào |
|---|---|---|---|---|
| `auth.multi-key-session` | Session sai trên ≥ 5 key khác nhau / 10 phút | 70 | trực tiếp | Session (cùng đường với `addSignals()`, chấm lại) và `req.bot` |
| `auth.multi-key-ip` | IP sai trên ≥ 20 key khác nhau / 10 phút | 40 | môi trường (bộ đếm theo IP) | Chỉ `req.bot` |
| `auth.key-targeted` | Key của request bị sai từ ≥ 5 IP khác nhau / 15 phút | 0 | — | Chỉ `req.bot` |
| `auth.route-attack` | Route có ≥ 100 lượt / 15 phút và tỷ lệ sai ≥ 60% | 0 | — | `req.bot` của mọi request vào route; gọi `onAuthAttack({ siteId, route, attempts, failRatio })` tối đa 1 lần / route / 15 phút |

- `auth.key-targeted` và `auth.route-attack` trọng số 0 vì chúng nói về **mục tiêu**, không về người gửi: chủ tài khoản thật đăng nhập đúng lúc bị tấn công cũng dính. README gợi ý: có một trong hai reason này thì đòi `cleared = true` ([03](03-challenge.md)) với **mọi** request vào route / key đó, kể cả `human`.
- Ngưỡng `multi-key-session` là 5 vì người thật quên email thường thử 2–3 địa chỉ. Mọi ngưỡng ghi đè bằng option `authThresholds`.
- Tín hiệu tính từ kết quả đã báo, nên có hiệu lực từ request **kế tiếp**.

## 4. Ngoài package

Kiểm tra mật khẩu đã lộ bằng HIBP Pwned Passwords (range API, k-anonymity, miễn phí): README gợi ý, site tự làm.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Người thật gõ sai mật khẩu 3 lần trên tài khoản của mình | Không `auth.multi-key-*` |
| Người thật thử 3 email khác nhau | Không `auth.multi-key-session` |
| Bot một session thử 10 tài khoản | `auth.multi-key-session` → `bot` ở request kế tiếp |
| 200 tài khoản từ 200 IP, mỗi IP một lần, tỷ lệ sai 95% | `auth.route-attack`; `onAuthAttack` gọi 1 lần; request sau có reason này |
| 10 IP cùng dò một tài khoản, có `authKey` | Request vào tài khoản đó có `auth.key-targeted` |
| Văn phòng 15 người cùng IP, mỗi người sai 1 lần trên tài khoản của mình trong 10 phút | Không `auth.multi-key-ip` |
| Văn phòng lớn, ≥ 20 người cùng IP sai trong 10 phút | `auth.multi-key-ip` (môi trường) → tối đa `suspicious` |
| `reportOutcome` khi không có `req.bot` | Không lỗi, `onError` một lần |
| Nội dung bộ đếm | Không chứa email dạng rõ |
| Tắt Redis giữa chừng | Đếm theo instance, không lỗi |
