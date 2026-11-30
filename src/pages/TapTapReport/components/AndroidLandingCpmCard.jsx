import ChartWrapper from '../../../components/charts/ChartWrapper';
import { AD_MATERIAL_COLORS } from '../../../utils/chart-theme';

/**
 * 【Android】首页广告位 CPM（今日）
 *
 * 数据：api/data/sql 查 SQLite `taptap_app_android_landing_ad_hourly`
 *      当天、is_ad='True' 或 pcebid='pcebid' 的命中行，按 (app_id, 小时) 聚合 flow_cpm。
 * 图形：混合图 —— 左轴每个 app_id 一根堆叠柱（图例即 app_id），右轴折线为该小时的 flow_cpm 平均（2 位小数）。
 *
 * @param {{labels:string[], appSeries:Array<{key:string,appName:string,data:Array<number|null>}>, avg:Array<number|null>, hasData:boolean}} data
 */
export default function AndroidLandingCpmCard({ data, loading = false, error = null, dayLabel = '' }) {
  const labels = data?.labels || [];
  const appSeries = data?.appSeries || [];
  const avg = data?.avg || [];

  // 柱系列颜色按 app 顺序取自全局色库；折线用深色区分
  const barColors = appSeries.map((_, i) => AD_MATERIAL_COLORS[i % AD_MATERIAL_COLORS.length]);
  const colors = [...barColors, '#232B33'];

  const series = [
    ...appSeries.map((a) => ({ name: a.key, type: 'bar', data: a.data })),
    { name: '小时平均 CPM', type: 'line', yAxisIndex: 1, data: avg },
  ];
  const strokeWidths = [...appSeries.map(() => 0), 2.5];
  const strokeDashArray = [...appSeries.map(() => 0), 4];

  return (
    <div className="card border-0 shadow-sm mb-4">
      <div className="card-header bg-white border-0">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="fw-semibold">【Android】首页广告位CPM</div>
          <span className="text-muted small">
            今日（{dayLabel}）· 左轴：各 app_id 的 flow_cpm（堆叠柱）· 右轴：该小时 flow_cpm 平均
          </span>
        </div>
        <div className="text-muted small mt-1">
          数据源 taptap_app_android_landing_ad_hourly（is_ad=&apos;True&apos; 或 pcebid=&apos;pcebid&apos;）；上游只对最新快照写入
          flow_cpm，未写入的小时不出柱子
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
        {!loading && !error && !data?.hasData && (
          <div className="text-center text-muted py-5">
            <i className="bi bi-inbox fs-1 d-block mb-2" />
            今日暂无 flow_cpm 数据
          </div>
        )}
        {!loading && !error && data?.hasData && (
          <>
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
                  { title: { text: 'flow_cpm' }, min: 0 },
                  {
                    opposite: true,
                    title: { text: '小时平均 CPM' },
                    min: 0,
                    labels: { formatter: (v) => Number(v).toFixed(2) },
                  },
                ],
                legend: {
                  position: 'bottom',
                  horizontalAlign: 'center',
                  fontSize: '10px',
                  itemMargin: { horizontal: 8, vertical: 2 },
                  markers: { size: 4 },
                },
                tooltip: {
                  shared: true,
                  intersect: false,
                  y: { formatter: (v) => (v == null ? '-' : Number(v).toFixed(2)) },
                },
              }}
            />
            {labels.length <= 1 && (
              <div className="text-muted small mt-2">
                <i className="bi bi-info-circle me-1" />
                目前只有 {labels[0] || '—'} 这一小时写了 flow_cpm，其他小时该字段为空，因此只有一组柱子；
                上游补齐后会自动按小时展开。
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
