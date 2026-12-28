import { useState, useEffect } from 'react';
import HourlyTrendSection from './download/HourlyTrendSection';
import DistributionRow from './download/DistributionRow';
import LiteAdOverviewCard from './components/LiteAdOverviewCard';
import DownloadKpiRow from './download/KpiRow';
import { nextUpdateTime, formatNextUpdate } from './updateTime';
import { formatNowWindow } from './dates';
import {
  buildLiteAggregateSql,
  buildTodayRealtimeSummarySql,
  buildLiteTodayExtraSql,
  buildLiteDistributionSql,
  buildLiteTop25Sql,
  buildNewestDateSql,
  HOURLY_TABLE,
} from './sql';
import {
  transformLiteAggregate,
  transformTodayRealtime,
  transformLiteExtra,
  transformLiteDistribution,
  transformTop25Detail,
  transformNewestDate,
} from './transforms';
import { useSqlQuery } from './queries';
import { TOP25_DETAIL_TABLES } from './download/columns';
import { WINDOW_TYPES } from './download/constants';

const LITE_DIST_FILTER = { selected: null, setSelected: () => {}, options: [], strokeColors: null };


const WARN_BG = '#FFFAF0';
const WARN_BORDER = '#F2DFBC';
const WARN_ACCENT = '#B7791F';
const WARN_TEXT = '#5C4A2A';

/** 上游数据波动说明（放在近 24 小时趋势图上方） */
function LiteDataWarning() {
  const items = [
    {
      tag: '表现一',
      text: (
        <>
          在每日 <b>凌晨 2 点</b>数据会大幅度回滚，导致数据比昨日结束时低；每个游戏程度不同，有的游戏热度可能下降到只有原来的 <b>20%</b>。此原因未知，会导致 2 点的数据出现一个绝对值巨大的负值。
        </>
      ),
    },
    {
      tag: '表现二',
      text: (
        <>
          <b>2026-12-28 12 点</b>数据会大幅度恢复：每个游戏异常回滚的值又恢复了，而且看起来不仅仅是今天的数据，导致巨幅增幅。
        </>
      ),
    },
  ];
  return (
    <div
      role="note"
      style={{
        background: `linear-gradient(180deg, ${WARN_BG} 0%, #FFF5E4 100%)`,
        border: `1px solid ${WARN_BORDER}`,
        borderRadius: 14,
        padding: '14px 18px',
        marginBottom: 16,
        boxShadow: '0 1px 2px rgba(16,24,40,0.03)',
      }}
    >
      <div className="d-flex align-items-center flex-wrap gap-2">
        <span
          className="d-inline-flex align-items-center justify-content-center flex-shrink-0"
          style={{ width: 26, height: 26, borderRadius: 8, background: '#FFEFD2', color: WARN_ACCENT, fontSize: 13 }}
        >
          <i className="bi bi-exclamation-triangle-fill" />
        </span>
        <span style={{ fontSize: 13.5, fontWeight: 650, color: WARN_TEXT }}>上游数据波动提醒</span>
        <span
          className="badge fw-normal"
          style={{ background: '#FFEFD2', color: WARN_ACCENT, fontSize: 11, fontWeight: 500, padding: '3px 8px' }}
        >
          异常数据暂不必理会
        </span>
        <span style={{ fontSize: 12, color: '#8A7550' }}>
          上游数据目前极其不稳定，以下两种异常属于上游数据问题，解读图表时请留意。
        </span>
      </div>

      <div className="d-flex flex-column" style={{ gap: 8, marginTop: 10 }}>
        {items.map((item) => (
          <div key={item.tag} className="d-flex align-items-start" style={{ gap: 10 }}>
            <span
              className="flex-shrink-0"
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: WARN_ACCENT,
                background: '#FFF3DE',
                border: '1px solid #F2DFBC',
                borderRadius: 6,
                padding: '2px 8px',
                lineHeight: 1.6,
                whiteSpace: 'nowrap',
              }}
            >
              {item.tag}
            </span>
            <span style={{ fontSize: 12.5, lineHeight: 1.75, color: WARN_TEXT }}>{item.text}</span>
          </div>
        ))}
      </div>

      <div
        className="d-flex align-items-start flex-wrap"
        style={{ gap: 8, marginTop: 10, paddingTop: 8, borderTop: '1px dashed #EDD9B5', fontSize: 12, color: '#7A6540', lineHeight: 1.7 }}
      >
        <i className="bi bi-info-circle" style={{ marginTop: 3 }} />
        <span>
          本欲屏蔽异常数据，但发现没有规律，故添加此说明：看到异常数据暂不必理会。目前合理值约 <b>50 万 / 天</b> 上下。
        </span>
      </div>
    </div>
  );
}

/**
 * TapTap极速版统计
 * - 今日 Lite 游戏下载数（今日实时 / 昨日 / 上周同日）
 * - 近 24 小时 Lite 下载趋势
 * - 追踪的游戏分布(Lite游戏) + 下载Top25明细(Lite游戏)
 * 数据源：SQLite dws_taptap_lite_download_summary_v1_hourly（今日）/ dws_taptap_lite_download_v1_hourly（趋势 / 分布 / 明细）
 */
export default function LiteStats() {
  const [selectedWindow, setSelectedWindow] = useState(() => formatNowWindow('hour'));

  const nowRef = new Date();
  const nextUpdateLabelMin18 = `下次更新时间 ${formatNextUpdate(nextUpdateTime(18, nowRef))}`;
  const windowUpdateLabel = nextUpdateLabelMin18;

  // 今日实时（只取 Lite 字段，复用同一 SQL）
  const todayRealtimeQuery = useSqlQuery('taptap-today-realtime', buildTodayRealtimeSummarySql, [], transformTodayRealtime, {
    enabled: true,
    staleTime: 60 * 1000,
  });
  // 今日补充指标：Lite 游戏款数 / 广告曝光量 / 广告推广游戏款数
  const todayExtraQuery = useSqlQuery('taptap-lite-today-extra', buildLiteTodayExtraSql, [], transformLiteExtra, {
    enabled: true,
    staleTime: 60 * 1000,
  });
  // 近 24 小时 Lite 下载趋势
  const liteHotListQuery = useSqlQuery('taptap-lite-hot-list-trend', buildLiteAggregateSql, [], transformLiteAggregate, { enabled: true });
  // 分布饼图 + Top25 明细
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
  const newestDateQuery = useSqlQuery('taptap-newest-date', buildNewestDateSql, [], transformNewestDate);

  // 统计窗口默认同步到最新数据时间，避免数据更新期间空白
  useEffect(() => {
    if (newestDateQuery.data) setSelectedWindow(newestDateQuery.data);
  }, [newestDateQuery.data]);

  const liteRows = liteTop25Query.data?.rows || [];
  const distData = liteDistributionQuery.data?.lite;

  return (
    <>
      <DownloadKpiRow
        variant="lite"
        realtime={todayRealtimeQuery.data}
        extra={todayExtraQuery.data}
        loading={todayRealtimeQuery.isLoading || todayExtraQuery.isLoading}
        updateLabel={nextUpdateLabelMin18}
      />

      <LiteDataWarning />

      <HourlyTrendSection
        title="追踪极速版游戏下载趋势 — 近24小时（增量）"
        data={liteHotListQuery.data}
        loading={liteHotListQuery.isLoading}
        error={liteHotListQuery.error?.message}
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
                className={`btn btn-sm ${w.table === HOURLY_TABLE ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => setSelectedWindow(newestDateQuery.data || formatNowWindow(w.granularity))}
              >
                {w.label}
              </button>
            ))}
            <span className="ms-3 text-muted small">统计窗口</span>
            <input
              type="text"
              className="form-control form-control-sm"
              style={{ width: 180, backgroundColor: '#F7F9FA', cursor: 'default' }}
              value={selectedWindow}
              readOnly
              aria-readonly="true"
              title="统计窗口跟随数据最新时间自动同步"
            />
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

      {/* 分布饼图 + TopN 明细（Lite游戏） */}
      <DistributionRow
        distKey="lite"
        tableKey="lite"
        dist={{
          title: '追踪的游戏分布(Lite游戏)',
          series: distData?.series,
          labels: distData?.labels,
          totalLabel: distData?.totalLabel,
          totalValue: distData?.totalValue,
          loading: liteDistributionQuery.isLoading,
          error: liteDistributionQuery.error?.message,
        }}
        filter={LITE_DIST_FILTER}
        rows={liteRows}
        trend={{
          metric: 'download_count',
          label: 'Lite下载数',
          day: String(selectedWindow || '').slice(0, 10),
          dataSource: 'lite',
        }}
        updateLabel={windowUpdateLabel}
      />

      {/* 广告大盘：Lite 今日广告曝光明细（原在 TapTap广告统计，现移到极速版统计） */}
      <LiteAdOverviewCard />
    </>
  );
}
