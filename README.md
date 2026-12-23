# Retro UTAU Web

在瀏覽器裡執行的 UTAU 風格歌聲編輯器，介面是 Windows 98 風格（[98.css](https://jdan.github.io/98.css/)），
合成用 [retro-utau-resampler](https://github.com/chiakich/retro-utau-resampler) 編成的 WebAssembly。沒有後端，使用者自己加入的音源只存在瀏覽器裡（IndexedDB）。

線上版：https://chiaki.uk/retro-utau-web/

![Retro UTAU 的畫面](public/cover.png)

## 開發

```
npm install
npm run dev
npm test
npm run build
```

`src/engine/wasm` 已經附上編譯結果。改了 `engine/retrores.c` 才需要重編（需要 Emscripten）：

```
source /path/to/emsdk/emsdk_env.sh
npm run build:wasm
```

## 結構

| 位置 | 內容 |
|---|---|
| `engine/retrores.c` | resampler 原始碼，與上游相同，沒有修改 |
| `src/core` | 不碰 DOM 的邏輯：UST、oto、prefix.map、音高、時間、混音（wavtool）、MIDI、編輯 |
| `src/engine` | Web Worker pool、算繪與快取、播放 |
| `src/state` | 專案狀態、復原、IndexedDB |
| `src/ui` | 98 風格的視窗、鋼琴捲簾、對話框 |

## 調音預設值與音源設定

- **音符預設值**（工具選單）：新音符的音量、移調殘留、Flags、包絡線、音高曲線和顫音，存在瀏覽器的 `retro-utau.defaults`。
- **頻率表**（原音設定視窗的「編輯頻率表…」）：修改取樣旁的 `*_wav.frq`。「工具→產生頻率表」可以一次產生整個音源的頻率表，或全部重新分析。
- **`prefix.map`**（工具選單）：每個音高要用的前綴與後綴。

後兩者只改瀏覽器裡的副本；要用在電腦上的音源，請用視窗裡的「輸出」。

## 伴奏、離線與手機

- **伴奏音軌**（專案選單，或把音檔拖進視窗）：只用來對拍，不會混進輸出的 WAV。開啟別的 UST 或新增專案時會移除。
- **最近的檔案**：Chrome 與 Edge 會重新讀取原檔，也能直接存回去；其他瀏覽器開的是上次開啟或存檔時留在瀏覽器裡的副本。
- **離線**：`npm run build` 會由 `scripts/sw.js` 產生 service worker，把程式存進瀏覽器（要用 HTTPS 或 localhost）。取樣要另外在「音源管理→全部下載」下載。開發伺服器不會啟用。
- **觸控**：版面依螢幕大小與 `pointer: coarse` 切換，操作方式寫在「操作說明」。

## 上線

推到 `main` 後，`.github/workflows/pages.yml` 會跑測試、建置，再發布到 GitHub Pages。Pages 的來源要設成 GitHub Actions。
路徑都是相對的，換網址時只要改 `index.html` 裡的 canonical 與 `og:` 網址。使用者要關掉所有分頁再開，才會換到新版本。

## 外掛

外掛是一個 `.js` 檔，從「工具→外掛→外掛管理」加入或直接拖進視窗。它在隔離的 iframe 與 Worker 裡執行，不能連網，也讀不到儲存的資料，超過 10 秒會被停止。

```js
// @name 升降半音
// @option semitones number 12 半音數
function main({ notes, prev, next, setting, options }) {
  return notes.map((n) => ({ ...n, NoteNum: n.NoteNum + options.semitones }))
}
```

`notes` 是選取的音符，沒有選取就是全部，欄位名稱與 UST 相同。`@option` 的型別有 `number`、`text`、`check`，執行前會跳出視窗讓使用者填。

## 翻譯

介面文字寫成 `` tr`中文` ``，日文與英文放在 `src/locales.ts`。漏翻時 `npm test` 會失敗。

## 內建音源

Chiaki UTAU v1.2 的單獨音（CV）與連續音（VCV），共約 122 MB。取樣直接從 [Hugging Face 上的 zip](https://huggingface.co/chiakic/chiaki-utau) 讀取，
用 HTTP Range 只拿唱到的那幾個 wav，之後留在 IndexedDB。`public/voices` 只放清單、`oto.ini`、說明、規約與圖示，清單記著每個 wav 在 zip 裡的位置，並固定在某個 commit。
Hugging Face 上的 zip 更新後，或要新增音源時，重新產生清單：

```
node scripts/add-voice.mjs chiakic/chiaki-utau Chiaki_UTAU_CV_tandoku_v1.2.zip chiaki-cv
```

Vocal: Chiaki（聲音：涼風千秋；插畫：shONe）。音源不適用本專案的 MIT 授權，依 [Chiaki 使用規約](https://chiaki.ch/character/chiaki#chiaki-terms) 提供，全文在各音源資料夾的 `terms.txt`。

## 授權

程式碼 MIT。字型 [俐方體11號](https://github.com/ACh-K/Cubic-11)、Cascadia Mono、Fusion Pixel 為 SIL OFL 1.1（全文在 `public/licenses`），98.css 為 MIT。建置時會把第三方的授權全文集中到 `licenses/NOTICES.txt`。與 UTAU 及其作者沒有關係。
