import LineChart from '../../../components/charts/LineChart';

/**
 * 【Android】首页广告位CPM（今日折线）
 *
 * 数据：api/data/sql 查 SQLite `taptap_app_android_landing_ad_hourly`
 *      当天、is_ad='True' 或 pcebid='pcebid' 的命中行，按小时求 flow_cpm 平均值（2 位小数）。
 * 图形：单条折线，x=小时，y=该小时平均 CPM。
 *
 * @param {{labels:string[], values:Array<number|null>, hasData:boolean}} data
 */
export default function AndroidLandingCpmCard({ data, loading = false, error = null, dayLabel = '' }) {
  const labels = data?.labels || [];
  const values = data?.values || [];

  const tooltipCustom = ({ series, dataPointIndex }) => {
    const label = labels[dataPointIndex] || '';
    const value = series?.[0]?.[dataPointIndex];
    return `<div style="padding:6px 10px;font-size:12px;line-height:1.7;">
      <div style="font-weight:600;margin-bottom:4px;">${label}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
        <span>平均 CPM</span>
        <span style="font-weight:700;">${value == null ? '-' : Number(value).toFixed(2)}</span>
      </div>
    </div>`;
  };

  return (
    <div className="card border-0 shadow-sm mb-4">
      <div className="card-header bg-white border-0">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="fw-semibold">【Android】首页广告位CPM</div>
          <span className="text-muted small">今日（{dayLabel}）· 每小时 flow_cpm 平均</span>
        </div>
        <div className="text-muted small mt-1">
          数据源 taptap_app_android_landing_ad_hourly（is_ad=&apos;True&apos; 或 pcebid=&apos;pcebid&apos;）；上游只对最新快照写入
          flow_cpm，未写入的小时没有点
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
          <LineChart
            series={[{ name: '平均 CPM', data: values }]}
            height={360}
            colors={['#5C6B7A']}
            strokeWidth={2.5}
            markers={4}
            toolbar={false}
            xaxisOverrides={{ type: 'category', categories: labels, labels: { rotate: -45 } }}
            yaxisOverrides={{
              min: 0,
              title: { text: '平均 CPM' },
              labels: { formatter: (v) => Number(v).toFixed(2) },
            }}
            legendOverrides={{ show: false }}
            tooltipCustom={tooltipCustom}
          />
        )}
      </div>
    </div>
  );
}
