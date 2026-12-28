import { useMemo } from 'react';
import DataTable from './DataTable';
import GameChannelTrendTip from './GameChannelTrendTip';
import { useSqlQuery } from '../queries';
import { buildAdLiteTodayDetailSql, buildAdLiteTodayHourlyTrendSql } from '../sql';
import { transformLiteAdTodayDetail, transformAdLiteTodayHourlyTrend } from '../transforms';
import { APP_AD_TAG_COLORS, GameIcon, PercentBar, taptapAppUrl } from '../shared';
import { formatNumber } from '../../../utils/formatters';

/** OneSearch 线索查询路由（站内相对路径，用 APPID 拼 q 参数） */
const ONESEARCH_REPORT_PATH = '/one-search/report';

/** 今日日期（YYYY-MM-DD），用于副标题展示 */
function formatDayLabel() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Lite 广告详细趋势的系列定义（单系列） */
const LITE_AD_TREND_SERIES = [{ key: 'lite', name: 'Lite广告', color: '#2C7A6B' }];

/**
 * 【广告大盘】Lite今日广告曝光明细列配置
 * 表里只有 ad_views（商业 AD 曝光）与 tags（JSON 数组），无游戏类型 / 资源互换列。
 */
const LITE_AD_COLUMNS = [
  {
    header: '游戏类型',
    align: 'center',
    width: '8%',
    accessor: (r) => r.gameType || '',
    help: 'Lite 明细全部归为「Lite游戏」（数据源无 distribution_type 列）',
    render: (r) =>
      r.appId === '-' ? (
        <span className="text-muted">-</span>
      ) : (
        <span className="badge" style={{ backgroundColor: '#2C7A6B', color: '#fff', fontWeight: 500 }}>
          {r.gameType}
        </span>
      ),
  },
  {
    header: 'APPID',
    width: '10%',
    accessor: (r) => r.appId,
    render: (r) =>
      r.appId === '-' ? (
        <span className="text-muted">-</span>
      ) : (
        <a
          href={taptapAppUrl(r.appId)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-decoration-none"
          style={{ color: '#4361ee' }}
          title={`在 TapTap 打开 ${r.appName || ''}（APPID ${r.appId}）`}
        >
          {r.appId}
        </a>
      ),
  },
  {
    header: '游戏名称',
    width: '24%',
    accessor: (r) => r.appName,
    render: (r) => (
      <span className="d-inline-flex align-items-center gap-2" title={r.appName || undefined} style={{ minWidth: 0 }}>
        {r.appId !== '-' && <GameIcon src={r.icon} size={20} alt={r.appName ? `${r.appName} 图标` : ''} />}
        <span className="fw-semibold" style={{ whiteSpace: 'normal', lineHeight: 1.3 }}>{r.appName || '-'}</span>
      </span>
    ),
  },
  {
    header: '标签',
    width: '19%',
    accessor: (r) => r.tags.join(' '),
    render: (r) => (
      <div className="d-flex flex-wrap gap-1">
        {r.tags.length === 0 && <span className="text-muted">-</span>}
        {r.tags.map((tag, i) => (
          <span key={`${tag}-${i}`} className="badge" style={{ backgroundColor: APP_AD_TAG_COLORS[`tag${i + 1}`], color: '#fff' }}>{tag}</span>
        ))}
      </div>
    ),
  },
  {
    header: '广告曝光',
    align: 'center',
    width: '11%',
    accessor: (r) => r.adViews,
    help: 'Lite 广告曝光次数（dws_taptap_lite_ad_landing_v1_daily.ad_views）；点表头可按数值排序',
    render: (r) => (
      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{formatNumber(r.adViews)}</span>
    ),
  },
  {
    header: '详细趋势',
    align: 'center',
    width: '6%',
    help: '今日逐小时 Lite 广告命中数折线（原始小时抓取表 taptap_lite_ad_landing_ios_v1_hourly）',
    render: (r) =>
      r.hourlyTrend ? (
        <GameChannelTrendTip
          appName={r.appName}
          trend={r.hourlyTrend}
          labels={r.hourlyLabels}
          seriesDefs={LITE_AD_TREND_SERIES}
          subtitle="Lite 广告逐小时命中数（taptap_lite_ad_landing_ios_v1_hourly）"
        />
      ) : (
        <span className="text-muted">-</span>
      ),
  },
  {
    header: '广告贡献度',
    align: 'center',
    width: '11%',
    help: '广告贡献度 = 本游戏今日 Lite 广告曝光 / 全站今日 Lite 广告曝光（按今日明细行合计）',
    render: (r) => <PercentBar value={r.share} color="#8FA3B0" />,
  },
  {
    header: 'OneSearch',
    align: 'center',
    width: '11%',
    help: '在 OneSearch 中查看该游戏的下载 / 在线 / 投放线索（新窗口打开报告页）',
    render: (r) =>
      r.appId === '-' ? (
        <span className="text-muted">-</span>
      ) : (
        <a
          href={`${ONESEARCH_REPORT_PATH}?q=${r.appId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-decoration-none d-inline-flex align-items-center gap-1"
          style={{ color: '#4361ee', fontSize: 12, whiteSpace: 'nowrap' }}
          title={`在 OneSearch 查询 ${r.appId} 的下载 / 在线 / 投放数据`}
        >
          <i className="bi bi-search" aria-hidden="true"></i>
          Search
        </a>
      ),
  },
];


/** 【广告大盘】Lite今日广告曝光明细（今日全部有曝光的 Lite 游戏，不设 TopN） */
export default function LiteAdOverviewCard() {
  const liteAdDetailQuery = useSqlQuery(
    'taptap-ad-lite-today-detail',
    buildAdLiteTodayDetailSql,
    [],
    transformLiteAdTodayDetail,
    { enabled: true, staleTime: 60 * 1000 },
  );
  const liteAdHourlyTrendQuery = useSqlQuery(
    'taptap-ad-lite-today-hourly-trend',
    buildAdLiteTodayHourlyTrendSql,
    [],
    transformAdLiteTodayHourlyTrend,
    { enabled: true, staleTime: 60 * 1000 },
  );

  const liteAdRows = useMemo(() => {
    const list = liteAdDetailQuery.data || [];
    const hourly = liteAdHourlyTrendQuery.data;
    const hourlyByApp = hourly?.byApp || {};
    const hourlyLabels = hourly?.labels || [];
    const totalViews = list.reduce((sum, r) => sum + (Number(r.adViews) || 0), 0);
    return list.map((r) => ({
      ...r,
      gameType: 'Lite游戏',
      hourlyTrend: hourlyByApp[r.appId] || null,
      hourlyLabels,
      share: totalViews > 0 ? (r.adViews / totalViews) * 100 : null,
    }));
  }, [liteAdDetailQuery.data, liteAdHourlyTrendQuery.data]);

  const liteAdTotalRow = useMemo(() => {
    if (!liteAdRows.length) return null;
    const totalViews = liteAdRows.reduce((sum, r) => sum + (Number(r.adViews) || 0), 0);
    return { appId: '-', appName: '合计', icon: '', tags: [], adViews: totalViews, share: 100 };
  }, [liteAdRows]);

  return (
    <div className="card border-0 shadow-sm mb-4">
      <div className="card-header bg-white border-0">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="fw-semibold">【广告大盘】Lite今日广告曝光明细</div>
        </div>
        <div className="d-flex align-items-center flex-wrap gap-2 mt-1">
          <span className="text-muted small">
            按「广告曝光」倒序，列出今日有曝光的全部 Lite 游戏；曝光 = Lite广告曝光(ad_views)
          </span>
          <span className="text-muted small">数据范围：今日（{formatDayLabel()}）· 共 {liteAdRows.length} 款</span>
        </div>
      </div>
      {liteAdDetailQuery.isLoading && <div className="card-body text-muted small">加载中…</div>}
      {liteAdDetailQuery.error && (
        <div className="card-body text-danger small">
          <i className="bi bi-exclamation-triangle me-1"></i>
          {liteAdDetailQuery.error.message}
        </div>
      )}
      {!liteAdDetailQuery.isLoading && !liteAdDetailQuery.error && (
        <DataTable rows={liteAdRows} columns={LITE_AD_COLUMNS} pageSize={10} totalRow={liteAdTotalRow} />
      )}
    </div>
  );
}
