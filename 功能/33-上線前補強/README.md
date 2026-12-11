# 33 上線前補強與 Docker 佈署

> 狀態：✅ 完成（本機 Docker 示範，hhyn 決定不對外公開）　｜　Commit：`2e98313d`　｜　檔案：`Dockerfile`、`.dockerignore`、`docker-compose.yml`、`.env.example`、`.gitignore`、`lib/web/accountRules.js`、`lib/web/auth/email/index.js`、`lib/web/profileRouter.js`、`lib/web/teamRouter.js`
> 期中延伸（prompt 164、165）。作業要求「提案 → 實作 → 驗證 → 佈署」的佈署。

## 需求來源
- prompt 164／165：期中作業五項之一「佈署」。
- [完成度報告](../../完成度報告.md)「上線」一節列的公開上線前必做：HTTPS、`domain`／SSL、註冊政策、自動備份、**Email 大小寫**、加入團隊需同意。

## Email 不分大小寫
- 以前 `Alice@x.com` 與 `alice@x.com` 會變成兩個帳號（功能 16 E3）。
- 現在：新註冊與改 Email 一律存成小寫；登入、註冊重複檢查、改 Email、團隊用 Email 加成員，都用 `findUserByEmail()` 不分大小寫查詢（完全相同的寫法優先，萬一舊資料有兩個只差大小寫的帳號）。
- 正式資料庫查過：沒有只差大小寫的重複帳號，也沒有含大寫的 Email（DEP-3）。

## Docker
| 檔案 | 說明 |
|---|---|
| `Dockerfile` | 兩階段：先裝依賴＋webpack 建置，再複製到乾淨的執行映像；`node` 使用者執行；健康檢查 `/status` |
| `.dockerignore` | 不把 `config.json`、資料庫、`.env`、`node_modules`、本機建置放進映像 |
| `docker-compose.yml` | 只在 `127.0.0.1` 開埠；資料庫與上傳圖片放兩個 volume |
| `.env.example` | 複製成 `.env` 填寫；`.env` 已加入 `.gitignore` |

設定全部用 `CMD_*` 環境變數（不需要 `config.json`）。映像內建：關匿名、預設 private、Email 登入、上傳存檔案系統；**註冊預設關閉**（`CMD_ALLOW_EMAIL_REGISTER=false`）。

### 使用方式
```powershell
cd hedgedoc-1x
copy .env.example .env   # 填 CMD_SESSION_SECRET 等
docker compose up -d --build
```

### 上線方式（待 hhyn 選）
| 方式 | 說明 |
|---|---|
| 自己的電腦＋Cloudflare Tunnel | 免費、資料在家；電腦要一直開；DNS 交給 Cloudflare |
| 雲端主機（VPS）＋Caddy | 每月付費；Caddy 自動 HTTPS |
| 只在本機用 Docker 示範 | 作業展示「可佈署」，不對外 |

（價格與方案以官方網站為準，這裡沒有查證。）

## 檢測

### 自動檢測：`check.ps1`
| ID | 檢查內容 |
|---|---|
| DEP-1 | `test-email.js`（10 項）：正規化、舊帳號用任何大小寫都找得到、`_` 不是萬用字元、兩個只差大小寫時完全相同者優先 |
| DEP-2 | 登入、註冊、個人資料、團隊都用 `findUserByEmail` |
| DEP-3 | 資料庫沒有只差大小寫的重複 Email |
| DEP-4 | `.dockerignore` 排除機密與資料 |
| DEP-5 | git 忽略 `.env`、保留 `.env.example` |
| DEP-6 | compose 只綁 127.0.0.1、有兩個 volume |
| DEP-7 | 映像用一般使用者執行、有健康檢查 |
| DEP-8 | eslint |
| DEP-9 | 映像會複製 yarn 修補檔、有 git；空白 session secret 會自動產生 |

## 錯誤紀錄與處理
| # | 日期 | 現象 | 原因 | 處理方式 | 狀態 |
|---|---|---|---|---|---|
| E1 | 11-27 | `.env` 沒有被 git 忽略 | 上游 `.gitignore` 只忽略 `.env.*.php` | 加上 `.env` | ✅ |
| E2 | 11-27 | 無法建置映像 | Docker Desktop 沒有啟動；hhyn 同意後啟動，卻在啟動時失敗：無法刪除殘留的 `%LOCALAPPDATA%DockerundockerInference`（日誌：The file cannot be accessed by the system），停在錯誤視窗 | 沒有按「Reset to factory defaults」（會清除所有映像與容器）。11-27（prompt 167）：關掉 Docker Desktop，殘留檔用 Remove-Item／del 都刪不掉（同樣的錯誤），改把 `%LOCALAPPDATA%Dockerun` 與 `docker-secrets-engine` 改名為 `*.stale-20261127` 讓 Docker 重建；但重新啟動後，**它剛建立的新 socket 檔也立刻變成無法存取**，同樣失敗。判斷是 Windows 層級的問題（上次開機 11/11，壞掉的檔案從 11/20 開始），建議重新開機後再試；改名的兩個資料夾保留（之後可以刪） <br>**解決（重開機後）**：重開機本身沒有用；改從 WSL 刪除殘留檔（`wsl -d Ubuntu -- rm -f /mnt/c/Users/<使用者>/AppData/Local/Docker/run/dockerInference`），Windows 端會回 Error 1920 刪不掉，WSL 可以；改名的兩個資料夾也從 WSL 刪除。之後 Docker 10 秒內啟動。**再發生時照這個步驟** | ✅ |
| E3 | 11-27 | `Users.email` 沒有唯一限制（上游） | — | 註冊前先不分大小寫查一次；併發同時註冊同一 Email 仍有極小機率重複（上游原本就有） | ⚠️ 已知 |
| E4 | 11-27 | （code review，高）映像建置會在 `yarn install` 失敗 | `yarn.lock` 用到 `.yarn/patches` 裡的 passport 修補檔，Dockerfile 沒複製；另有 4 個 GitHub 依賴需要 git | 複製修補檔、建置階段安裝 git | ✅（實際建置待 Docker 啟動） |
| E5 | 11-27 | （code review）`.env` 的 `CMD_SESSION_SECRET=` 空白時，每個請求都 500 | 上游只在值為 `secret` 時才自動產生 | 空白也視為未設定（自動產生並警告） | ✅ |
| E6 | 11-27 | （code review）改 `LILITH_PORT` 後連結的埠號錯 | 容器內固定 3000 | 內外同一個埠（`CMD_PORT`），健康檢查跟著用 | ✅ |

## 實測（2026-11-27，Docker 29.6.2）
| 步驟 | 結果 |
|---|---|
| `docker build` | 成功，`lilith:latest` 850 MB |
| 映像內容 | 沒有 `config.json`、`.env`、資料庫；開發工具（webpack）已移除；以 `node` 使用者執行 |
| `docker compose up -d` | 5 秒內 healthy；全新資料庫跑完全部 migration；只聽 `127.0.0.1:3100` |
| 註冊（Email 有大寫）→ 登入（另一種大小寫） | 存成小寫；登入成功；同一 Email 換大小寫再註冊被擋 |
| 全文搜尋「全文搜尋」／「部署」 | FTS5 找到；2 個字走 LIKE 找到兩篇 |
| `[[部署測試乙]]` | 302 到該筆記；反向連結列出「部署測試甲」 |

- 本機示範用的 `.env` 放在 `hedgedoc-1x/.env`（git 忽略；隨機 session secret；**埠 3100**，避免和開發用的 3000 衝突；**註冊開啟**，方便示範時建立帳號）。
- 容器裡的資料在 volume `hedgedoc-1x_lilith-data`／`hedgedoc-1x_lilith-uploads`，和開發用的資料庫分開。
- 停止：`docker compose down`（資料保留）；連資料一起刪：`docker compose down -v`。
- 測試時曾因 Git Bash 把中文用 Big5 送出，容器裡留下兩篇標題亂碼的測試筆記（只在容器的 volume 裡，不影響正式資料庫）。

## 尚未處理
- 加入團隊需對方同意（改動較大，待決定）。
- 自動備份。
- 實際對外上線（HTTPS、網域）：hhyn 決定先不做。
