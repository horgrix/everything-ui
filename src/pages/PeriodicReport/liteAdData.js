/**
 * 定期报告 · TapTap 极速版 广告（Lite 广告）
 *
 * 数据表：`dws_taptap_lite_ad_landing_periodic_report`（MySQL v09，一行一个游戏）
 *   period_type = weekly / monthly / daily，period_key = 期（daily 为 YYYY-MM-DD）
 *   ad_views 为该期内该游戏的广告曝光次数
 * 坑：表里含一行 app_id = 0、app_name = '总计' 的合计行，所有查询都要 `app_id > 0` 排除，
 * 否则总量会翻倍、款数多 1、榜单第一名变成「总计」。
 *
 * 复用站内约定：直接走 `/api/v09/data/sql`，不新增后端接口。
 * 本期汇总 = 周期行按 app_id 聚合（广告曝光 / 有推广游戏款数），逐日趋势 = daily 行按天聚合。
 */
import { useQuery } from '@tanstack/react-query';
import { querySqlV09 } from '../../api/query';

const LITE_TABLE = 'dws_taptap_lite_ad_landing_periodic_report';
const ALLOWED_TYPES = new Set(['weekly', 'monthly']);

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** 各期总量 SQL（用于核心指标趋势 / 可用期数） */
export function buildLiteAdSeriesSql(periodType) {
  if (!ALLOWED_TYPES.has(periodType)) return '';
  return `
    SELECT
      period_key,
      SUM(COALESCE(ad_views, 0)) AS total
    FROM ${LITE_TABLE}
    WHERE period_type = ${quote(periodType)}
      AND app_id > 0
    GROUP BY period_key
    ORDER BY period_key
  `;
}

/** 各期总量行 → [{ period, label, value }] */
export function transformLiteAdSeries(rows, periodType) {
  return (rows || []).map((r) => {
    const key = String(r.period_key);
    const label = periodType === 'monthly' ? `${Number(key.slice(5, 7))}月` : `W${key.split('-')[1] || key}`;
    return { period: key, label, value: Number(r.total || 0) };
  });
}

/** 本期 Top N 广告榜 SQL（按游戏汇总广告曝光降序） */
export function buildLiteAdRankSql(periodType, periodKey, limit = 8) {
  if (!ALLOWED_TYPES.has(periodType) || !periodKey) return '';
  return `
    SELECT
      app_id,
      MAX(app_name) AS app_name,
      MAX(icon) AS icon_url,
      MAX(tags) AS tags,
      SUM(COALESCE(ad_views, 0)) AS ad_views
    FROM ${LITE_TABLE}
    WHERE period_type = ${quote(periodType)}
      AND period_key = ${quote(periodKey)}
      AND app_id > 0
    GROUP BY app_id
    HAVING SUM(COALESCE(ad_views, 0)) > 0
    ORDER BY ad_views DESC, app_id
    LIMIT ${Number(limit) || 8}
  `;
}

/** tags 列是 JSON 字符串数组 */
function parseTags(raw) {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // 非 JSON 时按逗号分段兜底
  }
  return raw.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
}

/** 榜单行 → [{ rankNo, appId, appName, icon, tags, value }] */
export function transformLiteAdRank(rows) {
  return (rows || []).map((r, index) => ({
    rankNo: index + 1,
    appId: r.app_id,
    appName: r.app_name || '',
    icon: r.icon_url || '',
    tags: parseTags(r.tags),
    value: Number(r.ad_views || 0),
  }));
}

/** 本期 / 上期汇总 SQL（period_key 用周期表自己的键：周报 2026-52，月报 2026-12） */
export function buildLiteAdPeriodSql(periodType, currentKey, prevKey) {
  if (!ALLOWED_TYPES.has(periodType) || !currentKey) return '';
  const keys = [currentKey, prevKey].filter(Boolean).map(quote).join(', ');
  return `
    SELECT
      period_key,
      SUM(COALESCE(ad_views, 0)) AS ad_total,
      COUNT(DISTINCT app_id) AS game_cnt,
      MAX(updated_at) AS updated_at
    FROM ${LITE_TABLE}
    WHERE period_type = ${quote(periodType)}
      AND period_key IN (${keys})
      AND app_id > 0
    GROUP BY period_key
  `;
}

/** 逐日趋势 SQL（daily 行按天聚合；范围含上期区间） */
export function buildLiteAdDailySql(startDay, endDay) {
  if (!startDay || !endDay) return '';
  return `
    SELECT
      period_key,
      SUM(COALESCE(ad_views, 0)) AS ad_total,
      COUNT(DISTINCT app_id) AS game_cnt
    FROM ${LITE_TABLE}
    WHERE period_type = 'daily'
      AND period_key >= ${quote(startDay)}
      AND period_key <= ${quote(endDay)}
      AND app_id > 0
    GROUP BY period_key
    ORDER BY period_key
  `;
}

const fmtDay = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const parseDay = (text) => {
  const [y, m, d] = String(text || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
};

/** 本期 / 上期 / 逐日 的时间范围（周报按 7 天连续推上一期；月报按上个月的日历月） */
export function liteAdRanges(meta, prevKey = null) {
  const start = parseDay(meta?.periodStart);
  const end = parseDay(meta?.periodEnd);
  if (!start || !end) return null;
  const dayMs = 24 * 60 * 60 * 1000;
  const spanDays = Math.round((end - start) / dayMs) + 1;
  let prevStart;
  let prevEnd;
  const monthly = meta?.periodType === 'monthly' && /^\d{4}-\d{2}$/.test(String(prevKey || ''));
  if (monthly) {
    const [y, m] = String(prevKey).split('-').map(Number);
    prevStart = new Date(y, m - 1, 1);
    prevEnd = new Date(y, m, 0);
  } else {
    prevEnd = new Date(start.getTime() - dayMs);
    prevStart = new Date(prevEnd.getTime() - (spanDays - 1) * dayMs);
  }
  return {
    start: fmtDay(start),
    end: fmtDay(end),
    prevStart: fmtDay(prevStart),
    prevEnd: fmtDay(prevEnd),
  };
}

/**
 * 汇总结果 → { current, previous, updatedAt }
 * 每项：{ adTotal, gameCnt, updatedAt }
 */
export function transformLiteAdPeriod(rows, currentKey, prevKey) {
  const list = rows || [];
  const pick = (key) => {
    if (!key) return null;
    const row = list.find((r) => String(r.period_key) === String(key));
    if (!row) return null;
    return {
      adTotal: Number(row.ad_total || 0),
      gameCnt: Number(row.game_cnt || 0),
      updatedAt: row.updated_at || null,
    };
  };
  const current = pick(currentKey);
  if (!current) return null;
  const previous = pick(prevKey);
  return { current, previous, updatedAt: current.updatedAt };
}

/** 逐日行 → DailyTrend 需要的 { unit, summable, distLabels, current, previous } */
export function transformLiteAdDaily(rows, meta, ranges, prevKey) {
  const currentPoints = [];
  const prevPoints = [];
  (rows || []).forEach((r) => {
    const day = parseDay(r.period_key);
    if (!day) return;
    const total = Number(r.ad_total || 0);
    const toDays = (from) =>
      Math.round((day - parseDay(from)) / (24 * 60 * 60 * 1000)) + 1;
    if (r.period_key >= ranges.start && r.period_key <= ranges.end) {
      currentPoints.push({ day: toDays(ranges.start), date: r.period_key, total });
    } else if (r.period_key >= ranges.prevStart && r.period_key <= ranges.prevEnd) {
      prevPoints.push({ day: toDays(ranges.prevStart), date: r.period_key, total });
    }
  });
  const sortPoints = (list) => list.sort((a, b) => a.day - b.day);
  return {
    unit: '次',
    summable: true,
    distLabels: {},
    current: { periodKey: meta.periodKey, points: sortPoints(currentPoints) },
    previous: { periodKey: prevKey || null, points: sortPoints(prevPoints) },
  };
}

/** 拉取 TapTap 极速版广告数据（汇总 + 逐日 + Top 8 榜单） */
export function useLiteAd(meta) {
  const periodType = meta?.periodType;
  const currentKey = meta?.periodKey || null;
  const prevKey = meta?.prevPeriodKey || null;
  const ranges = liteAdRanges(meta, prevKey);
  const enabled = ALLOWED_TYPES.has(periodType) && !!currentKey && !!ranges;

  const periodSql = enabled ? buildLiteAdPeriodSql(periodType, currentKey, prevKey) : '';
  const dailySql = enabled ? buildLiteAdDailySql(ranges.prevStart, ranges.end) : '';
  const rankSql = enabled ? buildLiteAdRankSql(periodType, currentKey, 8) : '';
  const seriesSql = enabled ? buildLiteAdSeriesSql(periodType) : '';

  const periodQuery = useQuery({
    queryKey: ['pr-lite-ad-period', periodType, currentKey, prevKey],
    queryFn: () => querySqlV09(periodSql).then((res) => res.data),
    enabled: enabled && !!periodSql,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const dailyQuery = useQuery({
    queryKey: ['pr-lite-ad-daily', ranges?.prevStart, ranges?.end],
    queryFn: () => querySqlV09(dailySql).then((res) => res.data),
    enabled: enabled && !!dailySql,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const seriesQuery = useQuery({
    queryKey: ['pr-lite-ad-series', periodType],
    queryFn: () => querySqlV09(seriesSql).then((res) => res.data),
    enabled: enabled && !!seriesSql,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const rankQuery = useQuery({
    queryKey: ['pr-lite-ad-rank', periodType, currentKey],
    queryFn: () => querySqlV09(rankSql).then((res) => res.data),
    enabled: enabled && !!rankSql,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const summary = periodQuery.data
    ? transformLiteAdPeriod(periodQuery.data, currentKey, prevKey)
    : null;
  const daily =
    dailyQuery.data && ranges && summary
      ? transformLiteAdDaily(dailyQuery.data, meta, ranges, prevKey)
      : null;

  return {
    summary,
    daily,
    series: seriesQuery.data ? transformLiteAdSeries(seriesQuery.data, periodType) : [],
    rankItems: rankQuery.data ? transformLiteAdRank(rankQuery.data) : [],
    rankLoading: rankQuery.isLoading,
    rankError: rankQuery.error || null,
    isLoading: periodQuery.isLoading || dailyQuery.isLoading,
    error: periodQuery.error || dailyQuery.error || null,
  };
}
