/**
 * 定期报告 · TapTap 极速版 下载 业务线卡片
 *
 * 布局参考「TapTap 下载」（指标格 + 逐日趋势），数据来自 taptap_lite_download_periodic_report。
 * 表里只有按游戏的 download_count：给「下载总量」「下载游戏数」两个指标，没有分型 / 平台拆分。
 */
import { Panel, PanelHead, DeltaChip, NoteMark, fmtCompact, fmtFull, fmtDateTime } from './prKit';
import { DailyTrend } from './Sections';
import { useLiteDownload } from './liteData';

const LITE_META = { color: '#2C7A6B', icon: 'bi-lightning-charge', label: 'TapTap 极速版 下载' };

export default function LiteDownloadSection({ meta, isPartial = false }) {
  const { summary, daily, error } = useLiteDownload(meta);
  if (error && !summary) return null;
  if (!summary) return null;

  const cur = summary.current;
  const prev = summary.previous;
  const deltaPct = (value, base) =>
    prev && base && base > 0 ? ((value - base) / base) * 100 : null;

  const kpis = [
    {
      key: 'download_total',
      label: '下载总量',
      unit: '次',
      value: cur.downloadTotal,
      prevValue: prev?.downloadTotal ?? null,
      deltaPct: deltaPct(cur.downloadTotal, prev?.downloadTotal),
      note: 'TapTap 极速版（Lite）期内全部游戏下载量合计',
    },
    {
      key: 'game_cnt',
      label: '下载游戏数',
      unit: '款',
      value: cur.gameCnt,
      prevValue: prev?.gameCnt ?? null,
      deltaPct: deltaPct(cur.gameCnt, prev?.gameCnt),
      note: '期内有下载记录的极速版游戏款数（按 app_id 去重）',
    },
  ];

  return (
    <div className="pr-line-row pr-lite">
      <Panel className="pr-line">
        <PanelHead
          color={LITE_META.color}
          icon={LITE_META.icon}
          title={LITE_META.label}
          sub={`${kpis.length} 个指标 · 更新于 ${fmtDateTime(summary.updatedAt) || '—'}`}
        />
        <div className="pr-line-body">
          <div
            className="pr-line-metrics"
            style={{ '--metric-cols': Math.min(Math.max(kpis.length, 1), 4) }}
          >
            {kpis.map((kpi) => (
              <div className="pr-metric" key={kpi.key}>
                <div className="pr-metric-label">
                  {kpi.label}
                  <NoteMark note={kpi.note} />
                </div>
                <div className="pr-metric-row">
                  <span className="pr-metric-num" title={`${fmtFull(kpi.value)} ${kpi.unit}`}>
                    {fmtCompact(kpi.value)}
                  </span>
                  <span className="pr-metric-unit">{kpi.unit}</span>
                  {isPartial ? (
                    <span className="pr-metric-live" title="本期还没走完，累计值与整期不可比，所以不出环比">
                      本期未走完 · 不出环比
                    </span>
                  ) : (
                    <DeltaChip
                      pct={kpi.deltaPct}
                      unit={kpi.unit}
                      comparable
                      hasValue={kpi.value != null}
                      blocked={prev ? null : 'prev_missing'}
                      size="sm"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        {daily && daily.current?.points?.length > 0 && (
          <DailyTrend line={{ key: 'lite' }} daily={daily} color={LITE_META.color} />
        )}
      </Panel>
    </div>
  );
}
