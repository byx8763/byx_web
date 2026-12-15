# Outlook .msg 解析（資料中心郵件預覽用）

`msg.mjs` 是用 esbuild 把下列套件打包成一個瀏覽器用的 ES module（只在打開郵件預覽時才載入）：

- [@kenjiuno/msgreader](https://github.com/HiraokaHyperTools/msgreader)（Apache-2.0）：讀 .msg 的欄位、收件者、附件、內含郵件
- [@kenjiuno/decompressrtf](https://github.com/HiraokaHyperTools/decompressrtf)（MIT）：解壓 RTF 內文
- [rtf-stream-parser](https://github.com/mazira/rtf-stream-parser)（MIT）：從 RTF 取出原本的 HTML／文字
- buffer、stream-browserify、events、string_decoder、util、process（MIT）：上面套件需要的 Node.js 相容層

授權全文在 `LICENSES.txt`。

重新產生：

```
cd vendor/msgreader/build
npm install
npm run build
```
