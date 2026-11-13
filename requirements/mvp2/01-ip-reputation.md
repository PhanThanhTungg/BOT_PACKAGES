# 01 — Uy tín IP & lệch múi giờ (A6, C3c)

## Mục đích

Bot chạy JS gần như luôn chạy trên **máy chủ thuê** (cloud / VPS) hoặc đi qua proxy. Đó là đặc điểm hạ tầng, khó giấu hơn dấu vết trình duyệt. Bot thuê **proxy dân cư** (residential proxy) giữ cố định IP thì vượt qua được nhóm tín hiệu này: đây là giới hạn đã biết ([00 §11](00-scope.md#11-còn-để-ngỏ)). Loại xoay IP theo request thì để lại dấu `ip.asn-hopping` (§3).

Mọi tín hiệu ở đây đều dưới 70 và thuộc **nhóm môi trường** ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)): người thật vẫn dùng VPN, Tor, VDI / máy ảo trên cloud, nên không đủ bằng chứng trực tiếp đi kèm (≥ 40) thì tối đa `suspicious`.

**Package:** tra cứu và tín hiệu nằm trong `bot-server`; thu `tz` / `tzo` (§4) nằm trong `bot-client`.

## 1. Nguồn dữ liệu

| Nguồn | Dùng cho | Cập nhật | Cách tải |
|---|---|---|---|
| MaxMind **GeoLite2-ASN** (`.mmdb`) | ASN + tên tổ chức của IP | MaxMind phát hành 2 lần / tuần | **Bên dùng** tự tải bằng `geoipupdate` (cron, license key của họ) và truyền đường dẫn qua option `geoip: { asnPath, countryPath }` |
| MaxMind **GeoLite2-Country** (`.mmdb`) | Quốc gia của IP (C3c) | Như trên | Như trên |
| **DB-IP Lite** ASN + Country (`.mmdb`, CC BY 4.0) | Mặc định khi bên dùng không truyền `geoip` | Hằng tháng | `bot-server` tự tải qua `lists.geo` (như Tor list), lưu bản tốt gần nhất vào `cacheDir`. Đọc bằng cùng `@maxmind/geoip2-node` (cùng định dạng mmdb — kiểm tra khi code) |
| `data/hosting-asn.json` (kèm trong `bot-server`) | ASN nào là datacenter | Sửa tay, review mỗi quý | Cập nhật theo bản phát hành package |
| Tor exit list `https://check.torproject.org/torbulkexitlist` | Tor | 30 phút | `bot-server` tự `fetch` trong process; bên dùng truyền `cacheDir` thì lưu bản tốt gần nhất ra đó để dùng khi khởi động lại |
| `data/country-zones.json` (kèm trong `bot-server`) | Quốc gia → các múi giờ IANA | Khi nâng Node / tzdata | Sinh từ `zone.tab` của tzdata (public domain) bằng `scripts/build-country-zones.js` |
| Dải IP bot công bố (JSON) của Google, Bing, Apple, OpenAI, Perplexity | Xác thực bot tốt / AI crawler (§5) | Mỗi ngày | Như Tor list: `bot-server` tự `fetch`, lưu bản tốt gần nhất vào `cacheDir` |
| Dải IP cloud công bố: AWS `ip-ranges.json`, GCP `cloud.json`, Azure Service Tags, Oracle, DigitalOcean, Linode… (**kiểm tra URL khi code**) | `ip.datacenter` chính xác hơn ASN | Mỗi ngày | Như dải IP bot: `net.BlockList`, `lists.cloudRanges` |
| `data/signature-agents.json` (kèm trong `bot-server`) | Agent nào được xác thực bằng Web Bot Auth, URL thư mục khoá (§6) | Theo bản phát hành package | — |

**Không đóng gói file `.mmdb` vào package**: EULA của MaxMind giới hạn việc phân phối lại (kiểm tra lại khi code); DB-IP Lite cho phép (CC BY 4.0) nhưng nặng cỡ chục MB nên cũng tải lúc chạy. Không truyền `geoip` thì `bot-server` tự tải DB-IP Lite qua `lists.geo`; `lists: false` mà `cacheDir` không có file thì không có tín hiệu `ip.*` theo ASN / `client.tz-mismatch`, mọi thứ khác vẫn chạy.

**Điều khoản GeoLite2:** người tải DB là bên dùng, nên tài khoản MaxMind, attribution ("This product includes GeoLite2 data created by MaxMind…") và cập nhật DB theo EULA là trách nhiệm của bên dùng; README package ghi rõ điều này. Cần chính xác hơn thì đổi sang GeoIP2 trả phí, dùng cùng thư viện. Dùng DB-IP Lite thì việc ghi nguồn theo CC BY 4.0 ("IP Geolocation by DB-IP") cũng là trách nhiệm của bên dùng.

### Danh sách ASN hosting

Mỗi phần tử: `{ asn, name, kind: "cloud" | "vps" | "vpn-host" }`. Danh sách khởi đầu (**kiểm tra lại số ASN khi lập**): AWS 16509, 14618 · Google Cloud 396982 · Microsoft 8075 · DigitalOcean 14061 · OVH 16276 · Hetzner 24940 · Akamai/Linode 63949 · Vultr 20473 · Contabo 51167 · Alibaba 45102 · Tencent 132203 · Oracle 31898 · Scaleway 12876 · Leaseweb 60781 · M247 9009 · Datacamp 212238.

Dải IP cloud công bố (§1) phủ AWS / GCP / Azure / Oracle chính xác hơn ASN (ASN của nhà cung cấp lớn có cả dịch vụ cho người dùng). Danh sách ASN giữ cho nhà cung cấp không công bố dải.

**Không** đưa vào danh sách (dễ gắn nhầm người thật):

| ASN | Vì sao |
|---|---|
| Google 15169 | Dùng chung với Googlebot và dịch vụ cho người dùng |
| Cloudflare 13335, Akamai 36183 / 20940, Fastly 54113 | Lối ra của iCloud Private Relay và Cloudflare WARP, toàn người dùng iPhone / Mac thật |
| Nhà mạng di động / ISP | Hiển nhiên |

Microsoft 8075 vừa là Azure vừa là dịch vụ khác. Theo dõi tỷ lệ `ip.datacenter` trên session có tương tác thật; nếu cao thì bỏ khỏi danh sách.

Mỗi quý, chạy truy vấn trên dữ liệu `sessions` của bên dùng lớn nhất, gom theo `asnOrg` (tên chứa `Hosting`, `Cloud`, `Server`, `Data Center`) kèm tỷ lệ `bot` để đề xuất bổ sung. Danh sách vẫn do người review, không tự động thêm.

## 2. Tra cứu

- `Reader.open()` của `@maxmind/geoip2-node` nạp file vào RAM, sau đó tra `asn(ip)` / `country(ip)` đồng bộ, mất cỡ micro-giây. IP không có trong DB thì ném `AddressNotFoundError`: bắt lỗi, trả `null`.
- Mỗi giờ kiểm tra `mtime` của file; file đổi thì mở Reader mới rồi **đổi tham chiếu**. Không đóng Reader cũ khi còn request đang dùng (để GC tự dọn).
- Tor: `Set` các chuỗi IP (vài nghìn IP, so khớp chính xác).
- Không có file / tải lỗi lúc khởi động → log cảnh báo, không sinh tín hiệu `ip.*`, `bot-server` vẫn chạy.
- Ghi vào session: `asn`, `asnOrg`, `country` (dùng cho dashboard và `features`) lúc tạo; `asns` — tập ASN đã gặp trong session, store thêm ở mỗi beacon, giữ tối đa 5 phần tử (đủ để kết luận ≥ 3).

## 3. Tín hiệu uy tín IP (A6)

| id | Điều kiện | Trọng số |
|---|---|---|
| `ip.datacenter` | IP thuộc dải IP cloud công bố (§1), **hoặc** ASN của IP có trong `hosting-asn.json` | 40 |
| `ip.tor` | IP có trong Tor exit list | 40 |
| `ip.asn-hopping` | Session (một tab) đã đi qua ≥ 3 ASN khác nhau | 40 |

- `asn-hopping`: proxy dân cư xoay IP theo từng request đổi ASN liên tục trong một session; người thật chuyển Wi-Fi ↔ 4G chỉ có 2 ASN. Vẫn có người thật dính (đi tàu đổi sóng liên tục, bật / tắt VPN giữa chừng) → nhóm môi trường, chạy log-only trước như mọi tín hiệu MVP2.
- Googlebot / Bingbot thật nằm trong datacenter: phân loại `good-bot` xét trước ([MVP1 06](../mvp1/06-scoring.md#phân-loại-type)) nên không bị ảnh hưởng.
- Tor Browser cố ý đặt timezone `UTC` và đi qua lối ra ở nước khác → **khi có `ip.tor` thì không xét `client.tz-*`** ([08 §2](08-scoring.md#2-quy-tắc-mới)).

## 4. Timezone lệch quốc gia của IP (C3c)

### Script thu (beacon `load`)

| Trường | Giá trị |
|---|---|
| `tz` | `Intl.DateTimeFormat().resolvedOptions().timeZone` (chuỗi, tối đa 64 ký tự) |
| `tzo` | `new Date().getTimezoneOffset()` (số phút, đổi dấu so với UTC) |

### Vì sao so **offset** chứ không so tên múi giờ

Chrome trên Windows quy múi giờ hệ điều hành về một tên IANA đại diện: máy ở Việt Nam để "SE Asia Standard Time" sẽ báo `Asia/Bangkok`. So tên múi giờ với quốc gia sẽ gắn nhầm hàng loạt người dùng Windows. Vì vậy chỉ so **offset hiện tại**.

### Server

1. Lúc khởi động và mỗi giờ (để theo DST), tính `offsetsByCountry`: với mỗi quốc gia trong `country-zones.json`, lấy tập offset hiện tại (phút) của các zone bằng `Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })`.
2. `clientOffset = -tzo`.

| id | Điều kiện | Trọng số |
|---|---|---|
| `client.tz-utc` | `tz` ∈ {`UTC`, `Etc/UTC`, `Etc/GMT`, `GMT`} và UA desktop | 20 |
| `client.tz-mismatch` | Có `country(ip)`, `clientOffset` ∉ `offsetsByCountry[country]`, và **không** có `client.tz-utc` | 20 |

- Không xét khi: thiếu `tz` / `tzo`, IP không có quốc gia, hoặc session có `ip.tor`.
- `tz-utc` loại trừ `tz-mismatch`: cả hai cùng xuất phát từ một sự việc (máy để UTC), không cộng hai lần.
- Người đi du lịch để máy theo giờ nhà → `tz-mismatch` (20), vẫn là `human`.

## 5. Dải IP bot công bố (mở rộng A5)

Nhiều bên công bố dải IP của crawler dưới dạng JSON: Google (Googlebot, crawler đặc biệt, fetcher do người dùng kích hoạt), Bing, Apple, OpenAI (GPTBot, OAI-SearchBot, ChatGPT-User), Perplexity (PerplexityBot, Perplexity-User). **Kiểm tra URL và danh sách bên công bố khi code.** OpenAI và Perplexity không có reverse DNS, nên đây là cách duy nhất xác thực AI crawler.

- Tải lúc khởi động và mỗi 24 giờ, giữ trong RAM bằng `net.BlockList` của Node (`addSubnet`, `check`; không thêm thư viện). Lỗi tải → dùng bản trong `cacheDir`; không có thì bỏ qua bước này.
- Mọi lượt tải ra ngoài (Tor list, dải IP bot) đi qua option `lists: { tor, botRanges }` để bên dùng đổi URL (mirror nội bộ), hoặc `lists: false` để tắt hẳn trong môi trường chặn egress — khi đó chỉ đọc file trong `cacheDir` do bên dùng tự cập nhật. Một thư viện tự gọi ra Internet mà không có công tắc là điều bên dùng doanh nghiệp không chấp nhận.
- Xác thực ([MVP1 04 §3](../mvp1/04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns)) xét dải IP **trước** DNS:

| Trường hợp | Kết quả |
|---|---|
| UA tự nhận bot X, IP thuộc dải của X | `verified`, không cần DNS |
| UA tự nhận bot X, đã có dải của X, IP không thuộc | Bot có reverse DNS (Google, Bing, Apple…) → thử DNS như MVP1 (dải công bố có thể chậm cập nhật). Không có reverse DNS (OpenAI, Perplexity) → `failed` → `ua.fake-good-bot` |
| Chưa tải được dải của X | Như MVP1 (DNS; bot không có reverse DNS thì `verify.unknown`) |

- AI crawler đã xác thực → `good-bot`, `verifiedBot = <tên>` (ví dụ `gptbot`). Bên dùng tách nhóm AI trên dashboard theo `verifiedBot` / `ua.ai-crawler`.
- Bảng token UA ở [MVP1 04 §3](../mvp1/04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns) thêm các AI crawler có dải IP công bố.

## 6. Web Bot Auth (chữ ký HTTP của bot / agent)

Bot và AI agent ngày càng ký request bằng HTTP Message Signatures (RFC 9421) theo draft Web Bot Auth: header `Signature-Agent` (URL thư mục khoá), `Signature-Input`, `Signature`. Chữ ký xác thực chắc hơn dải IP, và là cách duy nhất cho agent chạy trên hạ tầng dùng chung (trình duyệt agent trên cloud). **Kiểm tra hiện trạng draft và thư viện tham chiếu (`web-bot-auth` của Cloudflare) khi code.**

- Chỉ xét agent có trong `data/signature-agents.json` (tên, URL thư mục khoá, `verifiedBot`). **Không** fetch URL tuỳ ý lấy từ header: tránh SSRF và tránh bị dùng làm công cụ gọi ra ngoài.
- Thư mục khoá tải và cache như dải IP bot (`lists.signatureAgents`, `cacheDir`). Kiểm chữ ký Ed25519 bằng `node:crypto`, không thêm thư viện.
- `Signature-Input` phải có `created` / `expires` hợp lệ (lệch đồng hồ ≤ 5 phút) và ký ít nhất `@authority`.
- Thứ tự xác thực: chữ ký → dải IP (§5) → DNS ([MVP1 04 §3](../mvp1/04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns)). Chữ ký đúng → `verified`. Chữ ký sai / hết hạn → `ua.fake-good-bot`. Không có chữ ký → xét như §5.
- Áp cho cả beacon (agent trình duyệt có chạy JS) lẫn `checkRequest()` / `middleware()`; trong `middleware()` chỉ kiểm khi khoá đã có trong cache, không gọi mạng trong đường nóng.
- Loại `type` riêng cho agent đã xác thực còn để ngỏ ([00 §11](00-scope.md#11-còn-để-ngỏ)); tới khi quyết định thì dùng `good-bot` + `verifiedBot`.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Chrome Windows ở VN, `tz = Asia/Bangkok`, `tzo = -420`, IP VN | Không tín hiệu |
| Người Mỹ ở Nhật, máy để giờ New York, IP Nhật | `client.tz-mismatch` → `human` |
| NordVPN server Đức (ASN M247), máy giờ VN | `ip.datacenter` + `client.tz-mismatch` = 60 → `suspicious` |
| Tor Browser | `ip.tor` = 40, không `tz-*` → `suspicious` |
| iCloud Private Relay (ASN 36183) | Không `ip.datacenter` |
| Googlebot thật (ASN 15169) | `good-bot` |
| Puppeteer headless trên AWS, `tz = UTC` | `ip.datacenter` + `client.tz-utc` + tín hiệu MVP1 → `bot` |
| `patchright` trên AWS, không tín hiệu client | `ip.datacenter` + `client.tz-utc` = 60 → `suspicious` |
| IP không có trong GeoLite2 | Không tín hiệu, không lỗi |
| Bot xoay proxy dân cư mỗi request, 3 ASN trong một session | `ip.asn-hopping` |
| Người dùng di động đổi Wi-Fi ↔ 4G nhiều lần (2 ASN) | Không `ip.asn-hopping` |
| Bot đi qua 50 ASN trong một session | `asns` chỉ giữ 5 phần tử |
| Khởi động khi chưa có file `.mmdb` / không truyền `geoip` | `bot-server` chạy, log cảnh báo, không `ip.*` |
| Thay file `.mmdb` khi đang có tải | Không request nào lỗi |
| Chuyển giờ DST (ví dụ châu Âu cuối tháng 3) | `offsetsByCountry` cập nhật trong 1 giờ; người dùng EU không dính `tz-mismatch` |
| VDI doanh nghiệp trên Azure (`ip.datacenter` + `client.headless-renderer`) | 80 nhưng chỉ có tín hiệu môi trường → `suspicious` |
| UA `GPTBot` từ IP trong dải OpenAI | `good-bot`, `verifiedBot = gptbot`, không gọi DNS |
| UA `GPTBot` từ VPS | `ua.fake-good-bot` → `bot` |
| UA Googlebot, IP thuộc dải Google | `good-bot`, không gọi DNS |
| Không tải được danh sách dải IP, không có `cacheDir` | Quay về DNS như MVP1, không lỗi |
| IP thuộc `ip-ranges.json` của AWS, ASN không có trong `hosting-asn.json` | `ip.datacenter` |
| Không truyền `geoip`, `lists` mặc định | Tự tải DB-IP Lite, có `ip.*` và `client.tz-*` |
| `lists: false`, không truyền `geoip`, `cacheDir` rỗng | Không gọi mạng, không `ip.*` theo ASN, không lỗi |
| Request có chữ ký Web Bot Auth hợp lệ của agent trong danh sách | `good-bot`, không gọi DNS |
| Chữ ký sai hoặc hết hạn | `ua.fake-good-bot` |
| `Signature-Agent` trỏ tới URL không có trong danh sách | Không fetch, xét như không có chữ ký |
