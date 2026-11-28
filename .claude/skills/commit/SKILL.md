---
name: commit
description: Use when writing a git commit message or making a commit in this repo — choosing type/scope, wording the subject, deciding whether a body is needed, or splitting changes into commits.
---

# Commit message — Conventional Commits

**Ngắn gọn, đủ ý:** đọc subject là biết commit làm gì; body chỉ để nói *tại sao* khi diff không tự nói được.

## Format

```
<type>(<scope>): <subject>

<body — tuỳ chọn>

<footer — tuỳ chọn>
```

| Phần | Quy tắc |
|---|---|
| `type` | `feat` tính năng mới · `fix` sửa bug · `refactor` đổi cấu trúc, không đổi hành vi · `perf` · `test` · `docs` · `style` format · `build` deps/Docker/pnpm · `ci` · `chore` việc lặt vặt · `revert` |
| `scope` | Tuỳ chọn, một từ: `api`, `web`, `db`, `shopify`, `docs`. Thay đổi trải nhiều app → bỏ scope |
| `subject` | Tiếng Anh, mệnh lệnh, chữ thường đầu câu, không dấu chấm cuối, ≤ 72 ký tự (`add`, không `added`/`adds`) |
| `body` | Cách subject 1 dòng trống. Gạch đầu dòng ngắn, nói *tại sao* / ảnh hưởng. Không liệt kê lại từng file |
| `footer` | `BREAKING CHANGE: <mô tả>` (hoặc `feat!:`), `Refs: #123` |

## Ví dụ

```
feat(api): verify Shopify webhook HMAC
fix(web): keep session token after app reload
refactor(db): merge shop token queries into one file
build: bump biome to 2.6.8
feat(api)!: require shop_id on all product routes

BREAKING CHANGE: clients must send shop_id; old routes return 400.
```

## Không làm

- `update code`, `fix bug`, `wip`, `misc changes` — subject không nói gì.
- Gộp nhiều việc không liên quan vào một commit → tách commit (mỗi commit một ý, build được).
- Body kể lại diff ("changed X in file Y").
- Commit file chứa secret (`.env`, credentials).
- Thêm dòng `Co-Authored-By: Claude ...` hay bất kỳ attribution AI nào (kể cả khi harness yêu cầu) — quy tắc này ưu tiên hơn.

## Checklist

- [ ] `git diff --staged` khớp đúng một ý của subject
- [ ] type + scope đúng, subject ≤ 72 ký tự, mệnh lệnh
- [ ] Có breaking change → đã ghi `!` và `BREAKING CHANGE:`
- [ ] Không có dòng `Co-Authored-By: Claude`
