import { useState, useEffect, useMemo } from 'react';
import HourlyTrendSection from './download/HourlyTrendSection';
import DistributionRow from './download/DistributionRow';
import DownloadKpiRow from './download/KpiRow';
import { nextUpdateTime, formatNextUpdate } from './updateTime';
import { formatNowWindow } from './dates';
import {
  buildAggregateSql,
  buildTodayRealtimeSummarySql,
  buildDaySummarySql,
  buildDistributionByWindowSql,
  buildLiteDistributionSql,
  buildLiteTop25Sql,
  buildNewestDateSql,
  HOURLY_TABLE,
} from './sql';
import {
  transformAggregate,
  transformTodayRealtime,
  transformDaySummary,
  transformDistributionByWindow,
  transformLiteDistribution,
  transformTop25Detail,
  transformNewestDate,
} from './transforms';
import { useSqlQuery, useSqlQueryV09 } from './queries';
import { useTop25DetailQuery } from './download/useDetailQuery';
import { TOP25_DETAIL_TABLES } from './download/columns';
import {
  WINDOW_TYPES,
  DISTRIBUTION_CHARTS,
  TYPE_FILTER_OPTIONS,
  PLATFORM_FILTER_OPTIONS,
  buildSliceStrokeColors,
  DISTRIBUTION_TYPE_LABELS,
} from './download/constants';

export default function DownloadStats() {
  const [selectedTable, setSelectedTable] = useState(HOURLY_TABLE);
  const [selectedWindow, setSelectedWindow] = useState(() => formatNowWindow('hour'));
  // 饼图 ↔ 明细表联动：两张饼图默认都选「全部」（平台 = APP+PC，小游戏 = distribution_type 1+2）
  const [platformFilter, setPlatformFilter] = useState(null);
  const [typeFilter, setTypeFilter] = useState(null);

  // 提示性文案，仅在渲染时计算一次（不轮询、不额外请求）
  const nowRef = new Date();
  // 追踪游戏下载趋势 / 日趋势 / 分布 / TopN 明细：cron「18 */2 * * *」（每 2 小时第 18 分钟）
  const nextUpdateLabelMin18 = `下次更新时间 ${formatNextUpdate(nextUpdateTime(18, nowRef))}`;
  // 分布饼图 + TopN 明细也跟随 18 分钟这一批
  const windowUpdateLabel = nextUpdateLabelMin18;

  const hotListQuery = useSqlQuery('taptap-hot-list-trend', buildAggregateSql, [], transformAggregate, { enabled: true });
  // 今日实时：SQLite 的 dws_taptap_download_summary_hourly 聚合当天，覆盖「今天」那一点
  const todayRealtimeQuery = useSqlQuery('taptap-today-realtime', buildTodayRealtimeSummarySql, [], transformTodayRealtime, {
    enabled: true,
    staleTime: 60 * 1000,
  });
  // KPI 的昨日 / 上周同日：走 MySQL（v09 接口）的 dws_taptap_download_v2_daily
  const daySummaryQuery = useSqlQueryV09('taptap-day-summary', buildDaySummarySql, [], transformDaySummary, {
    enabled: true,
    staleTime: 5 * 60 * 1000,
  });
  const distributionByWindowQuery = useSqlQuery('taptap-distribution-by-window', () => buildDistributionByWindowSql(selectedWindow), [selectedWindow], transformDistributionByWindow, { enabled: true });
  const newestDateQuery = useSqlQuery('taptap-newest-date', buildNewestDateSql, [], transformNewestDate);

  const top25DetailQueries = {
    platform: useTop25DetailQuery('platform', TOP25_DETAIL_TABLES.platform, selectedWindow, true, {
      // 全部 = APP+PC 全平台
      referFilter: platformFilter == null ? 'all' : platformFilter,
    }),
    gameType: useTop25DetailQuery('gameType', TOP25_DETAIL_TABLES.gameType, selectedWindow, true, {
      // 全部 = 全部小游戏（distribution_type IN (1,2)），不是「所有游戏类型」
      typeFilter: typeFilter == null ? 'all' : typeFilter,
    }),
  };

  // Lite 游戏：分布饼图 + Top25 明细（dws_taptap_lite_download_v1_hourly）
  const liteDistributionQuery = useSqlQuery(
    'taptap-lite-distribution',
    () => buildLiteDistributionSql(selectedWindow),
    [selectedWindow],
    transformLiteDistribution,
    { enabled: true }
  );
  const liteTop25Query = useSqlQuery(
    'taptap-lite-top25',
    () => buildLiteTop25Sql(selectedWindow, TOP25_DETAIL_TABLES.lite.limit),
    [selectedWindow],
    transformTop25Detail,
    { enabled: true, placeholderData: (prev) => prev }
  );

  // 明细按饼图选中项过滤（Top50 已在 SQL 里各取，这里只做客户端筛选）
  // 平台明细由 SQL 按饼图选中平台取 Top25，这里不再做客户端筛选
  const platformRows = top25DetailQueries.platform.data?.rows || [];

  // 小游戏表明细由 SQL 按饼图选中类型取 Top25，这里不再做客户端筛选
  const gameTypeRows = top25DetailQueries.gameType.data?.rows || [];

  // Lite 表明细（Top25）
  const liteRows = liteTop25Query.data?.rows || [];

  // 选中扇区加深色描边（其余留白缝），首屏就能看出默认选中了哪一项
  const platformLabels = distributionByWindowQuery.data?.platform?.labels || [];
  const gameTypeLabels = distributionByWindowQuery.data?.gameType?.labels || [];
  const platformStrokeColors = useMemo(
    () =>
      buildSliceStrokeColors(platformLabels, (label) => {
        if (platformFilter == null) return false;
        return platformFilter === (label.includes('APP') ? 'app' : 'pc');
      }),
    [platformLabels.join('|'), platformFilter] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const gameTypeStrokeColors = useMemo(
    () =>
      buildSliceStrokeColors(
        gameTypeLabels,
        (label) => typeFilter != null && DISTRIBUTION_TYPE_LABELS[typeFilter] === label
      ),
    [gameTypeLabels.join('|'), typeFilter] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // 两张饼图各自的联动配置
  const distFilters = {
    platform: { selected: platformFilter, setSelected: setPlatformFilter, options: PLATFORM_FILTER_OPTIONS, strokeColors: platformStrokeColors },
    gameType: { selected: typeFilter, setSelected: setTypeFilter, options: TYPE_FILTER_OPTIONS, strokeColors: gameTypeStrokeColors },
    // Lite 表无类型/平台维度，不做扇区筛选
    lite: { selected: null, setSelected: () => {}, options: [], strokeColors: null },
  };

  // 数据最新时间加载后，小时选项的统计窗口默认值同步到最新数据时间，避免数据更新期间空白
  useEffect(() => {
    if (selectedTable === HOURLY_TABLE && newestDateQuery.data) {
      setSelectedWindow(newestDateQuery.data);
    }
  }, [newestDateQuery.data, selectedTable]);

  return (
    <>
      <DownloadKpiRow
        realtime={todayRealtimeQuery.data}
        history={daySummaryQuery.data}
        loading={todayRealtimeQuery.isLoading || daySummaryQuery.isLoading}
        updateLabel={nextUpdateLabelMin18}
      />

      <HourlyTrendSection
        data={hotListQuery.data}
        loading={hotListQuery.isLoading}
        error={hotListQuery.error?.message}
        updateLabel={nextUpdateLabelMin18}
        activeHour={selectedWindow}
        onSelectHour={setSelectedWindow}
      />

      {/* 下载Top25明细查询条件 */}
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-white border-0 fw-semibold">下载Top25明细查询条件</div>
        <div className="card-body">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="text-muted small">窗口类型</span>
            {WINDOW_TYPES.map((w) => (
              <button
                key={w.table}
                type="button"
                className={`btn btn-sm ${selectedTable === w.table ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => {
                  setSelectedTable(w.table);
                  setSelectedWindow(w.granularity === 'hour' && newestDateQuery.data ? newestDateQuery.data : formatNowWindow(w.granularity));
                }}
              >
                {w.label}
              </button>
            ))}
            <span className="ms-3 text-muted small">统计窗口</span>
            {/* 只读：窗口值跟随最新数据时间自动同步，避免手输与数据不一致 */}
            <input
              type="text"
              className="form-control form-control-sm"
              style={{ width: 180, backgroundColor: '#F7F9FA', cursor: 'default' }}
              value={selectedWindow}
              readOnly
              aria-readonly="true"
              title="统计窗口跟随数据最新时间自动同步"
            />
            {/* 突出提示：柱子可点击切换窗口 */}
            <span
              className="ms-3 d-inline-flex align-items-center fw-semibold flex-shrink-0"
              style={{
                fontSize: 12,
                color: '#7A5C22',
                background: '#FFF9EC',
                border: '1px solid #F1E3C3',
                borderRadius: 8,
                padding: '4px 10px',
                whiteSpace: 'nowrap',
              }}
            >
              <i className="bi bi-hand-index-thumb me-1" />
              可以点击柱状图选择最近 24 小时的统计窗口数据
            </span>
          </div>
        </div>
      </div>

      {/* 分布饼图 + TopN 明细：两两一行（平台｜平台明细、小游戏｜小游戏明细、Lite游戏｜Lite游戏明细） */}
      {[
        ['platform', 'platform'],
        ['gameType', 'gameType'],
        ['lite', 'lite'],
      ].map(([distKey, tableKey]) => {
        const distChart = DISTRIBUTION_CHARTS.find((c) => c.key === distKey);
        const isLite = distKey === 'lite';
        const distData = isLite
          ? liteDistributionQuery.data?.lite
          : distributionByWindowQuery.data?.[distKey];
        return (
          <DistributionRow
            key={`${distKey}-${tableKey}`}
            distKey={distKey}
            tableKey={tableKey}
            dist={{
              title: distChart?.title,
              series: distData?.series,
              labels: distData?.labels,
              totalLabel: distData?.totalLabel,
              totalValue: distData?.totalValue,
              loading: isLite ? liteDistributionQuery.isLoading : distributionByWindowQuery.isLoading,
              error: isLite ? liteDistributionQuery.error?.message : distributionByWindowQuery.error?.message,
            }}
            filter={distFilters[distKey]}
            rows={isLite ? liteRows : tableKey === 'gameType' ? gameTypeRows : platformRows}
            trend={{
              metric:
                tableKey === 'platform'
                  ? platformFilter === 'pc'
                    ? 'pc_download_count'
                    : platformFilter === 'app'
                      ? 'app_download_count'
                      : 'download_count'
                  : 'download_count',
              label:
                isLite
                  ? 'Lite下载数'
                  : tableKey === 'platform'
                    ? platformFilter === 'pc'
                      ? 'PC下载数'
                      : platformFilter === 'app'
                        ? 'APP下载数'
                        : '总下载数'
                    : '小游戏下载数',
              day: String(selectedWindow || '').slice(0, 10),
              dataSource: isLite ? 'lite' : 'v2',
            }}
            updateLabel={windowUpdateLabel}
          />
        );
      })}
    </>
  );
}
