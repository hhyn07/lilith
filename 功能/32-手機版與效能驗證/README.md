# 32 手機版與效能驗證（375px、Lighthouse）

> 狀態：✅ 完成（手機版、Lighthouse 修正前後對比）　｜　Commit：`c791c50a`、`a68160ec`　｜　檔案：`public/css/catppuccin.css`、`public/views/*.ejs`（viewport）、`public/views/hedgedoc/header.ejs`
> 期中延伸（prompt 164、165）。

## 需求來源
- prompt 164／165：期中作業五項之一「手機版／Lighthouse 驗證」。完成度報告原本記「手機上的編輯器沒有專門處理或測試」。

## 手機版（375×812）

### 檢查方法
在瀏覽器面板模擬 375×812（行動裝置 UA、觸控），每頁跑同一段檢查程式：
1. 頁面寬度是否超過螢幕（左右捲動）
2. 哪些元素超出右邊
3. 有文字的按鈕／連結小於 32×32
4. 小於 12px 的文字

### 結果（2026-11-27）
| 頁面 | 左右捲動 | 處理 |
|---|---|---|
| 紀錄 `/` | 無 | 小按鈕：新增資料夾 22×23、卡片「更多」30×30 → 加大觸控範圍 |
| 編輯器 | 無 | 手機沒有搜尋入口 → ▾ 選單加「搜尋與指令」 |
| **發表頁 `/s/`** | **有（395px）** | 頂部列左半邊不會縮，配色按鈕被擠出螢幕 → 修正後 375px |
| 書本 `/b/`、書本編輯 | 無 | — |
| 垃圾桶、我的活動 | 無 | — |
| 指令面板 | — | 寬 352、高 780，項目加高、按鍵說明隱藏 |

### 修改
- **發表頁頂部列**（手機）：左半邊 `flex: 1 1 auto; min-width: 0`、資訊文字超出就截掉、右邊按鈕不縮；400px 以下模式按鈕 38→32px。
- **觸控範圍**（`pointer: coarse`）：新增資料夾、配色鈕、卡片「更多」加一圈看不見的 8px 觸控區，畫面位置不變。
- **允許雙指縮放**：拿掉 6 個頁面的 `user-scalable=no`（Lighthouse 無障礙項目；iOS 本來就忽略這個設定）。
- **簡報頁**補上 viewport。

## Lighthouse（2026-11-27）
- 工具：Lighthouse 12.6.1（npm，裝在暫存資料夾，沒有加進專案依賴）＋本機 Chrome，無頭模式；四項：效能、無障礙、最佳做法、SEO。
- 頁面：首頁（訪客）、紀錄、編輯器、發表頁（後三者用臨時測試帳號登入），各跑手機與桌面。
- 報告：`lighthouse/before/`（修正前）、`lighthouse/after/`（修正後），`.report.html` 直接用瀏覽器打開。報告裡的 session cookie 已改成 `REDACTED`（MOB-5）。
- 以下是本機（localhost）、單次執行的分數，數字會有幾分的浮動。

| 頁面 | 效能 | 無障礙 | 最佳做法 | SEO |
|---|---|---|---|---|
| 首頁（訪客）手機 | 74→73 | **84→96** | 93 | 83 |
| 首頁（訪客）桌面 | 98 | **84→96** | 93 | 83 |
| 紀錄 手機 | 66→67 | **75→96** | 93 | 82→91 |
| 紀錄 桌面 | 77 | **80→96** | 93 | 82→91 |
| 編輯器 手機 | 62→61 | **92→100** | 96 | 45 |
| 編輯器 桌面 | 78 | **80→96** | 96 | 45 |
| 發表頁 手機 | 60→67 | **87→100** | 100 | 100 |
| 發表頁 桌面 | 96 | **81→100** | 100 | 100 |

### 依報告修正的無障礙問題
| Lighthouse 項目 | 問題 | 修正 |
|---|---|---|
| color-contrast（7 頁） | 淡灰文字 `--ctp-faint`（Mocha overlay1）對比 4.4:1，未達 WCAG AA 4.5:1 | 深色三種配色改用 overlay2（4.5～5.8:1）；**Latte** 原本的 muted 也只有 4.4:1 → muted 改 subtext1（5.5:1）、faint 介於兩者（4.8:1）。淡灰字會**稍微亮／深一點** |
| html-has-lang（8 頁） | 編輯器、首頁、發表頁、書本、簡報的 `<html>` 沒有語言 | `lang="zh-TW"`（匯出的 HTML 不動：那是使用者的筆記） |
| select-name | 頁尾語言選單沒有名稱 | `aria-label="語言"` |
| link-name | 發表頁手機版 Logo 連結（文字被隱藏）沒有名稱 | `aria-label="Lilith 首頁"` |
| button-name、image-alt | 首頁頭像按鈕沒有名稱、頭像沒有 alt | `aria-label="帳號選單"`、`alt=""` |
| aria-prohibited-attr | 沒有 href 的 `<a>`、`<span>` 上用 aria-label | 編輯器「⋯」加 `role="button" tabindex="0"`；發表頁「檢視（目前）」加 `role="img"` |
| aria-hidden-focus | 標題旁的錨點 `aria-hidden` 卻可以用 Tab 走到 | `lilith-links.js` 加 `tabindex="-1"` |

### 沒有處理的
- **list**（5 頁）：上游 HedgeDoc 的導覽列 `<ul>` 裡直接放 `<div>`；改結構會動到版面，先不改。
- **效能（手機 60～74）**：主要是上游打包檔很大（CodeMirror、MathJax、Mermaid…）與本機沒有壓縮；要大改打包方式，不在這次範圍。
- **編輯器 SEO 45**：編輯頁本來就設 `noindex`（私人筆記不該被搜尋引擎收錄），屬於預期。

## 檢測

### 自動檢測：`check.ps1`
| ID | 檢查內容 |
|---|---|
| MOB-1 | 每個頁面都有 viewport（含從 `hedgedoc/head`、`index/head` 引入的） |
| MOB-1b | 沒有 `user-scalable=no` |
| MOB-2 | 發表頁頂部列與觸控範圍的規則存在 |
| MOB-3 | 指令面板的手機規則存在 |
| MOB-4 | `lighthouse/after` 每頁無障礙 90 分以上 |
| MOB-5 | 報告裡沒有未遮蔽的 session cookie |

## 錯誤紀錄與處理
| # | 日期 | 現象 | 原因 | 處理方式 | 狀態 |
|---|---|---|---|---|---|
| E1 | 11-27 | 發表頁在 375px 左右捲動 20px | `.ctp-pretty-left` 沒有 `min-width: 0`，裡面的文字不換行 | 見上方「修改」 | ✅ |
| E2 | 11-27 | 改了 CSS 但頁面沒變 | 瀏覽器快取了同一個 `?v=124` | 測試時強制重新抓；commit 前版本號再加一 | ✅ |
| E4 | 11-27 | Lighthouse 報告存了登入用的 session cookie（設定中的 extraHeaders） | Lighthouse 會把設定寫進報告 | 全部改成 `REDACTED`、加 MOB-5；測試帳號測完刪除，cookie 也隨之失效 | ✅ |
| E3 | 11-27 | MOB-1 說 error.ejs 沒有 viewport | 它從 `hedgedoc/head` 引入，檢查沒算到 | 檢查改為也認得引入 | ✅ |

## 已知限制
- 測試是瀏覽器模擬，不是實機。
- 小於 32px 的「1 ONLINE」、權限標籤（編輯器資訊列）未調整。
