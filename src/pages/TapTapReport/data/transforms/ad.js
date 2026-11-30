/**
 * TapTap 广告数据转换（广告大盘 / 渠道明细 / 榜单）
 */

/**
 * 「本时段抓取到的广告」快照：按 grp（home / keyword / pc）分组，供悬停弹框里的三个表格使用。
 */
export function transformCurrentHourAdSnapshot(rows) {
  const out = { home: [], keyword: [], pc: [] };
  (rows || []).forEach((r) => {
    const bucket = out[r.grp];
    if (!bucket) return;
    bucket.push({ appId: r.app_id, appName: r.app_name || '', icon: r.icon || '', platform: r.platform || '' });
  });
  return out;
}

/**
 * 广告明细行（今日广告曝光明细 / 历史上的本周 TopN 同结构）：
 * 数字字段转 number，标签合并成数组，并算好总投放。行顺序由 SQL 保证。
 */
export function transformAdGameWeeklyTop(rows) {
  const num = (v) => (v === null || v === undefined ? 0 : Number(v) || 0);
  return (rows || []).map((r) => {
    const adViews = num(r.ad_views);
    const pcebidViews = num(r.pcebid_views);
    return {
      appId: r.app_id,
      appName: r.app_name,
      icon: r.icon || '',
      distributionType: r.distribution_type ?? null,
      tags: [r.tag_1, r.tag_2, r.tag_3].filter(Boolean),
      adViews,
      appAdViews: num(r.app_ad_views),
      pcAdViews: num(r.pc_ad_views),
      kwAdViews: num(r.kw_ad_views),
      pcebidViews,
      appPcebidViews: num(r.app_pcebid_views),
      pcPcebidViews: num(r.pc_pcebid_views),
      kwPcebidViews: num(r.kw_pcebid_views),
      totalPush: adViews + pcebidViews,
    };
  });
}

/** 广告曝光汇总行 → { appHome, appSearch, pcHome, pcSearch }（PC 搜索页未上线，恒 0） */
function exposureOf(row) {
  if (!row) return null;
  return {
    appHome: Number(row.app_home || 0),
    appSearch: Number(row.app_search || 0),
    pcHome: Number(row.pc_home || 0),
    pcSearch: 0,
    // 当日有广告曝光的 APP 款数（商业广告 + 资源互换任一 > 0）
    appCnt: Number(row.app_cnt || 0),
  };
}

/** 今日曝光（SQLite 当日累计）；当天还没有行时返回 null */
export function transformAdExposureToday(rows) {
  return exposureOf((rows || [])[0]);
}

/** 昨日 / 上周同日曝光（MySQL 日表）：{ yesterday, lastWeek } */
export function transformAdExposureHistory(rows, ref) {
  const base = ref instanceof Date ? ref : new Date();
  const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const dayOffset = (n) => fmt(new Date(base.getFullYear(), base.getMonth(), base.getDate() - n));
  const wanted = { [dayOffset(1)]: 'yesterday', [dayOffset(7)]: 'lastWeek' };
  const result = { yesterday: null, lastWeek: null };
  (rows || []).forEach((r) => {
    const key = wanted[String(r.crawled_at).slice(0, 10)];
    if (key) result[key] = exposureOf(r);
  });
  return result;
}

/**
 * 今日逐小时三渠道趋势 → { labels, byApp: { [appId]: { app: [], pc: [], kw: [] } } }
 * labels 为 00~当前小时（当前小时之后没有数据，不补点）；某小时没有命中记为 0。
 */
export function transformAdTodayHourlyTrend(rows, ref) {
  const base = ref instanceof Date ? ref : new Date();
  const lastHour = base.getHours();
  const labels = Array.from({ length: lastHour + 1 }, (_, i) => String(i).padStart(2, '0'));
  const empty = () => ({ app: Array(labels.length).fill(0), pc: Array(labels.length).fill(0), kw: Array(labels.length).fill(0) });
  const byApp = {};
  (rows || []).forEach((r) => {
    const appId = r.app_id;
    const hour = Number(r.hh);
    if (appId == null || !Number.isFinite(hour) || hour > lastHour) return;
    const bucket = (byApp[appId] = byApp[appId] || empty());
    const key = { app: 'app', pc: 'pc', kw: 'kw' }[r.ch];
    if (!key) return;
    bucket[key][hour] = Number(r.hits) || 0;
  });
  return { labels, byApp };
}

/** 今日行动量（下载 / 预约）→ { [appId]: { downloads, reserves } } */
export function transformAppTodayAction(rows) {
  const byApp = {};
  (rows || []).forEach((r) => {
    const appId = r.app_id;
    if (appId == null) return;
    const bucket = (byApp[appId] = byApp[appId] || { downloads: 0, reserves: 0 });
    const v = Number(r.v) || 0;
    if (r.kind === 'dl') bucket.downloads += v;
    else if (r.kind === 'rs') bucket.reserves += v;
  });
  return byApp;
}

/** 发布时间快照 → Set(已上线 appId)：released_time > 0 视为有发布时间 */
export function transformAppReleased(rows) {
  const released = new Set();
  (rows || []).forEach((r) => {
    const appId = r.app_id;
    const ts = Number(r.released_time) || 0;
    if (appId != null && ts > 0) released.add(appId);
  });
  return released;
}

/**
 * 【Android】首页广告位 CPM → 混合图数据
 * - labels：有 CPM 数据的小时（'HH:00'）
 * - appSeries：每个 app_id 一个堆叠柱系列（图例用 app_id，按个人 CPM 合计倒序）
 * - avg：每个小时的 flow_cpm 平均值（右轴折线），保留 2 位小数
 */
export function transformAndroidLandingCpm(rows) {
  const list = rows || [];
  const hours = [...new Set(list.map((r) => String(r.hh)))].sort();
  const labels = hours.map((h) => `${h}:00`);

  const byApp = new Map();
  list.forEach((r) => {
    const appId = r.app_id;
    if (appId == null) return;
    const key = String(appId);
    if (!byApp.has(key)) byApp.set(key, { key, appName: r.app_name || key, values: new Map() });
    byApp.get(key).values.set(String(r.hh), Number(r.cpm) || 0);
  });

  // 按今日 CPM 合计倒序，保证系列顺序与配色稳定
  const apps = [...byApp.values()].sort(
    (a, b) => [...b.values.values()].reduce((x, y) => x + y, 0) - [...a.values.values()].reduce((x, y) => x + y, 0),
  );

  const appSeries = apps.map((a) => ({
    key: a.key,
    appName: a.appName,
    data: hours.map((h) => (a.values.has(h) ? a.values.get(h) : null)),
  }));

  const avg = hours.map((h) => {
    const vals = list
      .filter((r) => String(r.hh) === h)
      .map((r) => Number(r.cpm))
      .filter((v) => Number.isFinite(v));
    if (!vals.length) return null;
    return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
  });

  return { labels, appSeries, avg, hasData: appSeries.length > 0 };
}
