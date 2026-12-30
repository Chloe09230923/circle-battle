# 圈圈大作戰｜第一回合

原創、多人即時連線的活動遊戲，建議約 40 位玩家，單一房間最多 50 人。主控台用電腦或投影幕，玩家用 iPhone／Android 手機瀏覽器。不需安裝 App。

## 1. 快速開始

### 用 GitHub + Render 建立公開連結（推薦）

1. 解壓縮 ZIP。到 [GitHub](https://github.com/) 建立一個新的 Repository，例如 `circle-battle`。
2. 進入 Repository，選擇 **Add file → Upload files**，上傳解壓縮後資料夾內的全部檔案與 `public`、`test` 資料夾；確保 `package.json`、`server.js` 在 Repository 根目錄，不要多包一層。保留資料夾結構，勿上傳 `node_modules`。最後按 **Commit changes**。
3. 登入 [Render](https://dashboard.render.com/)，選擇 **New → Web Service**，連接剛才的 GitHub Repository。
4. 填入以下設定：

| Render 欄位 | 設定 |
| --- | --- |
| Name | circle-battle（名稱須可用，可自訂） |
| Language / Runtime | Node |
| Branch | main（或你實際使用的分支） |
| Root Directory | 留空；專案須在 Repository 根目錄 |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Instance Type | Free 可先測試；正式活動建議付費單一實例 |
| Health Check Path（Advanced，可選） | `/health` |

5. 按 **Deploy Web Service**，等待顯示部署成功。Render 會產生實際的 HTTPS 網址。
6. 以 Render 顯示的網址為準（下面只是網址格式範例），末尾附加路徑即可：

| 畫面 | 路徑範例 |
| --- | --- |
| 遊戲首頁 | `https://你的服務名稱.onrender.com/` |
| 主控台 | `https://你的服務名稱.onrender.com/host` |
| 玩家加入 | `https://你的服務名稱.onrender.com/play` |

開啟主控台會建立六位數房號與對應 QR Code。玩家使用手機掃描 QR Code，輸入暱稱即可進入該房間。也可以複製主控台上的玩家加入連結分享。

亦可使用附上的 `render.yaml`，透過 Render Blueprint 建立 Web Service；不必同時建立兩個服務。

### Git 命令（若使用電腦的 Git）

在解壓縮後的專案目錄開啟終端機：
```sh
git init
git add .
git commit -m "Circle Battle round 1"
git branch -M main
git remote add origin https://github.com/你的帳號/你的Repository.git
git push -u origin main
```

### 本機測試

需安裝 Node.js 22～24。解壓縮後，開啟終端機至專案目錄：

```sh
npm ci
npm start
```

電腦開啟 http://localhost:3000/host 。用同一台電腦開不同分頁測試時，每個玩家請使用不同無痕視窗／瀏覽器設定檔，避免共用既有登入資訊。區域網路手機測試時，使用 PC 的區域網路 IP（例如 http://192.168.1.100:3000/host 及 /play），且手機要同 Wi-Fi、允許防火牆 TCP 3000。勿在手機上開 `localhost`。

## 2. 遊戲規則與操作

### 主控台（電腦、投影幕）
- 自動建立房號、QR Code，顯示連線狀態、玩家名單與即時戰況。
- 正式模式 11～50 人可開始，建議 40 人。開始前可移除誤入房間的玩家。
- 並排觀看所有玩家、縮圈倒數、剩餘人數，支援全螢幕。
- 每次縮圈開始的間隔為 5 秒；安全邊界用 0.65 秒平滑過渡。
- 場上只剩 10 位玩家，回合立即結束並固定晉級名單。可匯出 CSV。
- 第一回合結束後，玩家維持原本房間與晉級狀態。第二回合尚未實作；不要按重新開放加入，該按鈕會清除本回合結果。
- 如需再玩第一回合，按「再玩一次／回到大廳」，仍在線玩家保留在房間內。
- 測試模式需勾選主控台的「測試模式」，2 人即可玩，最後 1 人勝出。正式活動請取消勾選。

### 手機玩家
- 掃描主控台 QR Code，輸入唯一暱稱，等待主控台開局。
- 左下搖桿：360° 移動；放開停止。右下衝撞：朝目前／最後移動方向衝刺，可撞開其他玩家。
- 每次衝撞冷卻 2.8 秒，按鈕顯示剩餘冷卻時間。
- 碰到安全圈邊界（以玩家碰撞半徑計算）即淘汰，可繼續觀戰。
- 倒數 3 秒後開局；縮圈前最後約 1.6 秒會提示下一圈位置。
- 玩家自己的圓點會有亮色外框與「我」標示；手機畫面會隨縮圈適度放大。
- 斷線時自動嘗試重連，遊戲中的斷線寬限為 15 秒；期間角色停止自行移動，但仍可能被縮圈或其他玩家淘汰。
- 同一分頁重新整理會嘗試保留玩家身分。主控台刷新也會嘗試恢復同一房間。
- 電腦除錯：方向鍵／WASD 移動，空白鍵衝撞。

### 同時淘汰
如果同一個伺服器運算時間點有多位玩家觸碰邊界且直接淘汰會剩下不到 10 人，系統先淘汰離線逾時者，再依越界深度（越深越先淘汰）排序，直至剩下 10 人。完全同值時用玩家編號作固定順序。

## 3. 程式架構

```
circle-battle/
├── server.js          HTTP、WebSocket、房間與權限、QR Code
├── game.js            遊戲規則與伺服器物理判定
├── package.json       Node.js 依賴與指令
├── package-lock.json  依賴鎖定版本
├── render.yaml        Render Blueprint 部署設定
├── public/
│   ├── index.html     首頁
│   ├── host.html      主控台
│   ├── play.html      玩家手機畫面
│   ├── styles.css     響應式樣式
│   ├── shared.js      WebSocket、競技場繪圖
│   ├── host.js        主控台邏輯
│   └── play.js        玩家搖桿與衝撞
└── test/
    ├── game.test.js   自動化規則測試
    └── integration.js 40 人真實 WebSocket 連線測試
```

使用 Node.js + ws + Canvas 2D；沒有外部遊戲素材、沒有資料庫、沒有前端編譯需求。伺服器以約 30 Hz 更新物理、約 15 Hz 發送快照，客戶端平滑呈現。玩家只提交移動方向及衝撞指令；位置、碰撞、縮圈、淘汰由伺服器判定。主控台以獨立的隨機權杖驗證控制權限。

### 調整遊戲參數
在 `game.js` 開頭的 `RULES` 調整速度、縮圈、玩家上限與冷卻等。若修改縮圈倍率、初始半徑、衝撞冷卻或玩家上限，也需同步修改 `public/shared.js`、`public/host.js`、`public/play.js`、對應的文字標示及測試（現版本固定為上述設定）。
- 初始半徑：450（虛擬世界尺寸 1000 × 1000）
- 縮圈：每 5 秒半徑 × 0.82（650 ms 過渡）
- 移動速度：132 虛擬單位／秒
- 衝刺時間：220 ms，速度 665 虛擬單位／秒，冷卻 2.8 秒
- 正式晉級人數：10

### 後續第二回合
`game.js` 中 `room.result` 保存第一回合晉級者的 `id`、`name`。遊戲狀態是 `lobby → countdown → playing → finished`。下一回合可沿用相同房間、玩家權杖及 WebSocket，並依 `room.result` 篩選參賽者。現版僅實作第一回合，不會自動開啟未定義的第二個遊戲。

## 4. 測試與正式活動注意事項

本機規則測試：
```sh
npm test
```
40 位模擬玩家連線測試，請先在另一終端機執行 `npm start`：
```sh
node test/integration.js
```

已通過 7 項規則測試，以及本機 40 位獨立 WebSocket 玩家連線、權限檢查、重連、實際縮圈、30 人淘汰且 10 人晉級與遊戲重置的整合測試。

**限制：** 此版本使用單一伺服器記憶體儲存房間，Render 重新部署／重啟／休眠會清除本局狀態。Render 必須維持單一實例，不可直接做多實例擴充；若將來要跨實例或重啟恢復，應新增共享狀態儲存。房號會讓任何知道房號的人加入，正式活動請只分享給參與者。這不是需要長期保存成績的正式賽務平台。

40 人模擬測試是本機測試，並非 Render 正式部署或 40 支實體手機測試的保證。正式活動前請用實際場地 Wi-Fi 與至少數支 iPhone/Android，做連線、觸控、投影及縮圈彩排，再逐步提升至 40 人。Render Free 閒置會休眠，開場前預先啟動並避免活動中更新程式；建議正式場次使用付費單一實例。
官方文件：
- https://render.com/docs/deploy-node-express-app
- https://render.com/docs/websocket
- https://render.com/docs/free
