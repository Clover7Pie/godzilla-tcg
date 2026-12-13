# 哥吉拉卡牌遊戲 — 組牌與網頁對戰

粉絲自製的哥吉拉卡牌遊戲（ゴジラ カードゲーム）網頁對戰，依綜合規則 ver. 1.07（2026-12-10）製作。
非官方產品，僅供學習交流。© TOHO CO., LTD. / Bushiroad

## 版本規則

版本號從 v0.1.0 開始。每次發布，在 `index.html` 更新頁首及 `js/app.js` 網址的版本號。瀏覽器分頁標題沿用頁首版本，程式網址的版號讓瀏覽器在更新後重新下載程式。

- 修正功能或調整介面時，版本號末位加一，例如 v0.1.3 升到 v0.1.4。
- 新增功能或卡片時，版本號中間位加一、末位歸零，例如 v0.1.3 升到 v0.2.0。同一版內同時有新增與修正時，套用這條規則。

## 線上遊玩

GitHub Pages：https://clover7pie.github.io/godzilla-tcg/ （啟用後）

## 卡表與起始牌組

- 全部 5 副起始牌組：SD01 哥吉拉 -1.0、SD02 平成・VS系列、SD03 赤哥吉拉、SD04 藍戴斯特洛伊亞、SD05 綠王者基多拉
- 每副：主牌組 50 張＋怪獸牌組 4 張（等級Ⅰ～Ⅳ各 1 張）
- 卡表收錄 564 組、1,272 個版本，提供 497 組繁中卡名和 483 組繁中效果，並列日文原文。
- 卡圖使用 Google Drive 公開縮圖或官網圖片，卡片詳情可切換異圖。
- 單機對戰 AI、P2P 真人對戰（WebRTC + PeerJS，房主權威式，4 位數房間碼）
- 投降、重開一局

## 規則引擎（1.07）

- 回合流程：開始（抽牌＝對手怪獸等級、捨棄上回合戰略卡、怒氣歸 0）→ 主要 → 擊退（擊退力合計 ≥ 威脅度）→ 結束（怪獸前進 1 格、手牌補至 5 張）
- 出交戰／戰略／怪獸（同等級＋同特徵／【強襲】）、捨怪獸卡得怒氣、進攻（捨 1 張手牌，前進 1 或 2 區）、主要階段開始時處理【進化】
- 進攻勝利（從區域 8 進攻，對手區域 8 無交戰卡阻擋）、擊退勝利（對手被擊退後，無法從怪獸牌組派出符合等級與特徵的新怪獸）
- 縱列、鄰接、前後關係、怒氣（威脅度＋5000／點）皆依規則實作
- 對戰引擎支援五副起始牌組與全部 564 組卡表卡片（原 306 組待補效果已於 Batch 1–7 全數實作，見 `card-effect-integration-audit.md`；2 組衍生物不能放入牌組）。對戰中會依卡文提供搜尋、進化、移動與多目標破壞的選擇。
- 構築會檢查【共鳴】的顏色和卡種限制、【君臨】的牌組位置、衍生物與同卡號的張數上限。開局前會再次檢查雙方牌組。

## 牌表：暫定

官方未公布每張卡的張數。此處牌表依 1.07 §6.1 重建（50 張、每卡號合計最多 4 張、進攻圖示 2 最多 10 張、顏色須與等級Ⅰ怪獸相同或為白色），
並經程式驗證全部合法。SD01／SD02 以非官方模擬器 Godzilla Sim 的起始牌表為底，刪除其自創卡 ESD01-016「熱線」（非官方卡；
同名效果的官方卡為 PR-004 放射熱線），以盒內卡補足。SD03～SD05 依官網卡表 SD03／SD04／SD05 圖片資料夾的商品卡池重建。
**正式牌表請以官方公布為準，使用者核對後再修正。**

## 資料來源

- 官網卡表 1272 張 JSON（卡號、卡名、種類、顏色、稀有度、日文效果、進攻圖示）
- 威脅度與擊退力的「+」依[官方卡表](https://godzilla-cardgame.com/cardlist/)各組代表卡的詳情欄位 `treat_2` 判定。`data/printed_stat_plus.json` 將有加號的卡組 ID 對應到官方詳情 ID。`build_phase2_data.py` 據此寫入 `stat_plus`，同組異圖共用標記。卡號末尾的「+」不參與判定。
- 等級／威脅度／擊退力／特徵：非官方模擬器 Godzilla Sim（hunterdurbin/godzilla-sim），已目視抽驗 8 張卡圖全數相符
- 卡圖：使用者提供的 Google Drive 公開資料夾 GZL（`drive_mapping.json`）
- 規則：綜合規則 ver. 1.07 PDF（`data/rules107.txt` 為文字抽出）

## 未完成／已知限制

- 卡片效果已全數接入對戰：原 306 組待補卡片於 Batch 1–7（v0.3.0–v0.9.0）全數完整實作，待補 0 組（見 `card-effect-integration-audit.md` 與 `data/effect_definitions.json`）。部分效果文有歧義者先照日文原文最合理讀法實作並標記於 `VERIFICATION.md` 待複核。
- 抽牌時若牌庫已空，將棄牌區重洗為新牌庫。兩者皆空時結束該次抽牌。
- P2P 已實作（房主執行引擎、狀態同步、遠端選擇），但本機無 WebRTC 環境，未做雙瀏覽器實測；請以兩台裝置實測
- AI 為啟發式（出牌、進化、進攻、怒氣），強度普通

## 本機開發

```sh
python3 -m http.server 8000   # 開啟 http://localhost:8000/
node test/simulate.js 30       # AI 對 AI 無頭測試（30 局）
node --test "test/*.test.js"   # 固定盤面與共用效果回歸測試
node --test test/battle-controls.browser.js  # 對戰操作測試，需安裝 Playwright 與 Chromium
```

網頁讀取 `data/cards.json` 和 `data/decks.json`。`data/phase1_cards.json` 提供起始牌組測試資料，`data/card_translations.json` 是兩份卡表共用的譯文來源，`data/expansion_effects.json` 記錄對戰引擎已支援的額外卡效，`data/effect_definitions.json` 記錄結構化效果定義（重建時由 `build_phase2_data.py` 合併進 `cards.json` 的 `effectDefinitions`）。取得同版本的日文官網匯出 JSON 後，依序執行 `python scripts/build_phase1_data.py <匯出檔>` 與 `python scripts/build_phase2_data.py <匯出檔>` 即可重建。

### 共用效果註冊

`new Game(cards, decks, { effectRules })` 接受以卡片 ID 為鍵的 JavaScript 效果清單。每條規則提供 `trigger` 和 `resolve(context, selection)`，可加上 `label`、`when(context)`、`canResolve(context)`、`choose(context)`。`context` 提供 `game`、`owner`、`card` 和 `event`。效果由應用程式註冊，卡表 JSON 繼續提供顯示資料。

`when` 在觸發時檢查，`canResolve` 在結算前檢查，玩家回答後會再檢查一次。`choose` 可沿用 `game.chooseCard` 或 `game.chooseArea`，回傳 `null` 或 `undefined` 便略過結算。效果可用 `drawCards`、`takeCard`、`gainRage` 等既有方法修改盤面。多個效果共用對戰的結算順序，`label` 會顯示在排序選項中。

| `trigger` | `event` 提供的資料 |
| --- | --- |
| `battle-appeared` | `area`、`evolved` |
| `monster-appeared` | `area`，適用於對戰中的怪獸登場 |
| `strategy-placed` | `slot`，從 0 開始 |
| `battle-destroyed` | `area`、`source`、`cause`，於破壞成功時觸發 |
| `monster-advanced` | `from`、`to`、`source`、`invasionCost`、`crushed`，每次成功前進一格各觸發一次 |
| `main-start`、`repel-start`、`end-start` | `player` 為回合玩家。雙方場上頂層卡片皆可註冊 |

可執行的範例見 `test/effect-rules.test.js`。

#### JSON 效果定義

卡表可為個別卡片提供非空的 `effectDefinitions` 陣列，內容須涵蓋這張卡要執行的效果。建立對局時，引擎會將這些定義接到共用結算佇列。未知欄位、觸發、動作或不合法的數值會在開局檢查時列出卡號與欄位。

每條定義包含 `trigger` 和依序執行的 `actions`，也可提供 `label`、`when`、`canResolve` 和 `select`。

- `when` 和 `canResolve` 中的條件需全部成立。條件可指定 `player`（`owner` 或 `opponent`）、`metric`（`handSize`、`monsterArea` 或 `rage`）和包含上下限的 `range`。亦可用 `event` 指定觸發資料的數值欄位（例如 `area` 或 `to`），與 `range` 比較。
- `select` 可指定 `hand-card` 或 `battle-area`，並依 `player` 和選填的 `grade` 篩選。手牌由持有者選擇。`optional: true` 時可略過。
- `draw`、`gain-rage`、`lose-rage` 和 `mill` 以 `player` 和正整數 `count` 指定對象及數量。`mill` 將牌庫頂置入棄牌區，牌庫張數不足時處理現有的牌。
- 規則使用 `select` 時，須以 `discard-selected` 或 `destroy-selected` 為第一個動作。略過、目標失效或第一個動作失敗時，後續動作停止結算。
- `search-deck` 和 `recover-discard` 從指定玩家的牌庫或棄牌區選一張加入手牌。選填的 `filter` 可按卡種 `kind`、特徵 `trait` 和等級範圍 `grade` 篩選。指定區域的持有者負責選牌，預設可以略過。搜尋會在選牌後重洗牌庫。
- `reveal-top` 公開牌庫頂 `count` 張並依 `filter` 提供選牌，預設有符合條件的卡就要選一張。`optional: true` 時可略過。`remainder` 指定剩下的公開卡留在牌庫頂（`keep`）、置入棄牌區（`discard`）或洗回牌庫（`shuffle`）。
