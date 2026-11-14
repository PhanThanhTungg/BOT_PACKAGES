// mvp2/02 §3: chuỗi automation. Source / test dùng nguyên chữ; build.js thay mỗi S('…') bằng XOR theo phiên bản + base64
// và thay file này bằng hàm giải mã → bundle không còn dạng chữ để grep.
export const S = (s) => s
