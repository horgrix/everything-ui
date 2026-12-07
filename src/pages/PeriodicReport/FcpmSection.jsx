/**
 * TapTap FCPM 块（最小实现，按后端已上线的 `data.fcpm` 形状）
 *
 * 数据位置：`/report` 返回的**顶层** `data.fcpm`（不是 lines[] 里的第五条线），
 * 所以不需要过滤 view.lines，也不会和 RankCard 配成一行。
 *
 * 形状（后端 2026-12-05 实测）：
 * {
 *   "available": true, "label": "TapTap FCPM", "isPartial": true,
 *   "kpis": [{ "key": "fcpm_sum", "label": "周总 flow_cpm", "unit": "",
 *              "value": 15104.96, "note": "累计进度量，不是价格量" }, ...],
 *   "breakdown": { "items": [{ "key": "二次元", "label": "二次元",
 *                              "value": 5863.83, "games": 14 }] },
 *   "daily": { "aggregate": "avg", "unit": "",
 *              "current": { "points": [{ "day": 1, "date": "2026-11-30",
 *                                        "total": 7.79, "samples": 189 }] },
 *              "previous": { "points": [] } }
 * }
 *
 * 只画三块：指标行、Top10 绝对值横条、日均单线。
 * 前端不算排序、不算占比、不算环比（只有一期，没东西可比）。
 */
import { useState } from 'react';
import ChartWrapper from '../../components/charts/ChartWrapper';
import { Panel, PanelHead, NoteMark, fmtCompact, fmtFull } from './prKit';

const COLOR = '#4F7C82';
// 坑位榜条数上限：首页广告位一直在扩张（21 → 27 → 60+），接口给全量、不截断，
// 截断只在这里做，数据涨上来不用再改后端。
const POSITION_LIMIT = 30;
// 分型拆解条数上限：接口的 breakdown.limit 现在是 12，这里再兜一次，
// 万一后端还停在 10 条（未发版）也不会把版式顶成两行以上。
const TAG_LIMIT = 12;
const ICON = 'bi-graph-up';
// 坑位内 tag 堆叠条的色阶：前三个沿用页面的分型色，后两个补相近调子，「其他」用灰
const STACK_COLORS = ['#5C7F8E', '#7E9B84', '#B99B72', '#8FA3B0', '#A9B4A0'];
const OTHER_COLOR = '#D8DFE3';

// 指标显示名（口径说明走 NoteMark 的 info 悬停，不占行内位置）
// 前缀「总 / AD / PCE」由 groups 拼上，所以这里只写四项数的名字
const KPI_LABEL = {
  fcpm_sum: 'FCPM 合计',
  fcpm_avg: 'FCPM 均值',
  fcpm_samples: '样本数量',
  fcpm_apps: '游戏款数',
};

export function FcpmSection({ fcpm, report, isPartial = false }) {
  // chips 选中的序列：'total' = 全部（tag='ALL'），其余是 tag 名
  const [dailyKey, setDailyKey] = useState('total');

  // 老接口 / 该期无数据：整块不出，不留空壳
  if (!fcpm || fcpm.available === false) return null;

  const kpis = (fcpm.kpis || []).filter((k) => !k.hidden && typeof k.value === 'number');
  // 三组四项数：「总」读 fcpm.kpis（= category 'all'），AD / PCE 读接口的 byCategory
  // （各自 category 的 tag='ALL' 行）。三组各是一套口径，**不能互相换算或相加**：
  // 合计的款数是去重值（ad 17 + pcebid 65 ≠ 73），样本与 flow_cpm 才可加。
  const groups = [
    { key: 'all', prefix: '总', kpis },
    ...(fcpm.byCategory || []).map((group) => ({
      key: group.key,
      prefix: group.label || String(group.key || '').toUpperCase(),
      kpis: (group.kpis || []).filter((k) => !k.hidden && typeof k.value === 'number'),
    })),
  ].filter((group) => group.kpis.length > 0);
  const metricCount = groups.reduce((acc, group) => acc + group.kpis.length, 0);
  // 「全站有推广游戏款数」从广告线的 kpi 现取（不写死数字，下周自己会变）。
  // 它只作为独立的一行脚注出现：塞进「游戏款数」的悬停里会让人误以为是本块的分母。
  const adApps = (report?.lines || [])
    .flatMap((l) => l.kpis || [])
    .find((k) => typeof k.label === 'string' && k.label.includes('有推广'))?.value;
  // 接口按 flow_cpm_sum 排好前 N（orderBy=flow_cpm_sum_desc），前端只截断、不重排
  const items = (fcpm.breakdown?.items || []).slice(0, TAG_LIMIT);
  const points = fcpm.daily?.current?.points || [];
  // 条长与右侧数值用「均值」：总值受期内广告位数量影响，没有指导性。
  // 接口给了 avg 就用 avg（sum / data_cnt），没给时退回 value，免得老接口整块空白。
  const metricOf = (it) => (typeof it.avg === 'number' ? it.avg : it.value);
  // 样本数优先用接口的 samples（= data_cnt）；没给就由 sum/avg 反推（两者都是接口给的，误差最多 ±1）。
  const samplesOf = (it) => {
    if (typeof it.samples === 'number') return it.samples;
    if (typeof it.value === 'number' && typeof it.avg === 'number' && it.avg > 0) {
      return Math.round(it.value / it.avg);
    }
    return null;
  };
  const fmt2 = (v) => (typeof v === 'number' ? v.toFixed(2) : '—');
  // 条形长度 = 该 tag 的 flow_cpm 之和 ÷ **全部 tag 行之和**。
  // 坑：不能拿 fcpm_sum（= tag='ALL' 那行）做分母——tag 会重叠，ALL 只有 1/3 大，
  // 除下去条会到 38%，而各 tag 加起来是 1000%+，看着就像「占了三分之一」。
  // 分母由接口给（breakdown.tagsTotal = Σ tag<>'ALL' 的 flow_cpm_sum）。
  const tagsTotal =
    typeof fcpm.breakdown?.tagsTotal === 'number'
      ? fcpm.breakdown.tagsTotal
      : items.reduce((acc, it) => acc + (it.value || 0), 0);
  const shareOf = (it) =>
    tagsTotal > 0 ? Math.min((it.value || 0) / tagsTotal, 1) : 0;
  // 条形长度 = 该 tag 的样本数 ÷ 周总样本数（kpis 里的 fcpm_samples，即 tag='ALL' 的 data_cnt）。
  // 与右侧「占比」是两个量：占比 = 流量份额，条形 = 样本（广告位）份额。
  const samplesKpi = (fcpm.kpis || []).find((k) => k.key === 'fcpm_samples');
  const totalSamples = typeof fcpm.samples === 'number' ? fcpm.samples : samplesKpi?.value;
  const sampleShareOf = (it) => {
    const s = samplesOf(it);
    if (typeof totalSamples !== 'number' || totalSamples <= 0 || typeof s !== 'number') return 0;
    return Math.min(s / totalSamples, 1);
  };
  const partial = isPartial || fcpm.isPartial === true;

  // 逐日趋势按「第 N 天」对齐本期与上期（两期起始日不同，按日历排会错位）：
  // 接口的 `daily.previous` 给了上期每天的值，但只有「全部」口径（dist/distSamples 只在本期给），
  // 所以选中某个 tag 时只画本期一条，不凭日历硬凑。
  const curPoints = points;
  const prevPoints = fcpm.daily?.previous?.points || [];
  const prevPeriodKey = fcpm.daily?.previous?.periodKey;
  const maxDay = Math.max(
    ...curPoints.map((p) => p.day || 0),
    ...prevPoints.map((p) => p.day || 0),
    0
  );
  const dayCategories = Array.from({ length: maxDay }, (_, i) => `第 ${i + 1} 天`);
  const byDay = (list) => new Map(list.map((p) => [p.day, p]));
  const curByDay = byDay(curPoints);
  const prevByDay = byDay(prevPoints);
  const valueAt = (point, key) => {
    if (!point) return null;
    const v = key === 'total' ? point.total : point.dist ? point.dist[key] : null;
    return typeof v === 'number' ? Number(v.toFixed(3)) : null;
  };
  // 整段没数据的曲线不挂（否则图例里多一个永远空的条目）
  const series = [
    { name: '本期', data: dayCategories.map((_, i) => valueAt(curByDay.get(i + 1), dailyKey)) },
    {
      name: prevPeriodKey ? `上期（${prevPeriodKey}）` : '上期',
      data: dayCategories.map((_, i) => valueAt(prevByDay.get(i + 1), dailyKey)),
    },
  ].filter((item) => item.data.some((v) => v != null));

  // chips 顺序用接口的 distTags（= breakdown 那份 Top10 顺序），不按当天值重排：
  // 否则切换日期时筹码会乱跳。没有 distTags 时退回「点里出现过的键」。
  const distTags = fcpm.daily?.distTags || [];
  const tagKeys = distTags.length
    ? distTags
    : Array.from(new Set(points.flatMap((p) => Object.keys(p.dist || {}))));

  // 每个点的样本量：全部用 samples，具体 tag 用 distSamples[tag]。
  // 不能拿 tag 的样本和「全部」比，也不能把 10 个 tag 的 distSamples 相加当分母（会重复计）。
  const sampleOfPoint = (p, key) =>
    key === 'total' ? p?.samples : p?.distSamples ? p.distSamples[key] : null;
  const keySamples = points.map((p) => sampleOfPoint(p, dailyKey));
  const maxKeySamples = Math.max(
    ...keySamples.map((s) => (typeof s === 'number' ? s : 0)),
    0
  );
  const lastKeySamples = keySamples[keySamples.length - 1];
  // 覆盖不全的日（11-30 那天 flow_cpm 才上线，只有 37.5% 的行有值）：日均偏低，不能当环比基准。
  const lowCoveragePoint = points.find(
    (p) => typeof p.cpmCoverage === 'number' && p.cpmCoverage < 0.999
  );
  // 最后一天是「进行中的半天」时标一句：按**当前选中序列自己**的样本量判
  const lastIncomplete =
    typeof lastKeySamples === 'number' &&
    maxKeySamples > 0 &&
    lastKeySamples < maxKeySamples * 0.7;

  const positions = fcpm.positions || [];

  // 排序完全由接口决定（orderBy=flow_cpm_sum_desc），前端不重排：
  // 一旦本地再排一次，以后接口改排序就会被静默盖掉，页面上看不出差别。
  const tagCount = fcpm.breakdown?.tagCount;

  const mainPanel = (
    <Panel className="pr-line">
      <PanelHead
        color={COLOR}
        icon={ICON}
        title={fcpm.label || 'TapTap FCPM'}
        sub={`${groups.length} 组 · ${metricCount} 个指标 · 广告位 flow_cpm 日均口径`}
      />

      {/* 指标在上、分型拆解整行在下面：base 的 .pr-line-body 是「左指标 / 右分型」两列，
          这里强制单列，因为这一块不像四条业务线那样右边有榜单要并排。 */}
      <div className="pr-line-body" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <div>
          {groups.map((group) => (
            <div
              className="pr-line-metrics pr-fcpm-metrics"
              key={group.key}
              style={{ '--metric-cols': 4 }}
            >
              {group.kpis.map((k) => (
                <div className="pr-metric" key={`${group.key}-${k.key}`}>
                  <div className="pr-metric-label">
                    {`${group.prefix} ${KPI_LABEL[k.key] || k.label}`}
                    {/* 口径说明收进 info 图标，悬停才显示，否则格子的标签会折行 */}
                    <NoteMark note={k.note} />
                  </div>
                  <div className="pr-metric-row">
                    <span className="pr-metric-num" title={`${fmtFull(k.value)} ${k.unit || ''}`}>
                      {fmtCompact(k.value)}
                    </span>
                    {k.unit ? <span className="pr-metric-unit">{k.unit}</span> : null}
                    {partial && k.deltaBlocked !== undefined && (
                      <span className="pr-metric-live" title="本期还没走完，累计值与整期不可比，所以不出环比">
                        本期未走完 · 不出环比
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        {typeof adApps === 'number' && (
          <div className="pr-metrics-note">
            本块只统计安卓首页落地页坑位；全站有推广 {adApps} 款（含 PC / 搜索 / 关键词位），两个口径不可直接相比。
          </div>
        )}

        {items.length > 0 && (
          <div className="pr-breakdown">
            <div className="pr-breakdown-head">
              <span className="pr-breakdown-title">分型拆解 · Top 12 Tag</span>
              <span className="pr-breakdown-note">
                {typeof tagCount === 'number' ? `共 ${tagCount} 个 tag · 取前 ${items.length}` : `取前 ${items.length}`}
                {' · '}条形＝样本数占周总样本
              </span>
            </div>
            <div className="pr-groupbars">
              {items.map((it) => (
                <div
                  className="pr-groupbar-row"
                  key={it.key}
                  // 左：tag | 样本 | 款数 | 均值；右：总数 | 占比。两段都按内容自适应。
                  style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto' }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      gap: 10,
                      color: '#5C6873',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ width: '8ch', textAlign: 'right' }}>{it.label || it.key}</span>
                    <span style={{ width: '4ch', textAlign: 'right' }}>{samplesOf(it) ?? '—'}</span>
                    <span style={{ width: '4ch', textAlign: 'right' }}>
                      {typeof it.games === 'number' ? `${it.games}款` : '—'}
                    </span>
                    <span style={{ width: '5ch', textAlign: 'right' }}>
                      {fmt2(metricOf(it))}
                    </span>
                  </span>
                  <span className="pr-groupbar-track">
                    <span
                      className="pr-groupbar-fill"
                      style={{
                        width: `${Math.max(sampleShareOf(it) * 100, 1)}%`,
                        background: COLOR,
                        opacity: 0.85,
                      }}
                      title={`${it.label || it.key}：样本 ${samplesOf(it) ?? '—'} ÷ ${totalSamples ?? '—'} = ${(
                        sampleShareOf(it) * 100
                      ).toFixed(1)}%`}
                    />
                  </span>
                  <span
                    style={{
                      display: 'inline-flex',
                      gap: 10,
                      justifyContent: 'flex-end',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span
                      style={{ width: '8ch', textAlign: 'right', fontWeight: 600, color: 'var(--pr-ink)' }}
                    >
                      {fmt2(it.value)}
                    </span>
                    <span style={{ width: '6ch', textAlign: 'right', color: COLOR }}>
                      {(shareOf(it) * 100).toFixed(1)}%
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <div className="pr-breakdown-note" style={{ lineHeight: 1.65 }}>
              同一行可计入多个 tag，分型合计大于总量，所以不按占比归一、也不相加。
            </div>
          </div>
        )}
      </div>

      {(curPoints.length > 0 || prevPoints.length > 0) && (
        <div className="pr-daily">
          <div className="pr-daily-head">
            <span className="pr-daily-title">
              逐日趋势 <span className="pr-breakdown-note">本期实线 / 上期虚线 · 日均 flow_cpm</span>
            </span>
            {tagKeys.length > 0 && (
              <div className="pr-daily-chips" role="tablist" aria-label="逐日趋势指标">
                {[{ key: 'total', label: '全部' },
                  ...tagKeys.map((k) => ({ key: k, label: k })),
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    role="tab"
                    aria-selected={dailyKey === chip.key}
                    className={dailyKey === chip.key ? 'is-active' : ''}
                    onClick={() => setDailyKey(chip.key)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="pr-daily-chart">
            <ChartWrapper
              type="line"
              height={176}
              series={series}
              options={{
                chart: {
                  id: `pr-fcpm-daily-${dailyKey}`,
                  type: 'line',
                  toolbar: { show: false },
                  zoom: { enabled: false },
                  fontFamily: 'inherit',
                  animations: { enabled: true, speed: 320 },
                  parentHeightOffset: 0,
                },
                colors: [COLOR, '#A7B0B8'],
                stroke: { curve: 'smooth', width: [2.4, 2], dashArray: [0, 5] },
                markers: { size: 3, strokeWidth: 1.6, strokeColors: '#fff', hover: { size: 5 } },
                dataLabels: { enabled: false },
                grid: {
                  borderColor: '#EDF0F2',
                  strokeDashArray: 3,
                  padding: { left: 8, right: 12, top: 0, bottom: 0 },
                },
                xaxis: {
                  // 用日期而不是「第 N 天」：月报里 daily 点可能只落在月末几天，
                  // 「第 30 天」这种标签会误导，日期本身在任何期型下都是准的。
                  categories: dayCategories,
                  type: 'category',
                  axisBorder: { show: false },
                  axisTicks: { show: false },
                  labels: { style: { colors: '#8A959E', fontSize: '10.5px' } },
                  tickAmount: Math.min(maxDay, 8),
                  tooltip: { enabled: false },
                },
                yaxis: {
                  tickAmount: 3,
                  labels: {
                    formatter: (v) => fmtCompact(v, 2),
                    style: { colors: '#A7B0B8', fontSize: '10px' },
                  },
                },
                legend: {
                  show: true,
                  position: 'top',
                  horizontalAlign: 'left',
                  fontSize: '10.5px',
                  markers: { size: 5 },
                  labels: { colors: '#7B8993' },
                  itemMargin: { horizontal: 8, vertical: 0 },
                },
                tooltip: {
                  theme: 'light',
                  shared: true,
                  intersect: false,
                  y: {
                    formatter: (v, opts) => {
                      // 两条线日期与样本量都不同（上期没有 distSamples），按 seriesIndex 分开取
                      const isCurrent = (opts?.seriesIndex ?? 1) === 0;
                      const p = (isCurrent ? curByDay : prevByDay).get((opts?.dataPointIndex ?? 0) + 1);
                      const d = p?.date ? `${p.date} ` : '';
                      // 「全部」用 samples，具体 tag 用 distSamples[tag]；两者不能互相代替。
                      // 选具体 tag 时再带一个「占当天样本总数」的比例（分母是该日 tag='ALL' 的 samples）。
                      const n = sampleOfPoint(p, dailyKey);
                      const dayTotal = p?.samples;
                      const share =
                        isCurrent &&
                        dailyKey !== 'total' &&
                        typeof n === 'number' &&
                        typeof dayTotal === 'number' &&
                        dayTotal > 0
                          ? ` · ${((n / dayTotal) * 100).toFixed(1)}%`
                          : '';
                      const s = typeof n === 'number' ? `（${n} 样本${share}）` : '';
                      return `${d}日均 ${fmtFull(v)}${s}`.trim();
                    },
                  },
                },
              }}
            />
          </div>
          <div className="pr-daily-foot">
            <span>
              本期 {points[0]?.date?.slice(5) || '—'}~{(points[points.length - 1]?.date || '').slice(5)}
              {prevPoints.length > 0 &&
                ` · 上期 ${prevPoints[0]?.date?.slice(5) || '—'}~${(prevPoints[prevPoints.length - 1]?.date || '').slice(5)}`}
            </span>
            <span>按「第 N 天」对齐（两期起始日不同）· 日均为每样本均值，与上面的「周总」不同口径，不可互相换算</span>
            {lastIncomplete && (
              <span style={{ color: '#9A7A35' }}>
                最后一天还没走完（样本 {lastKeySamples} vs 约 {maxKeySamples}），该点会偏低
              </span>
            )}
            {lowCoveragePoint && (
              <span style={{ color: '#9A7A35' }}>
                {lowCoveragePoint.date?.slice(5)} 只有 {(lowCoveragePoint.cpmCoverage * 100).toFixed(1)}%
                的行有 flow_cpm（字段当天才上线），该点日均偏低，不作环比基准
              </span>
            )}
          </div>
        </div>
      )}
    </Panel>
  );

  // 右侧坑位榜：接口没给 positions 时就只出左侧明细，不留空栏。
  if (!positions.length) return mainPanel;

  // 每个坑位的 tag 采样数构成（Top5 + 其他），用来画堆叠占比条
  const posTags = new Map(
    (fcpm.positionTags || []).map((row) => [row.position, row])
  );

  // 按坑位号升序取前 30 个位置（用户口径：Top 30 个位置，不是按均值取前 30）；
  // 坑位号本身有含义（第 2 位＝首页第一个广告位），排序键不用均值。
  const allPositions = [...positions].sort((a, b) => a.position - b.position);
  const list = allPositions.slice(0, POSITION_LIMIT);
  const truncated = allPositions.length > list.length;

  return (
    <div className="pr-line-row">
      {mainPanel}
      <Panel className="pr-line">
        <PanelHead
          color={COLOR}
          icon="bi-bar-chart-steps"
          title="坑位榜 · 按位置"
          sub={`首页广告位共 ${allPositions.length} 个坑位${
            truncated ? ` · 取前 ${POSITION_LIMIT}` : ''
          } · 按坑位号排序`}
        />
        <div style={{ padding: '2px 0' }}>
          {list.map((p, i) => (
            <div
              key={p.position}
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto minmax(0, 1fr) auto',
                alignItems: 'center',
                gap: 10,
                padding: '7px 16px',
                borderTop: i ? '1px solid var(--pr-hair)' : 'none',
                fontSize: 11.5,
                fontVariantNumeric: 'tabular-nums',
              }}
              title={(() => {
                const row = posTags.get(p.position);
                const base = `第 ${p.position} 位：均值 ${fmt2(p.avg)}`;
                if (row) {
                  return `${base} · tag 标注 ${row.samples}（坑位样本 ${row.positionSamples ?? '—'}，一行最多带 3 个 tag 所以标注量更大）`;
                }
                return p.pcebidPct != null
                  ? `${base} · 样本 ${p.samples ?? '—'} · 竞价位占比 ${p.pcebidPct}%`
                  : undefined;
              })()}
            >
              {/* 坑位号定宽 2ch 右对齐：「第 2 位」与「第 10 位」的个位对齐 */}
              <span style={{ color: '#5C6873', whiteSpace: 'nowrap' }}>
                第&nbsp;
                <span
                  style={{
                    display: 'inline-block',
                    width: '2ch',
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {p.position}
                </span>
                &nbsp;位
              </span>
              <span
                style={{ height: 8, borderRadius: 4, background: '#f3f6f7', overflow: 'hidden', display: 'flex' }}
              >
                {(() => {
                  const row = posTags.get(p.position);
                  // 有 positionTags 就画堆叠占比条（Top5 tag + 其他），否则退回 PCE 占比单条
                  if (row && Array.isArray(row.items) && row.items.length) {
                    // 分母 = 该坑位全部 tag 行的 data_cnt 合计（接口的 samples），
                    // 不是坑位样本数：一行最多带 3 个 tag，标注量约是坑位行数的 3 倍。
                    const total =
                      row.samples ||
                      row.items.reduce((a, t) => a + (t.samples || 0), 0) + (row.otherSamples || 0);
                    const segs = [
                      ...row.items.map((t, idx) => ({ ...t, color: STACK_COLORS[idx % STACK_COLORS.length] })),
                      ...(row.otherSamples ? [{ tag: '其他', samples: row.otherSamples, color: OTHER_COLOR }] : []),
                    ];
                    return segs.map((s) => {
                      // 接口给了 share 就直接用，不再自己除
                      const ratio =
                        typeof s.share === 'number' ? s.share : s.samples / (total || 1);
                      return (
                        <span
                          key={s.tag}
                          title={`${s.tag}：${s.samples} 标注量（${(ratio * 100).toFixed(1)}%）`}
                          style={{
                            display: 'block',
                            height: '100%',
                            width: `${Math.max(ratio * 100, 0.5)}%`,
                            background: s.color,
                          }}
                        />
                      );
                    });
                  }
                  return (
                    <span
                      style={{
                        display: 'block',
                        height: '100%',
                        width: `${Math.max(Math.min(p.pcebidPct || 0, 100), p.pcebidPct > 0 ? 2 : 0)}%`,
                        background: COLOR,
                        opacity: 0.85,
                      }}
                    />
                  );
                })()}
              </span>
              <span style={{ fontWeight: 600, color: 'var(--pr-ink)' }}>{fmt2(p.avg)}</span>
            </div>
          ))}
        </div>
        <div
          className="pr-breakdown-note"
          style={{ padding: '9px 16px', borderTop: '1px solid var(--pr-hair)', lineHeight: 1.65 }}
        >
          条长＝该坑位 Top5 tag 的标注量占比（剩余归其他）。分母是该坑位全部 tag 行的合计——一行最多带 3 个 tag，所以它大于坑位样本数，不是笔误；悬停看每个 tag 的标注量与百分比。按坑位号排序。
        </div>
      </Panel>
    </div>
  );
}

export default FcpmSection;
