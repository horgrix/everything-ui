import { useEffect, useState } from 'react';
import ChartWrapper from '../../../components/charts/ChartWrapper';
import { AD_MATERIAL_COLORS } from '../../../utils/chart-theme';

/**
 * 【Android】首页广告位CPM（今日混合图）
 *
 * 数据：api/data/sql 查 SQLite `taptap_app_android_landing_ad_hourly`（当天，is_ad='True' 或 pcebid='pcebid'）
 *   - positionData：按 (小时, position) 统计命中条数 → 左 Y 轴堆叠柱（每个 position 一个系列）
 *   - data：按小时求 flow_cpm 平均 → 右 Y 轴折线（只有它走右轴）
 *
 * @param {{labels:string[], values:Array<number|null>, hasData:boolean}} data 每小时平均 CPM
 * @param {{labels:string[], series:Array<{position:number,data:number[]}>, hasData:boolean}} positionData 各 position 每小时命中数
 */
export default function AndroidLandingCpmCard({
  data,
  positionData,
  loading = false,
  error = null,
  dayLabel = '',
  appId = '',
  onApplyAppId = () => {},
}) {
  // 输入框是草稿，点「Filter」或回车才真正触发查询
  const [draft, setDraft] = useState(appId);
  useEffect(() => setDraft(appId), [appId]);

  const labels = positionData?.labels || data?.labels || [];
  const posSeries = positionData?.series || [];
  // 平均 CPM 只有部分小时有值（上游只写最新快照）：按小时对齐到图表的 labels，
  // 否则折线会按数组下标画到 00:00、01:00 这些错误的位置
  const avgByLabel = new Map((data?.labels || []).map((label, i) => [label, data?.values?.[i] ?? null]));
  const avg = labels.map((label) => (avgByLabel.has(label) ? avgByLabel.get(label) : null));
  const hasAvg = avg.some((v) => v != null);
  const hasData = posSeries.length > 0 || hasAvg;

  // 左轴：每个 position 一个堆叠柱系列（只用左 Y 轴 0）；右轴：平均 CPM 折线（1）
  // 折线放最前：Apex 在「堆叠柱 + 第二 Y 轴」下会把折线之后的柱系列错挂到右轴，
  // 折线在前时柱系列都留在左轴
  const series = [
    { name: '平均 CPM', type: 'line', yAxisIndex: 1, data: avg },
    ...posSeries.map((s) => ({
      name: `position ${s.position}`,
      type: 'bar',
      yAxisIndex: 0,
      data: s.data,
    })),
  ];
  const colors = ['#232B33', ...posSeries.map((_, i) => AD_MATERIAL_COLORS[i % AD_MATERIAL_COLORS.length])];

  // 显式给定两轴上限：左轴按「每小时 position 堆叠合计」的最大值，右轴按平均 CPM 放大 20%，
  // 避免 Apex 在「堆叠柱 + 右轴折线」下把范围算到另一条轴上
  const stackTotals = labels.map((_, i) => posSeries.reduce((sum, s) => sum + (Number(s.data[i]) || 0), 0));
  const leftMax = Math.max(5, Math.ceil(Math.max(...stackTotals, 0) / 5) * 5);
  const avgVals = avg.filter((v) => v != null);
  const rightMax = Math.max(1, Math.ceil(Math.max(...avgVals, 0) * 1.2));
  const strokeWidths = [2.5, ...posSeries.map(() => 0)];
  const strokeDashArray = [4, ...posSeries.map(() => 0)];

  return (
    <div className="card border-0 shadow-sm mb-4">
      <div className="card-header bg-white border-0">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="fw-semibold">【Android】首页广告位CPM</div>
          <span className="text-muted small">
            今日（{dayLabel}）· 左轴 position 堆叠柱 / 右轴每小时平均 CPM · 悬停柱子看具体 position
          </span>
        </div>
        <div className="text-muted small mt-1">
          {appId ? `当前仅看 APP_ID ${appId}` : '当前为全站（所有 APP）'} · 数据源
          taptap_app_android_landing_ad_hourly（is_ad=&apos;True&apos; 或 pcebid=&apos;pcebid&apos;）；上游只对最新快照写入
          flow_cpm，未写入的小时没有折线点
        </div>
        {/* 查询条件：留空 = 全站，填 APP_ID = 只看该应用；点 Filter 才查询 */}
        <div className="ad-cpm-filter d-flex flex-wrap align-items-center gap-2 mt-3">
          <label
            htmlFor="ad-cpm-appid"
            className="fw-semibold mb-0"
            style={{ fontSize: 13, color: '#232B33', minWidth: 62 }}
          >
            APP_ID
          </label>
          <input
            id="ad-cpm-appid"
            type="text"
            inputMode="numeric"
            className="form-control"
            placeholder="留空为整体"
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onApplyAppId(draft.trim());
            }}
            style={{ width: 190, height: 36, fontSize: 13, borderRadius: 8 }}
          />
          <button
            type="button"
            className="btn btn-sm text-white fw-semibold"
            onClick={() => onApplyAppId(draft.trim())}
            style={{
              background: '#0d6efd',
              borderColor: '#0d6efd',
              height: 36,
              paddingLeft: 18,
              paddingRight: 18,
              borderRadius: 8,
            }}
          >
            Filter
          </button>
          {appId && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              style={{ height: 36, borderRadius: 8 }}
              onClick={() => onApplyAppId('')}
              title="清空 APP_ID，回到全站"
            >
              清除
            </button>
          )}
        </div>
      </div>
      <div className="card-body">
        {loading && <div className="text-muted small">加载中…</div>}
        {!loading && error && (
          <div className="text-danger small">
            <i className="bi bi-exclamation-triangle me-1" />
            {error}
          </div>
        )}
        {!loading && !error && !hasData && (
          <div className="text-center text-muted py-5">
            <i className="bi bi-inbox fs-1 d-block mb-2" />
            {appId ? `APP_ID ${appId} 今日暂无广告位数据` : '今日暂无广告位数据'}
          </div>
        )}
        {!loading && !error && hasData && (
          <ChartWrapper
            type="bar"
            height={420}
            series={series}
            options={{
              chart: {
                type: 'bar',
                stacked: true,
                toolbar: { show: false },
                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
              },
              colors,
              plotOptions: { bar: { columnWidth: '45%', borderRadius: 2 } },
              dataLabels: { enabled: false },
              stroke: { width: strokeWidths, dashArray: strokeDashArray, curve: 'smooth' },
              markers: { size: 4, hover: { size: 7 } },
              fill: { opacity: 1 },
              xaxis: { type: 'category', categories: labels, labels: { rotate: -45 } },
              yaxis: [
                {
                  title: { text: 'position' },
                  min: 0,
                  max: leftMax,
                  // 用 seriesName 显式把柱系列绑到左轴（Apex 在堆叠 + 双轴下会误挂右轴）
                  seriesName: posSeries.map((p) => `position ${p.position}`),
                },
                {
                  opposite: true,
                  title: { text: '平均 CPM' },
                  min: 0,
                  max: rightMax,
                  seriesName: '平均 CPM',
                  labels: { formatter: (v) => Number(v).toFixed(2) },
                },
              ],
              // position 系列太多，图例收起来，改由悬停 tooltip 显示
              legend: { show: false },
              tooltip: {
                shared: false,
                intersect: true,
                custom: ({ series: allSeries, seriesIndex, dataPointIndex, w }) => {
                  const conf = w?.config?.series?.[seriesIndex] || {};
                  const isLine = conf.type === 'line';
                  const hour = labels[dataPointIndex] || '';
                  const raw = allSeries?.[seriesIndex]?.[dataPointIndex];

                  if (isLine) {
                    return `<div style="padding:6px 10px;font-size:12px;line-height:1.6;min-width:150px;">
                      <div style="font-weight:600;margin-bottom:4px;">${hour}</div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
                        <span>平均 CPM</span>
                        <span style="font-weight:600;">${raw == null ? '-' : Number(raw).toFixed(2)}</span>
                      </div>
                    </div>`;
                  }

                  // 柱：position N ｜ icon + app_name : flow_cpm
                  const posIdx = conf.name?.startsWith('position ') ? Number(conf.name.slice(9)) : null;
                  const seriesPos = posSeries.find((p) => p.position === posIdx);
                  const cell = seriesPos?.meta?.[dataPointIndex] || null;
                  const icon = cell?.icon
                    ? `<img src="${cell.icon}" width="16" height="16" style="border-radius:4px;object-fit:cover;flex-shrink:0;" />`
                    : '';
                  const cpm = cell?.cpm == null ? '-' : Number(cell.cpm).toFixed(2);

                  return `<div style="padding:6px 10px;font-size:12px;line-height:1.6;">
                    <div style="font-weight:600;margin-bottom:6px;">${hour}</div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:20px;">
                      <span style="font-weight:600;">position ${posIdx ?? '-'}</span>
                      <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;">
                        ${icon}
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;">${cell?.appName || '-'}</span>
                        <span style="color:#98a2ac;">:</span>
                        <span style="font-weight:600;">${cpm}</span>
                      </span>
                    </div>
                  </div>`;
                },
              },
            }}
          />
        )}
      </div>
    </div>
  );
}
