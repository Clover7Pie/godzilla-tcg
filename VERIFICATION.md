# Phase 1 驗證紀錄（2026-12-10）

## 實測通過

- 引擎無頭測試 `node test/simulate.js 30`：30 局 AI 對 AI，0 錯誤；勝負皆為進攻勝利或擊退勝利；
  每局 9–17 回合；每回合後檢查卡片守恆（每方 54 張）與狀態不變量，全數通過。
  另跑過 20 局版本亦為 0 錯誤。
- 規則修正：1.07 勝敗條件無牌庫抽空（§1.2.1–1.2.4），已將初版的牌庫抽空判敗改為「抽不到就略過」。
- DOM 煙霧測試（jsdom，本地腳本內嵌＋fetch polyfill）：5 副牌組卡片、79 張卡表、
  選 SD03 開 AI 對戰、用人類 UI 操作（點手牌→點區域→結束主要階段）打完 5 回合、
  AI 以進攻勝利獲勝、卡片詳情彈窗＋異圖 1／2／3 切換、牌組頁 5 副，JavaScript 錯誤 0 個。
- 卡圖目視抽驗 8 張（SD01-001／004、SD02-013、SD03-005、BP01-075、SD04-004、BP02-047、SD05-002），
  等級／威脅度／擊退力／進攻圖示與模擬器數值 8/8 相符。
- Drive 主圖覆蓋率：79 張 Phase 1 卡的主要圖片 79/79 有驗證過的 Drive 縮圖 ID。
- 本機架站 `python3 -m http.server`：index.html、js、data 全部 HTTP 200。
- GitHub 推送後讀回驗證：`data/decks.json` 內容與本地一致；main 分支共 6 個 commit。

## 未實測

- P2P 雙瀏覽器實測：本機無 WebRTC 環境（Node 無 WebRTC，wrtc 安裝失敗；
  PeerJS 雲端伺服器 HTTPS 可達 200，WebSocket 握手在本機沙箱被擋）。
  程式已完整實作（房主權威式、狀態同步、遠端選擇、120 秒逾時改 AI 代選），請以兩台裝置實測。
- GitHub Pages：MCP 工具無開啟 Pages 的功能，未上線。需手動開啟（見 README／回報）。
- 以下效果未自動執行（卡面有文字說明）：SD01-012「怪獸登場時移動此卡」、
  BP01-059「被對手效果從手牌捨棄時登場」。

## 推送紀錄

- c5d989cb Phase 1: starter-deck web game (UI, rules engine, AI, P2P)
- b3f5737e Phase 1: card data (79 cards + ZH translations) and provisional starter decks
- cb062a65 Phase 1: data provenance (Drive mapping, sim stats, rules text) and headless AI test
