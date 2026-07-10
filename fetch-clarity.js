// Pulls real data from the Microsoft Clarity Data Export API and writes data.json
// in the schema template.html expects. Run `node build.js` afterwards to regenerate index.html.
//
// Usage:
//   CLARITY_TOKEN=xxx CLARITY_PROJECT_ID=o1trrqein8 node fetch-clarity.js
// or create a .env file (see .env.example) and this script will read it.
//
// NOTE: Clarity's Data Export API allows only 10 requests per project per day,
// and only returns data for the last 1-3 days. This script makes a single request.

const fs = require('fs');
const path = require('path');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile();

const TOKEN = process.env.CLARITY_TOKEN;
const PROJECT_ID = process.env.CLARITY_PROJECT_ID || 'o1trrqein8';
const NUM_OF_DAYS = process.env.CLARITY_NUM_OF_DAYS || '3';
const SITE = process.env.CLARITY_SITE || '';

if (!TOKEN) {
  console.error('Missing CLARITY_TOKEN. Set it as an env var or in a local .env file (see .env.example).');
  process.exit(1);
}

const RANGE_LABEL = { '1': '近 1 天', '2': '近 2 天', '3': '近 3 天' }[NUM_OF_DAYS] || `近 ${NUM_OF_DAYS} 天`;

// Builds UX recommendations from the metrics actually computed for this run, instead of
// always emitting the same two boilerplate cards — a card only appears when its metric
// is actually nonzero (or scroll depth is genuinely low), so "0 次" never masquerades as advice.
function buildRecommendations({ rangeLabel, rageClicks, deadClicks, quickBacks, excessiveScroll, scriptErrors, errorClicks, avgScrollDepth, topPage }) {
  const recs = [];

  if (quickBacks > 0) {
    recs.push({
      priority: quickBacks >= 3 ? 'high' : 'medium',
      title: '使用者秒退（Quick Back）偏高，檢查落地頁與流量來源是否匹配',
      detail: `過去${rangeLabel}偵測到 ${quickBacks} 次 quick back：使用者進站後很快就返回上一頁，通常代表落地頁內容與搜尋/廣告/社群貼文的預期不符。建議對照「來源分布」與「熱門頁面排行」，優先檢查流量最大的到達頁（${topPage}）標題與內容是否對得上進站來源的期待。`,
    });
  }

  if (rageClicks > 0 || deadClicks > 0) {
    recs.push({
      priority: rageClicks > deadClicks ? 'high' : 'medium',
      title: '檢查 Rage/Dead Click 集中的頁面與元素',
      detail: `過去${rangeLabel}偵測到 ${rageClicks} 次 rage click、${deadClicks} 次 dead click，建議優先檢查「問題頁面排行」中排名前幾的頁面，是否有元素看起來可點卻沒有反應、或需要重複點擊才有效果。`,
    });
  }

  if (scriptErrors > 0 || errorClicks > 0) {
    recs.push({
      priority: 'high',
      title: '排查腳本錯誤與點擊錯誤',
      detail: `偵測到 script error ${scriptErrors} 次、error click ${errorClicks} 次，建議至瀏覽器 console 或 Clarity 後台的錄影重播確認實際情境，避免功能性錯誤影響轉換。`,
    });
  }

  if (excessiveScroll > 0) {
    recs.push({
      priority: 'medium',
      title: '過度捲動（Excessive Scroll）偏高，檢查關鍵內容是否埋太深',
      detail: `偵測到 ${excessiveScroll} 次 excessive scroll，代表部分使用者需要滑很久才能找到想要的內容，建議檢查主要 CTA 或重點內容是否可以往上移。`,
    });
  }

  if (avgScrollDepth > 0 && avgScrollDepth < 50) {
    recs.push({
      priority: 'medium',
      title: '平均捲動深度偏低，多數使用者沒看到頁面下半部',
      detail: `平均捲動深度僅 ${avgScrollDepth}%，代表多數工作階段沒有滑到頁面下半部內容，若重要資訊或 CTA 放在下方，建議往上調整或加強上半部的吸引力。`,
    });
  }

  if (!recs.length) {
    recs.push({
      priority: 'low',
      title: '目前未偵測到明顯 UX 異常訊號',
      detail: `過去${rangeLabel}的 rage/dead click、quick back、excessive scroll、script error 等指標都在正常範圍，可持續觀察後續資料趨勢。`,
    });
  }

  return recs;
}

async function main() {
  const url = `https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=${NUM_OF_DAYS}`;
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${TOKEN}`,
    },
  });

  const raw = await res.text();
  if (!res.ok) {
    console.error(`Clarity API returned HTTP ${res.status}: ${raw}`);
    if (res.status === 429) {
      console.error('Daily quota (10 requests/project/day) is exhausted. Try again after it resets.');
    }
    process.exit(1);
  }

  let metrics;
  try {
    metrics = JSON.parse(raw);
  } catch (e) {
    console.error('Clarity API did not return valid JSON:', raw.slice(0, 500));
    process.exit(1);
  }

  const byName = {};
  for (const block of metrics) {
    byName[block.metricName] = block.information || [];
  }

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const sumField = (rows, field) => rows.reduce((acc, r) => acc + num(r[field]), 0);
  const avgField = (rows, field) => (rows.length ? sumField(rows, field) / rows.length : 0);

  const traffic = byName['Traffic'] || [];
  const engagement = byName['EngagementTime'] || byName['Engagement Time'] || [];
  const scroll = byName['ScrollDepth'] || byName['Scroll Depth'] || [];
  const popularPages = byName['PopularPages'] || byName['Popular Pages'] || [];
  const deviceRows = byName['Device'] || [];
  const referrerRows = byName['ReferrerUrl'] || byName['ReferrerURL'] || byName['Referrer URL'] || [];

  const totalSessions = sumField(traffic, 'totalSessionCount');
  const totalBotSessions = sumField(traffic, 'totalBotSessionCount');
  const distinctUsers = sumField(traffic, 'distinctUserCount') || sumField(traffic, 'distantUserCount');
  const avgScrollDepth = Math.round(avgField(scroll, 'averageScrollDepth') || avgField(scroll, 'scrollDepth'));
  const avgEngagementSeconds = Math.round(avgField(engagement, 'totalTime') || avgField(engagement, 'averageEngagementTime'));

  const fmtDuration = (totalSeconds) => {
    const m = Math.floor(totalSeconds / 60);
    const s = Math.round(totalSeconds % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Use whichever count field the API actually included, without falling back to
  // rows.length — a real 0 (e.g. subTotal: "0") must stay 0, not become "1 row = 1 issue".
  const issueMetric = (rows) => {
    if (!rows.length) return 0;
    const field = 'subTotal' in rows[0] ? 'subTotal' : 'count' in rows[0] ? 'count' : null;
    return field ? sumField(rows, field) : 0;
  };

  const rageClicks = issueMetric(byName['RageClickCount'] || []);
  const deadClicks = issueMetric(byName['DeadClickCount'] || []);
  const quickBacks = issueMetric(byName['QuickbackClick'] || []);
  const excessiveScroll = issueMetric(byName['ExcessiveScroll'] || []);
  const scriptErrors = issueMetric(byName['ScriptErrorCount'] || []);
  const errorClicks = issueMetric(byName['ErrorClickCount'] || []);

  // NOTE: the Clarity Data Export API only returns Rage/Dead/Quickback/ExcessiveScroll as
  // site-wide totals (see issueCards below) — it does not break them down per page, so
  // problemPages only carries visit counts, not per-page issue counts.
  const problemPages = popularPages
    .map((r) => ({
      path: r.url || r.URL || r.Url || '',
      sessions: String(num(r.visitsCount ?? r.sessionsCount ?? r.subTotal)),
      note: '',
    }))
    .sort((a, b) => num(b.sessions) - num(a.sessions))
    .slice(0, 8);

  const deviceColors = { Mobile: '#63b9d1', Desktop: '#7c5cff', PC: '#7c5cff', Tablet: '#f5b84d' };
  const devicesTotal = sumField(deviceRows, 'sessionsCount') || 1;
  const segments = {
    devices: deviceRows.map((r) => ({
      label: r.name || 'unknown',
      value: Math.round((num(r.sessionsCount) / devicesTotal) * 100),
      color: deviceColors[r.name] || '#9cb1d1',
    })),
    sources: (() => {
      const total = sumField(referrerRows, 'sessionsCount') || 1;
      return referrerRows
        .map((r) => ({
          label: r.name || 'direct',
          value: Math.round((num(r.sessionsCount) / total) * 100),
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 6);
    })(),
    landingPages: popularPages
      .map((r) => ({
        label: r.url || r.URL || r.Url || '',
        value: num(r.visitsCount ?? r.sessionsCount ?? r.subTotal),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6),
  };

  const payload = {
    dashboardTitle: '使用者行為洞察儀表板',
    status: 'ok',
    statusLabel: '資料已同步',
    statusMessage: `Clarity 專案 ${PROJECT_ID} 的 UX 行為資料已完成更新（${RANGE_LABEL}）。`,
    site: SITE,
    projectId: PROJECT_ID,
    rangeLabel: RANGE_LABEL,
    summaryCards: [
      { label: '總工作階段', value: totalSessions.toLocaleString(), sub: `Clarity sessions（含機器人 ${totalBotSessions.toLocaleString()}）` },
      { label: '不重複使用者', value: distinctUsers.toLocaleString(), sub: 'Distinct users' },
      { label: '平均捲動深度', value: `${avgScrollDepth}%`, sub: 'Average scroll depth' },
      { label: '平均活躍時間', value: fmtDuration(avgEngagementSeconds), sub: 'Avg engagement time' },
    ],
    issueCards: [
      { label: 'Rage Clicks', value: String(rageClicks), tone: 'warn', hint: 'CTA 區塊與按鈕疑似卡住或預期落差' },
      { label: 'Dead Clicks', value: String(deadClicks), tone: 'warn', hint: '元素看起來可點，但沒有互動結果' },
      { label: 'Quick Backs', value: String(quickBacks), tone: 'bad', hint: '落地頁內容與搜尋/廣告期待不一致' },
      { label: 'Excessive Scroll', value: String(excessiveScroll), tone: 'neutral', hint: '重要 CTA 可能埋太深' },
    ],
    charts: {
      labels: [RANGE_LABEL],
      sessions: [totalSessions],
      rageClicks: [rageClicks],
      deadClicks: [deadClicks],
      quickBacks: [quickBacks],
      scrollDepth: [avgScrollDepth],
    },
    problemPages,
    recordings: [],
    segments,
    recommendations: buildRecommendations({
      rangeLabel: RANGE_LABEL,
      rageClicks,
      deadClicks,
      quickBacks,
      excessiveScroll,
      scriptErrors,
      errorClicks,
      avgScrollDepth,
      topPage: problemPages[0]?.path || '首頁',
    }),
    alerts: [],
  };

  fs.writeFileSync(path.join(__dirname, 'data.json'), JSON.stringify(payload, null, 2), 'utf8');
  console.log('Wrote data.json from live Clarity data. Run `node build.js` to regenerate index.html.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
