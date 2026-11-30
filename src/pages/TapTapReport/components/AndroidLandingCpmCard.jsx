import { useEffect, useState } from 'react';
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
export default function AndroidLandingCpmCard({
  data,
  loading = false,
  error = null,
  dayLabel = '',
  appId = '',
  onApplyAppId = () => {},
}) {
  // 输入框是草稿，点「Filter」或回车才真正触发查询
  const [draft, setDraft] = useState(appId);
  useEffect(() => setDraft(appId), [appId]);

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
          {appId ? `当前仅看 APP_ID ${appId}` : '当前为全站（所有 APP）'} · 数据源 taptap_app_android_landing_ad_hourly
          （is_ad=&apos;True&apos; 或 pcebid=&apos;pcebid&apos;）；上游只对最新快照写入 flow_cpm，未写入的小时没有点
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
        {!loading && !error && !data?.hasData && (
          <div className="text-center text-muted py-5">
            <i className="bi bi-inbox fs-1 d-block mb-2" />
            {appId ? `APP_ID ${appId} 今日暂无 flow_cpm 数据` : '今日暂无 flow_cpm 数据'}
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
