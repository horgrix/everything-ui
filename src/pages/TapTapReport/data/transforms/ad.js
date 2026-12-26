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

/** Lite 广告今日明细：tags 为 JSON 字符串数组，解析成数组；adViews 转 number */
export function transformLiteAdTodayDetail(rows) {
  const parseTags = (raw) => {
    if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      // 非 JSON 时按逗号分段兜底
    }
    return raw.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  };
  return (rows || []).map((r) => ({
    appId: r.app_id,
    appName: r.app_name || '',
    icon: r.icon || '',
    tags: parseTags(r.tags),
    adViews: Number(r.ad_views || 0),
  }));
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

/**
 * Lite 今日逐小时广告趋势 → { labels, byApp: { [appId]: { lite: [] } } }
 * labels 为 00~当前小时；某小时没有命中记为 0。
 */
export function transformAdLiteTodayHourlyTrend(rows, ref) {
  const base = ref instanceof Date ? ref : new Date();
  const lastHour = base.getHours();
  const labels = Array.from({ length: lastHour + 1 }, (_, i) => String(i).padStart(2, '0'));
  const byApp = {};
  (rows || []).forEach((r) => {
    const appId = r.app_id;
    const hour = Number(r.hh);
    if (appId == null || !Number.isFinite(hour) || hour < 0 || hour > lastHour) return;
    const bucket = (byApp[appId] = byApp[appId] || { lite: Array(labels.length).fill(0) });
    bucket.lite[hour] = Number(r.hits) || 0;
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
 * 【Android】首页广告位 CPM → 折线图数据
 * labels：有 CPM 数据的小时（'HH:00'）；values：该小时 flow_cpm 平均（2 位小数）
 */
export function transformAndroidLandingCpm(rows) {
  const list = [...(rows || [])].sort((a, b) => String(a.hh).localeCompare(String(b.hh)));
  return {
    labels: list.map((r) => `${r.hh}:00`),
    values: list.map((r) => (r.cpm == null ? null : Number(r.cpm))),
    hasData: list.length > 0,
  };
}

/**
 * 【Android】首页广告位 position 分布 → 堆叠柱数据
 * labels：小时（'HH:00'）；series：[{ position, data: 每小时该 position 的命中数 }]
 * 缺失的小时补 0（堆叠图里就是没有那段）。
 */
export function transformAndroidLandingPosition(rows) {
  const list = rows || [];
  const hours = [...new Set(list.map((r) => String(r.hh)))].sort();
  const positions = [...new Set(list.map((r) => Number(r.position)))].sort((a, b) => a - b);

  // key = `hh-position` → { cnt, appName, icon, cpm }（每个 position 每小时只有一个占位 app）
  const cellMap = new Map();
  list.forEach((r) => {
    cellMap.set(`${r.hh}-${Number(r.position)}`, {
      cnt: Number(r.cnt) || 0,
      appName: r.app_name || '',
      icon: r.icon || '',
      cpm: r.cpm == null ? null : Number(r.cpm),
    });
  });

  return {
    labels: hours.map((h) => `${h}:00`),
    hours,
    series: positions.map((pos) => ({
      position: pos,
      data: hours.map((h) => cellMap.get(`${h}-${pos}`)?.cnt ?? 0),
      // 与 data 一一对应，供 tooltip 展示 app + flow_cpm
      meta: hours.map((h) => cellMap.get(`${h}-${pos}`) || null),
    })),
    hasData: positions.length > 0,
  };
}
