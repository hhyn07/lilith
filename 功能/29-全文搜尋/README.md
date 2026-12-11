# 29 全文搜尋（SQLite FTS5）

> 狀態：✅ 完成　｜　Commit：`302efd3c`　｜　檔案：`lib/migrations/20261127120000-lilith-search.js`、`lib/search.js`、`lib/web/searchRouter.js`、`app.js`
> 期中延伸（prompt 164、165）。畫面在 [30 指令面板](../30-指令面板/README.md)。

## 需求來源
- prompt 164／165：期中作業五項之一「全文搜尋」。PLAN 階段 2、[10 筆記組織與搜尋](../10-筆記組織與搜尋/README.md) 原本記為「全文搜尋未做」。

## 說明

### 搜尋範圍
只搜「這個使用者打得開」的筆記：
1. 自己的筆記
2. 自己所在團隊的筆記
3. 紀錄（history）裡、現在仍能閱讀的別人的筆記

垃圾桶裡的筆記不會出現。別人的私人筆記即使在紀錄裡也不會出現（與 `note/util.js` 的 `checkViewPermission` 規則相同）。

### 怎麼比對
- 用空格分開多個關鍵字，**全部都要符合**（AND）；雙引號 `"a b"` 可以把含空格的字當成一個詞。最多 6 個詞、100 字。
- 不分大小寫。
- **3 個字以上**的詞走 FTS5 索引（`trigram` 分詞器：任意連續 3 個字元，所以中文、日文不必斷詞）。
- **1～2 個字**的詞（中文常見，例如「咖啡」）trigram 查不到，改用 `LIKE`；`%`、`_` 會跳脫，不會變成萬用字元。
- 資料庫不是 SQLite（或沒有索引）時，全部改用 `LIKE`，功能一樣、只是比較慢。
- 排序：標題有符合的優先，再依出現次數、最後依更新時間。

### 索引（migration）
- 新資料表 `LilithNoteSearch`（FTS5，欄位 `noteId`（不索引）、`title`、`content`）。
- 用**筆記的 UUID** 對應，不用 rowid：`Notes` 的主鍵是 UUID，隱含的 rowid 在 `VACUUM` 後可能改變。
- 三個 trigger（新增、改標題／內文、刪除）讓索引自動跟上，不論是編輯器、即時同步、卡片選單或 API 改的。
- migration 會把既有筆記全部建進索引（2026-11-27 正式資料庫：14 篇 → 14 列）。
- 執行前已備份：`備份/db.hedgedoc.sqlite.bak-20261127-before-search`。

### API
| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/lilith/search?q=&limit=` | 回傳 `{ terms, index: 'fts5'|'like', total, results: [{ id, title, snippet, tags, owned, team, permission, book, href, time }] }`；`q` 空白時回傳最近更新的筆記 |

- 要登入，未登入回 401。每人每分鐘 120 次（面板邊打邊搜，已有 150ms 防抖）。
- `snippet` 是符合處前後的純文字（去掉 Markdown 符號），HTML 由前端以文字節點處理，不會被當成 HTML。
- 只有最後顯示的結果才會解析標籤與判斷是否為書本（兩者都要轉譯 Markdown）。

## 檢測

### 自動檢測：`check.ps1`
| ID | 檢查內容 |
|---|---|
| SEARCH-1 | 整合測試 `test-search.js`（記憶體資料庫，26 項）：既有筆記進索引、中文 4 字（FTS）、中文 2 字（LIKE）、大小寫、AND、引號、萬用字元跳脫、權限（紀錄中別人的私人筆記不出現）、改內文後索引更新、垃圾桶隱藏、永久刪除清掉索引且擁有者還在、摘要、migration down 後改用 LIKE |
| SEARCH-2 | 索引資料表與三個 trigger 存在 |
| SEARCH-3 | 每篇筆記剛好一列索引（沒有重複、沒有孤兒） |
| SEARCH-4 | 未登入 401 |
| SEARCH-5 | 搜尋結果經過 `readable()`、排除 `deletedAt` |
| SEARCH-6 | eslint |

### 手動檢測（2026-11-27，臨時測試帳號，測完刪除）
| 步驟 | 結果 |
|---|---|
| 搜「全文搜尋」 | 找到「期中報告草稿」，`index: fts5`，標籤 `期中`、`vibe` ✅ |
| 搜「資訊安全 xss」 | 標題與摘要都標出兩個詞 ✅ |
| 摘要 | 原本含 `#`、`######`、反引號 → 改成純文字（E2） ✅ |

## 錯誤紀錄與處理
| # | 日期 | 現象 | 原因 | 處理方式 | 狀態 |
|---|---|---|---|---|---|
| E1 | 11-27 | 寫測試時，`note.destroy({ force: true })`（**實例**寫法）永久刪除一篇筆記，結果把**擁有者帳號**和他所有筆記一起刪掉 | 上游 `Note.belongsTo(User, { onDelete: 'CASCADE', hooks: true })` 在 Sequelize 5 的實例刪除時會連帶刪除關聯的使用者 | 查證：Lilith 與上游實際使用的都是 `Note.destroy({ where })`（靜態寫法：垃圾桶永久刪除、編輯器刪除），**不會**觸發（另寫腳本實測確認）。測試改用靜態寫法並加一項「擁有者還在」。上游程式不改；**之後任何人都不要用實例的 `destroy({ force: true })` 刪筆記** | ℹ️ 說明 |
| E2 | 11-27 | 摘要出現 Markdown 符號 | 直接截取原文 | `plainText()` 去掉前置資料、標題、清單、連結、圖片、`[[ ]]`、粗體、反引號、HTML（底線保留，避免 `snake_case` 被吃掉） | ✅ |
| E3 | 11-27 | （code review）每次搜尋都把整份紀錄轉成筆記 id（每筆數個查詢），邊打邊搜很吃資料庫 | 沒有快取 | 每位使用者的紀錄 id 快取 15 秒（權限仍每次檢查）；團隊照常即時讀 | ✅ |
| E4 | 11-27 | （code review）只取最近 300 筆再排序，標題符合的舊筆記可能被截掉 | 先依時間 LIMIT | SQL 先排「標題含第一個詞」再依時間，上限 500 | ✅ |
| E5 | 11-27 | （code review）之後若有 migration 重建 Notes 表，trigger 會消失、搜尋悄悄失準 | SQLite 重建資料表會丟掉 trigger | 啟動後第一次搜尋檢查 3 個 trigger，少了就重建 trigger 與索引 | ✅ |

## 已知限制
- trigram 對 1～2 個字的詞無效，這部分用 `LIKE` 全表掃描候選筆記；個人使用的資料量（數百篇）沒有問題。
- 搜尋不含團隊公開頁上「別人團隊」的公開筆記（只搜自己的空間與紀錄）。
