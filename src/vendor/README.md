# Vendored libraries

## qrcode-generator 2.0.4

- **File**：`qrcode.mjs`
- **Source**：https://github.com/kazuhikoarase/qrcode-generator
- **npm**：`qrcode-generator@2.0.4`
- **Author**：Kazuhiko Arase
- **License**：MIT（文件头已保留原始版权与许可声明）
- **Why vendored**：目标 1 需要在 H5 离线生成二维码，项目没有 npm 构建步骤，因此把单文件源码直接放进 `src/vendor/`，由 Vite 正常打包。
- **Note**：二维码内容只包含 base64url 编码后的分享链接（ASCII），不直接把中文交给库的 `stringToBytes`；`qrshare.js` 自己负责 UTF-8 与 base64url 转换。

`qrcode-generator-README.md` 为上游 README，保留 API 说明。
