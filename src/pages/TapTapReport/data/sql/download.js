import { recentDaysWhere, recentHoursWhere } from '../../dates';
import { HOURLY_TABLE, HOURLY_META_COLS } from './shared';

/**
 * 下载统计相关 SQL（v2 小时表明细 / 日表昨日与上周同日汇总 / 分布 / Top 明细）
 */

/** 近 24 小时增量（堆叠柱：商业 / 独立小游戏 / Maker小游戏），数据源 dws_taptap_download_v2_hourly */
export function buildAggregateSql() {
  const dateStr = recentHoursWhere(24);
  // 直接按分销类型从 v2 小时表聚合：负增量视为脏数据按 0 计，
  // 避免单条负值把整小时的 SUM 拉成负数、又被 HAVING 过滤掉（表现为「取不到最新数据」）
  const sum = (type) =>
    `SUM(CASE WHEN distribution_type = ${type} AND download_count > 0 THEN download_count ELSE 0 END)`;
  return `
    SELECT
      crawled_at,
      ${sum(0)} as biz_download_count,
      ${sum(1)} as mini_download_count,
      ${sum(2)} as tmk_download_count
    FROM ${HOURLY_TABLE}
    WHERE crawled_at >= '${dateStr}'
    GROUP BY crawled_at
    HAVING ${sum(0)} + ${sum(1)} + ${sum(2)} > 0
    ORDER BY crawled_at
  `;
}

/** Lite 近 24 小时增量（极速版统计用，数据源 dws_taptap_lite_download_summary_v1_hourly） */
export function buildLiteAggregateSql() {
  const dateStr = recentHoursWhere(24);
  const sum = `SUM(CASE WHEN download_count > 0 THEN download_count ELSE 0 END)`;
  return `
    SELECT crawled_at, ${sum} AS lite_download_count
    FROM ${LITE_HOURLY_TABLE}
    WHERE crawled_at >= '${dateStr}'
    GROUP BY crawled_at
    HAVING ${sum} > 0
    ORDER BY crawled_at
  `;
}

/** 构建追踪的游戏分布 SQL（小时窗口的统计时点；v2 小时表一行一个游戏） */
export function buildDistributionByWindowSql(windowStr) {
  return `
    SELECT
      crawled_at,
      COUNT(*) as trace_game_count,
      SUM(CASE WHEN pc_download_count > 0 THEN 1 ELSE 0 END) as pc_game_count,
      SUM(CASE WHEN app_download_count > 0 THEN 1 ELSE 0 END) as app_game_count,
      SUM(CASE WHEN distribution_type = 0 THEN 1 ELSE 0 END) as none_ai_game_count,
      SUM(CASE WHEN distribution_type IN (1, 2) THEN 1 ELSE 0 END) as ai_game_count,
      SUM(CASE WHEN distribution_type = 1 THEN 1 ELSE 0 END) as ai_none_maker_game_count,
      SUM(CASE WHEN distribution_type = 2 THEN 1 ELSE 0 END) as ai_maker_game_count
    FROM ${HOURLY_TABLE}
    WHERE crawled_at = '${windowStr}'
    GROUP BY crawled_at
    ORDER BY crawled_at
  `;
}

/**
 * 构建下载 TopN 明细 SQL（小时窗口的统计时点，数据源 v2 小时表：一行一个游戏）
 * opts: { limit, typeFilter, referFilter }
 * - referFilter: 'app' / 'pc' 只查该平台；'all' = APP+PC 全平台（按总下载数排序）
 * - typeFilter: distribution_type（1=独立小游戏、2=Maker小游戏）；'all' = 全部小游戏 IN (1,2)
 */
export function buildTop25DetailSql(windowStr, opts = {}) {
  const { limit = 25, typeFilter = null, referFilter = null } = opts;
  const referAll = referFilter === 'all';
  const referValue = referAll || referFilter == null ? null : String(referFilter);
  const typeAll = typeFilter === 'all';
  const typeValue = typeFilter == null || typeAll ? null : Number(typeFilter);
  const typeWhere = typeValue != null ? `distribution_type = ${typeValue}` : typeAll ? 'distribution_type IN (1, 2)' : null;

  // 平台列由 app/pc 下载数推断
  const referExpr = `CASE
          WHEN app_download_count > 0 AND pc_download_count > 0 THEN 'app+pc'
          WHEN pc_download_count > 0 THEN 'pc'
          WHEN app_download_count > 0 THEN 'app'
          ELSE '-'
        END`;

  // 指定平台：用该平台的下载数排序并作为「下载数」列
  if (referValue) {
    const referCol = referValue === 'pc' ? 'pc_download_count' : 'app_download_count';
    return `
      SELECT
        app_id,
        crawled_at,
        '${referValue}' as refer,
        distribution_type,
        total_download_count,
        ${referCol} as download_count,
        ${HOURLY_META_COLS}
      FROM ${HOURLY_TABLE}
      WHERE crawled_at = '${windowStr}'
        AND ${referCol} > 0
      ORDER BY ${referCol} DESC
      LIMIT ${limit}
    `;
  }

  // 指定游戏类型 / 全部小游戏 / 全平台：都按总下载数 download_count 排序
  const whereParts = [`crawled_at = '${windowStr}'`];
  if (typeWhere) whereParts.push(typeWhere);
  if (referAll) whereParts.push('download_count > 0');
  return `
    SELECT
      app_id,
      crawled_at,
      ${referExpr} as refer,
      distribution_type,
      total_download_count,
      download_count,
      ${HOURLY_META_COLS}
    FROM ${HOURLY_TABLE}
    WHERE ${whereParts.join(' AND ')}
    ORDER BY download_count DESC
    LIMIT ${limit}
  `;
}

/** Lite 游戏下载明细小时表（SQLite，一行一个游戏；无标签/类型/平台列） */
export const LITE_DETAIL_TABLE = 'dws_taptap_lite_download_v1_hourly';

/** Lite 游戏下载小时汇总表（SQLite，一行一个已入库小时） */
export const LITE_HOURLY_TABLE = 'dws_taptap_lite_download_summary_v1_hourly';

/** 今日实时汇总 SQL（SQLite 的 dws_taptap_download_v2_hourly，聚合当天已入库小时；负增量按 0 计） */
export function buildTodayRealtimeSummarySql(ref = new Date()) {
  const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const today = fmt(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()));
  const dayOffset = (n) => fmt(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - n));
  // Lite 下载数按天从小时表汇总（同一天多条小时记录求和，负值按 0 计）
  const liteDay = (day) =>
    `(SELECT SUM(CASE WHEN download_count > 0 THEN download_count ELSE 0 END)
      FROM ${LITE_HOURLY_TABLE}
      WHERE substr(crawled_at, 1, 10) = '${day}')`;
  // 与「追踪游戏下载趋势」同口径：走 v2 小时表明细，负增量按 0 计，
  // 避免单条负值把今日合计拉低（summary 表已被脏数据聚合进去，不用它）
  const sumPositive = (col) => `SUM(CASE WHEN ${col} > 0 THEN ${col} ELSE 0 END)`;
  // v2 小时表没有 mini/tmk 列，用 distribution_type + download_count 折算（负增量按 0）
  const sumType = (type) => `SUM(CASE WHEN distribution_type = ${type} AND download_count > 0 THEN download_count ELSE 0 END)`;
  return `
    SELECT
      MAX(crawled_at) AS latest_hour,
      ${sumPositive('app_download_count')} AS app_download_count,
      ${sumPositive('pc_download_count')} AS pc_download_count,
      ${sumType(1)} AS mini_download_count,
      ${sumType(2)} AS tmk_download_count,
      ${liteDay(today)} AS lite_download_count,
      ${liteDay(dayOffset(1))} AS lite_yesterday_download_count,
      ${liteDay(dayOffset(7))} AS lite_lastweek_download_count
    FROM dws_taptap_download_v2_hourly
    WHERE crawled_at >= '${today} 00'
      AND crawled_at <= '${today} 23'
  `;
}

/** Lite 今日补充指标（SQLite）：今日/昨日/上周同日的 Lite 游戏款数（下载小时表）、Lite 广告曝光量 & 推广游戏款数（Lite 广告日表） */
export function buildLiteTodayExtraSql(ref = new Date()) {
  const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const dayOffset = (n) => fmt(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - n));
  const days = { today: dayOffset(0), yesterday: dayOffset(1), lastWeek: dayOffset(7) };
  const dlGames = (day) =>
    `(SELECT CASE WHEN COUNT(*) = 0 THEN NULL
        ELSE COUNT(DISTINCT CASE WHEN app_id > 0 THEN app_id END) END
      FROM ${LITE_DETAIL_TABLE}
      WHERE substr(crawled_at, 1, 10) = '${day}')`;
  const adAgg = (day, expr) =>
    `(SELECT ${expr}
      FROM dws_taptap_lite_ad_landing_v1_daily
      WHERE crawled_at = '${day}' AND app_id > 0)`;
  const adViews = (day) => adAgg(day, 'SUM(CASE WHEN ad_views > 0 THEN ad_views ELSE 0 END)');
  const adApps = (day) =>
    adAgg(day, `CASE WHEN COUNT(*) = 0 THEN NULL ELSE COUNT(DISTINCT app_id) END`);
  return `
    SELECT
      ${dlGames(days.today)} AS dl_games_today,
      ${dlGames(days.yesterday)} AS dl_games_yesterday,
      ${dlGames(days.lastWeek)} AS dl_games_lastweek,
      ${adViews(days.today)} AS ad_views_today,
      ${adViews(days.yesterday)} AS ad_views_yesterday,
      ${adViews(days.lastWeek)} AS ad_views_lastweek,
      ${adApps(days.today)} AS ad_apps_today,
      ${adApps(days.yesterday)} AS ad_apps_yesterday,
      ${adApps(days.lastWeek)} AS ad_apps_lastweek
  `;
}

/**
 * 构建「昨日 / 上周同一天」的下载汇总 SQL（MySQL v09 的 dws_taptap_download_v2_daily）
 * 供 KPI 行（今日 + 昨日 + 上周）用；一次取两天，按 crawled_at 分组。
 * @param {Date} [ref] 参照时间（默认今天），用于算「昨日」「上周同日」
 */
export function buildDaySummarySql(ref = new Date()) {
  const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const dayOffset = (n) => fmt(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - n));
  const sumCol = (col) => `SUM(${col})`;
  const sumType = (type) => `SUM(CASE WHEN distribution_type = ${type} THEN download_count ELSE 0 END)`;
  return `
    SELECT
      crawled_at,
      ${sumCol('app_download_count')} AS app_download_count,
      ${sumCol('pc_download_count')} AS pc_download_count,
      ${sumType(1)} AS mini_download_count,
      ${sumType(2)} AS tmk_download_count
    FROM dws_taptap_download_v2_daily
    WHERE crawled_at IN ('${dayOffset(1)}', '${dayOffset(7)}')
    GROUP BY crawled_at
    ORDER BY crawled_at DESC
  `;
}

/** Lite 游戏分布（窗口内按 app_id 去重列出游戏，按下载数降序）——饼图按游戏数量统计，Top N + 其他 */
export function buildLiteDistributionSql(windowStr) {
  return `
    SELECT
      app_id,
      MAX(app_name) AS app_name,
      SUM(CASE WHEN download_count > 0 THEN download_count ELSE 0 END) AS download_count
    FROM ${LITE_DETAIL_TABLE}
    WHERE crawled_at = '${windowStr}'
    GROUP BY app_id
    ORDER BY download_count DESC
  `;
}

/** Lite 游戏下载 TopN 明细（窗口时点按游戏汇总，只要当日有下载的） */
export function buildLiteTop25Sql(windowStr, limit = 25) {
  const sum = `SUM(CASE WHEN download_count > 0 THEN download_count ELSE 0 END)`;
  return `
    SELECT
      app_id,
      MAX(app_name) AS app_name,
      MAX(icon) AS icon,
      MAX(total_download_count) AS total_download_count,
      ${sum} AS download_count,
      MAX(crawled_at) AS crawled_at
    FROM ${LITE_DETAIL_TABLE}
    WHERE crawled_at = '${windowStr}'
    GROUP BY app_id
    HAVING ${sum} > 0
    ORDER BY download_count DESC
    LIMIT ${limit}
  `;
}

/** Lite 游戏某日按小时的下载趋势（明细表趋势图标用） */
export function buildLiteAppHourTrendSql(appId, day) {
  const id = String(appId ?? '').trim();
  if (!/^\d+$/.test(id)) return `SELECT crawled_at, 0 as value FROM ${LITE_DETAIL_TABLE} WHERE 1 = 0`;
  return `
    SELECT crawled_at, SUM(CASE WHEN download_count > 0 THEN download_count ELSE 0 END) AS value
    FROM ${LITE_DETAIL_TABLE}
    WHERE app_id = ${id}
      AND crawled_at >= '${day} 00'
      AND crawled_at <= '${day} 23'
    GROUP BY crawled_at
    ORDER BY crawled_at
  `;
}

/**
 * 构建「某游戏某日按小时的下载趋势」SQL（明细表下载数后的趋势图标用）
 * @param {string|number} appId 游戏 ID
 * @param {string} day 日期，形如 2026-11-07（取统计窗口的日期部分）
 * @param {string} metric 取值列：app_download_count / pc_download_count / download_count
 */
export function buildAppHourTrendSql(appId, day, metric = 'download_count') {
  const id = String(appId ?? '').trim();
  const col = ['app_download_count', 'pc_download_count', 'download_count'].includes(metric) ? metric : 'download_count';
  if (!/^\d+$/.test(id)) return `SELECT crawled_at, 0 as value FROM ${HOURLY_TABLE} WHERE 1 = 0`;
  return `
    SELECT crawled_at, SUM(${col}) as value
    FROM ${HOURLY_TABLE}
    WHERE app_id = ${id}
      AND crawled_at >= '${day} 00'
      AND crawled_at <= '${day} 23'
    GROUP BY crawled_at
    ORDER BY crawled_at
  `;
}

/** 构建最新数据时间 SQL（用于避免数据更新期间空白） */
export function buildNewestDateSql() {
  const dateStr = recentDaysWhere(7);
  return `
    SELECT MAX(crawled_at) AS newest_datestr
    FROM ${HOURLY_TABLE}
    WHERE crawled_at >= '${dateStr}'
  `;
}
