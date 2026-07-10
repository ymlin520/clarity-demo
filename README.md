# clarity-demo

Microsoft Clarity UX 行為洞察儀表板，依照 [clarity-skill](https://github.com/ymlin520/clarity-skill) 的
「後端拉資料 → 正規化 JSON → 共用前端渲染器」架構產生，改用 Node.js 實作（本機沒有 PHP）。

- `template.html` — 深色 UX-ops 風格的前端外殼（沿用 clarity-skill 的設計語言）
- `data.json` — 正規化後的資料（目前是**示意資料**，因 Clarity API 每日配額已用完）
- `fetch-clarity.js` — 呼叫 Microsoft Clarity Data Export API，把回應正規化寫回 `data.json`
- `build.js` — 把 `data.json` 灌進 `template.html`，輸出 `index.html`
- `.env` — 本機專用，存放 `CLARITY_TOKEN` / `CLARITY_PROJECT_ID`（已加入 `.gitignore`，不會被推上 GitHub）

## 換成真實資料

Clarity Data Export API **每個專案每天只能打 10 次**，且只能抓最近 1–3 天的資料，所以流程分兩步、
不是即時 fetch：

```bash
node fetch-clarity.js   # 打一次 Clarity API，寫入 data.json
node build.js            # 把 data.json 灌進 index.html
```

`.env` 已經填好目前的 `CLARITY_TOKEN`（專案 `o1trrqein8`）。今天配額已用完（`429 Exceeded daily limit`），
配額重置後（Clarity 以 UTC 計算每日額度）重新執行上面兩個指令即可。

## 本機預覽

```bash
npx serve . -l 8790
```

或在 `.claude/launch.json` 已加入 `clarity-demo` 設定，可直接用 Claude Code 的 preview 工具啟動。

## 注意事項

- `recordings` 目前固定是空的：Clarity Data Export API 不會回傳錄影連結，儀表板會改顯示一個連到
  Clarity 後台專案頁面的連結，讓使用者自己去看真實錄影。
- 不要把 `CLARITY_TOKEN` 貼進 `template.html` 或 `index.html`，一律只留在 `.env`（前端拿到的是已經
  正規化、不含 token 的 `data.json` 內容）。
