# BOT_PACKAGES

## Publish package

Mỗi lệnh publish chạy theo thứ tự: `npm test` → tự nâng version → `npm publish`.

| Lệnh | Package |
|------|---------|
| `npm run publish:client [mức]` | `@phanthanhtungg/bot-client` |
| `npm run publish:server [mức]` | `@phanthanhtungg/bot-server` |
| `npm run publish:all [mức]` | Cả hai (nâng cùng một mức) |

`[mức]` là mức nâng version, có thể bỏ trống:

| Mức | Nâng số | Ví dụ |
|-----|---------|-------|
| *(bỏ trống)* hoặc `patch` | Số cuối: sửa lỗi nhỏ | `0.1.1` → `0.1.2` |
| `minor` | Số giữa: thêm tính năng, không phá API cũ | `0.1.1` → `0.2.0` |
| `major` | Số đầu: thay đổi phá API cũ | `0.1.1` → `1.0.0` |

Ví dụ:

```bash
npm run publish:client          # 0.1.1 -> 0.1.2
npm run publish:server minor    # 0.1.1 -> 0.2.0
npm run publish:all major       # cả hai -> 1.0.0
```

### Lưu ý

- **Không tự commit hay tạo tag git.** Sau khi publish, tự commit các file `package.json` và `package-lock.json` đã đổi version.
- **Publish lỗi thì version vẫn đã bị nâng.** Đừng chạy lại lệnh `publish:*`, vì nó sẽ nâng thêm lần nữa. Sửa lỗi xong thì chạy thẳng `npm publish -w @phanthanhtungg/bot-client` (hoặc `bot-server`).
- **Chỉ chạy được trên Linux/macOS.** Lệnh dùng cú pháp shell `sh`, nên Windows `cmd` không chạy được.
- **Cần đăng nhập GitHub Packages.** Registry là `https://npm.pkg.github.com`, nên phải có token trong `~/.npmrc`.
