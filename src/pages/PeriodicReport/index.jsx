import { Fragment, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchPeriods, fetchReport, fetchReserve } from '../../api/periodic';
import { withCoreKpis, withLineLabels } from './coreKpis';
import { buildDownloadTrend, useSmallGameSeries, withSmallGame } from './distSeries';
import { normalizeReserve } from './reserve';
import { ReserveSection } from './ReserveSection';
import { FcpmSection } from './FcpmSection';
import LiteDownloadSection from './LiteDownloadSection';
import LiteAdSection from './LiteAdSection';
import { useLiteDownload } from './liteData';
import { useLiteAd } from './liteAdData';
import { Panel, Placeholder, fmtCutoff, fmtDateTime } from './prKit';
import {
  Cover,
  DownloadTrend,
  KpiGrid,
  LineBand,
  PlayerCards,
  QualitySection,
  RankCard,
  TrendSection,
} from './Sections';
import './periodic.css';

// 每条榜的条数按左侧明细的高度定：让两栏底部对齐，不靠拉高左卡硬撑
const RANK_LIMIT = { download: 12, ad: 13, online: 15 };

const TABS = [
  { key: 'weekly', label: '周报' },
  { key: 'monthly', label: '月报' },
];

/** 区块头：序号 + 标题 + 说明（报告式排版的小节标题） */
function SectionHead({ no, title, sub, right }) {
  return (
    <>
      <div className="pr-section-head">
        <div className="pr-section-title">
          <span className="pr-section-no">{no}</span>
          {title}
          {sub && <span className="pr-section-sub">{sub}</span>}
        </div>
        {right && <div className="pr-section-sub">{right}</div>}
      </div>
    </>
  );
}

function LoadingView() {
  return (
    <>
      <div className="pr-skeleton" style={{ height: 178, marginTop: 20, borderRadius: 20 }} />
      <div className="pr-kpi-grid" style={{ marginTop: 18 }}>
        {Array.from({ length: 10 }).map((_, index) => (
          <div className="pr-skeleton" key={index} style={{ height: 150 }} />
        ))}
      </div>
      <div className="pr-skeleton" style={{ height: 260, marginTop: 26 }} />
    </>
  );
}

/**
 * 定期报告（周报 / 月报）
 *
 * 一个期次一篇「刊」：
 *   封面（两个主数字 + 本期状态）→ 6 个核心指标卡（三款数 + 三总量，环比 + 迷你趋势）→ 趋势图 + 本期要点
 *   → 三条业务线明细（分型拆解）→ 重点游戏 → 榜单 → 数据质量与口径。
 *
 * 所有取值 / 上期 / 环比 / 可用期数 / 质量标记都来自 everything-api 的
 * `GET /api/v09/data/periodic/{periods,report,rank}`，页面不再直连数据库。
 */
export default function PeriodicReport() {
  const [params, setParams] = useSearchParams();
  const periodType = params.get('period') === 'monthly' ? 'monthly' : 'weekly';
  const keyParam = params.get('key') || undefined;

  const periodsQuery = useQuery({
    queryKey: ['pr-periods', periodType],
    queryFn: () => fetchPeriods(periodType),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const reportQuery = useQuery({
    queryKey: ['pr-report', periodType, keyParam || 'latest'],
    queryFn: () => fetchReport(periodType, keyParam),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  // 核心指标读哪 6 个数由 coreKpis.js 的口径清单定序（三款数 + 三总量），其余区块照用接口原值
  const report = useMemo(() => withCoreKpis(withLineLabels(reportQuery.data)), [reportQuery.data]);
  const meta = report?.meta;

  // 下载结构趋势（总量 / APP / PC / 小游戏）：小游戏逐期值接口暂未直接给，按需补拉各期
  const downloadPeriods = useMemo(
    () =>
      (report?.lines?.find((line) => line.key === 'download')?.kpis?.find((kpi) => kpi.key === 'download_total')?.trend || [])
        .filter((point) => point.value != null)
        .map((point) => point.period),
    [report]
  );
  const smallGame = useSmallGameSeries(report, periodType, downloadPeriods);
  const downloadTrend = useMemo(() => buildDownloadTrend(report, smallGame), [report, smallGame]);
  const view = useMemo(() => withSmallGame(report, downloadTrend), [report, downloadTrend]);

  // 预约的两项也进 01 核心指标：有新增预约的游戏（放在「有下载游戏款数」左边）、
  // 新增预约量（放在「下载总量」左边）。预约没有多期历史，所以不给趋势点。
  // 预约：优先用 /report 里的 reserve 块（一篇报告一次请求拿全）；后端若改成独立接口，
  // meta.reserveAvailable = true 时再补一次请求。两种都没有 → 这一节不出现，页面与改造前一致。
  const reserveInline = reportQuery.data?.reserve || null;
  const reserveQuery = useQuery({
    queryKey: ['pr-reserve', periodType, keyParam || 'latest'],
    queryFn: () => fetchReserve(periodType, keyParam),
    enabled: !reserveInline && reportQuery.data?.meta?.reserveAvailable === true,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 0,
  });
  const reserve = useMemo(
    () => normalizeReserve(reserveInline || reserveQuery.data, { periodType, meta: reportQuery.data?.meta }),
    [reserveInline, reserveQuery.data, periodType, reportQuery.data?.meta]
  );

  // 极速版两项核心指标（下载量 / 推广量）：数据来自各自的周期表（前端直查 v09 sql）
  const liteDownload = useLiteDownload(meta);
  const liteAd = useLiteAd(meta);

  const coreKpis = useMemo(() => {
    const list = [...(view?.coreKpis || [])];
    // beforeKey 支持数组：接口把「在线峰值」的键名换过一次（online_peak → online_peak_players），
    // 只认一个名字会让新卡掉到最后一格
    const insertAt = (item, beforeKey) => {
      const keys = Array.isArray(beforeKey) ? beforeKey : [beforeKey];
      const at = list.findIndex((kpi) => keys.includes(kpi.key));
      if (at < 0) list.push(item);
      else list.splice(at, 0, item);
    };

    // FCPM 两项也进核心指标：总 FCPM 游戏款数放在「有推广游戏款数」右边，
    // 总 FCPM 均值放在「广告曝光」右边。数值/环比/口径说明全读 `report.fcpm.kpis`，
    // 前端不重算（合计行是 category='all' 那一行，不含 AD / PCE 相加）。
    const fcpmKpi = (key) => (view?.fcpm?.kpis || []).find((kpi) => kpi.key === key);
    const mkFcpm = (key, label, shortLabel, sourceKey, unit) => {
      const src = fcpmKpi(sourceKey);
      if (!src || typeof src.value !== 'number') return null;
      return {
        key,
        line: 'fcpm',
        label,
        shortLabel,
        unit,
        isInt: unit === '款',
        value: src.value,
        prevValue: src.prevValue ?? null,
        deltaPct: src.deltaPct ?? null,
        deltaAbs: null,
        deltaComparable: false,
        ...(src.deltaBlocked ? { deltaBlocked: src.deltaBlocked } : {}),
        note: src.note || '',
        // FCPM 2026-11-30 才有字段，没有逐期历史可画线，也不编趋势
        trend: [],
        availablePeriods: src.availablePeriods || [],
        historyPoints: 0,
        insufficientHistory: true,
        hasValue: true,
      };
    };
    // 极速版：可用期数 / 趋势点都来自表里实际有数的期，缺值不补 0；前端不编环比
    const mkLiteKpi = (key, line, label, unit, series, note) => {
      const points = (series || []).filter((p) => p.value != null);
      const at = points.findIndex((p) => p.period === meta?.periodKey);
      const cur = at >= 0 ? points[at] : null;
      if (!cur) return null;
      const prev = at > 0 ? points[at - 1] : null;
      return {
        key,
        line,
        label,
        shortLabel: label,
        unit,
        isInt: true,
        value: cur.value,
        prevValue: prev ? prev.value : null,
        deltaPct: prev && prev.value > 0 ? ((cur.value - prev.value) / prev.value) * 100 : null,
        deltaAbs: prev ? cur.value - prev.value : null,
        deltaComparable: meta?.isPartial !== true,
        ...(meta?.isPartial === true ? { deltaBlocked: 'current_in_progress' } : {}),
        note,
        trend: points.map((p) => ({ period: p.period, label: p.label, value: p.value })),
        availablePeriods: points.map((p) => p.period),
        historyPoints: points.length,
        insufficientHistory: points.length < 3,
        hasValue: true,
      };
    };
    const liteDlKpi = mkLiteKpi(
      'lite_download_total',
      'lite',
      'Tap极速版下载量',
      '次',
      liteDownload.series,
      'TapTap 极速版（Lite）期内全部游戏下载量合计（taptap_lite_download_periodic_report，已排除总计行）'
    );
    const liteAdKpi = mkLiteKpi(
      'lite_ad_total',
      'liteAd',
      'Tap极速版推广量',
      '次',
      liteAd.series,
      'TapTap 极速版（Lite）期内全部游戏广告曝光合计（dws_taptap_lite_ad_landing_periodic_report.ad_views，已排除总计行）'
    );

    const fcpmGames = mkFcpm('fcpm_apps', '总 FCPM 游戏款数', 'FCPM 款数', 'fcpm_apps', '款');
    const fcpmAvg = mkFcpm('fcpm_avg', '总 FCPM 均值', 'FCPM 均值', 'fcpm_avg', '');
    if (fcpmGames) insertAt(fcpmGames, 'online_game_cnt');
    if (fcpmAvg) insertAt(fcpmAvg, ['online_peak', 'online_peak_players']);
    if (liteDlKpi) insertAt(liteDlKpi, 'ad_total');
    if (liteAdKpi) insertAt(liteAdKpi, 'fcpm_avg');
    // 按需求对调「Tap极速版下载量」与「在线峰值」的位置
    {
      const i = list.findIndex((k) => k.key === 'lite_download_total');
      const j = list.findIndex((k) => k.key === 'online_peak' || k.key === 'online_peak_players');
      if (i >= 0 && j >= 0) {
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    // 再按需求对调「广告曝光」与「在线峰值」的位置
    {
      const i = list.findIndex((k) => k.key === 'ad_total');
      const j = list.findIndex((k) => k.key === 'online_peak' || k.key === 'online_peak_players');
      if (i >= 0 && j >= 0) {
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    // 「总 FCPM 均值」放到「Tap极速版推广量」原来的位置（广告曝光下方），
    // 「Tap极速版推广量」排到「Tap极速版下载量」之后，且其前面空一格
    {
      const adIdx = list.findIndex((k) => k.key === 'lite_ad_total');
      const adItem = adIdx >= 0 ? list.splice(adIdx, 1)[0] : null;
      const fcpmIdx = list.findIndex((k) => k.key === 'fcpm_avg');
      const fcpmItem = fcpmIdx >= 0 ? list.splice(fcpmIdx, 1)[0] : null;
      if (fcpmItem) {
        const at = list.findIndex((k) => k.key === 'ad_total');
        list.splice(at >= 0 ? at + 1 : list.length, 0, fcpmItem);
      }
      // 极速版下载量前面也空一格（整体右移一格）
      const dlIdx = list.findIndex((k) => k.key === 'lite_download_total');
      if (dlIdx >= 0) list[dlIdx].gapBefore = true;
      if (adItem) {
        adItem.gapBefore = false;
        const at = list.findIndex((k) => k.key === 'lite_download_total');
        list.splice(at >= 0 ? at + 1 : list.length, 0, adItem);
      }
    }

    if (!reserve || reserve.available === false) return list;
    const head = reserve.headline || {};
    const blockedMap = {
      prev_partial: 'prev_coverage_partial',
      prev_missing: 'prev_missing',
      current_partial: 'current_partial',
      current_in_progress: 'current_in_progress',
    };
    const blocked = blockedMap[head.dailyAvgBlocked] || null;
    const mk = (key, label, shortLabel, value, unit, note) => ({
      key,
      line: 'reserve',
      label,
      shortLabel,
      unit,
      isInt: true,
      value,
      prevValue: null,
      deltaPct: null,
      deltaAbs: null,
      deltaComparable: false,
      ...(blocked ? { deltaBlocked: blocked } : {}),
      note,
      trend: [],
      availablePeriods: [],
      historyPoints: 0,
      insufficientHistory: true,
      hasValue: value != null,
    });
    const reserveGameCnt = mk(
      'reserve_game_cnt',
      '有新增预约的游戏',
      '预约款数',
      head.gameCnt ?? null,
      '款',
      '期内至少新增 1 次预约的款数；预约采集 2026-11-08 起才有数据'
    );
    const reserveAdd = mk(
      'reserve_add',
      '新增预约量',
      '预约量',
      head.add ?? null,
      '次',
      '期内新增预约次数合计（预约池口径，不是平台大盘）'
    );
    insertAt(reserveGameCnt, 'game_cnt');
    insertAt(reserveAdd, 'download_total');
    return list;
  }, [view, reserve, meta, liteDownload.series, liteAd.series]);

  const available = meta?.availablePeriods || [];
  const currentKey = meta?.periodKey;
  const currentIndex = available.indexOf(currentKey);
  const prevKey = currentIndex > 0 ? available[currentIndex - 1] : null;
  const nextKey = currentIndex >= 0 && currentIndex < available.length - 1 ? available[currentIndex + 1] : null;

  const listed = periodsQuery.data?.periods || [];
  const options = listed.length ? listed : available.map((key) => ({ key, label: key, lines: {} }));
  const labelOf = (key) => options.find((item) => item.key === key)?.label || key;
  const latestAvailable = periodsQuery.data?.latest || null;

  const gotoPeriod = (key) => {
    const next = new URLSearchParams(params);
    if (key) next.set('key', key);
    else next.delete('key');
    setParams(next, { replace: true });
  };

  const switchType = (type) => {
    const next = new URLSearchParams(params);
    if (type === 'weekly') next.delete('period');
    else next.set('period', type);
    next.delete('key');
    setParams(next, { replace: true });
  };

  const title = periodType === 'weekly' ? 'TapTap 数据周报' : 'TapTap 数据月报';
  const rangeText = meta ? `${meta.periodStart} 至 ${meta.periodEnd}` : '';

  return (
    <div className="pr-page">
      <header className="pr-head">
        <div>
          <div className="pr-overline">TapTap · Periodic Report</div>
          <h1>
            {title}
            {meta && <span className="pr-head-issue">{meta.periodLabel}</span>}
          </h1>
          <div className="pr-head-sub">
            <span>{reserve ? '下载 · 广告 · 在线 · 预约 四条业务线' : '下载 · 广告 · 在线 三条业务线'}</span>
            {rangeText && <span>· {rangeText}</span>}
            {meta?.updatedAt && <span>· 数据更新 {fmtDateTime(meta.updatedAt)}</span>}
            {meta?.isLatest && <span className="pr-coverage">最新一期</span>}
          </div>
        </div>

        <div className="pr-head-actions">
          <div className="pr-seg" role="tablist" aria-label="报告周期">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={tab.key === periodType}
                className={tab.key === periodType ? 'is-active' : ''}
                onClick={() => switchType(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="pr-period">
            <button
              type="button"
              className="pr-icon-btn"
              onClick={() => prevKey && gotoPeriod(prevKey)}
              disabled={!prevKey}
              title={prevKey ? `上一期：${labelOf(prevKey)}` : '已是最早一期'}
              aria-label="上一期"
            >
              <i className="bi bi-chevron-left" />
            </button>
            <select
              value={currentKey || ''}
              onChange={(event) => gotoPeriod(event.target.value)}
              aria-label="选择期次"
            >
              {!currentKey && <option value="">载入中…</option>}
              {options.map((option) => {
                const missing = Object.entries(option.lines || {})
                  .filter(([, has]) => !has)
                  .map(([line]) => line);
                return (
                  <option key={option.key} value={option.key}>
                    {option.label}
                    {missing.length ? `（${missing.length} 条线缺数据）` : ''}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              className="pr-icon-btn"
              onClick={() => nextKey && gotoPeriod(nextKey)}
              disabled={!nextKey}
              title={nextKey ? `下一期：${labelOf(nextKey)}` : '已是最新一期'}
              aria-label="下一期"
            >
              <i className="bi bi-chevron-right" />
            </button>
          </div>

          <button type="button" className="pr-ghost-btn" onClick={() => window.print()} title="打印或另存为 PDF">
            <i className="bi bi-printer" />
            导出
          </button>
        </div>
      </header>

      {reportQuery.isLoading && <LoadingView />}

      {reportQuery.error?.noData && (
        <Panel style={{ marginTop: 18 }}>
          <div className="pr-empty-state">
            <i className="bi bi-calendar-x d-block mb-2" style={{ fontSize: 22, color: '#A7B0B8' }} />
            <div style={{ fontSize: 13, fontWeight: 600, color: '#3B4750' }}>
              {keyParam || '所选期次'} 这一期还没有数据
            </div>
            <div style={{ fontSize: 11.5, color: '#8A959E', marginTop: 6, lineHeight: 1.7 }}>
              周期表还没生成这一行（周报每周一产出、月报次月产出），不是接口故障；
              指标级的「待生成」只用于「本期已生成、个别指标还没到时间」的情况。
            </div>
            <button
              type="button"
              className="pr-ghost-btn"
              style={{ marginTop: 12 }}
              onClick={() => gotoPeriod(null)}
            >
              查看最新一期{latestAvailable ? `（${labelOf(latestAvailable)}）` : ''}
            </button>
          </div>
        </Panel>
      )}

      {reportQuery.error && !reportQuery.error.noData && (
        <div className="pr-error">
          <i className="bi bi-exclamation-octagon" style={{ fontSize: 15, marginTop: 1 }} />
          <div>
            <b>报告加载失败：</b>
            {reportQuery.error.message}
            <div style={{ marginTop: 6, color: '#8A6A64' }}>
              该接口与站内其它数据接口共用网关登录态；如果没有权限或期次已不存在，请换一期查看。
              {keyParam && (
                <button
                  type="button"
                  className="pr-ghost-btn"
                  style={{ height: 26, padding: '0 10px', marginLeft: 8, fontSize: 11.5 }}
                  onClick={() => gotoPeriod(null)}
                >
                  查看最新一期
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {!reportQuery.isLoading && !reportQuery.error && !report && (
        <Panel style={{ marginTop: 18 }}>
          <Placeholder height={220}>暂无这一期的数据</Placeholder>
        </Panel>
      )}

      {view && (
        <>
          {/* 封面上的「x/y 项核心指标有值」按合并后的 8 项算 */}
          <Cover report={{ ...view, coreKpis }} periodType={periodType} />

          {meta.isPartial && (
            <div className="pr-banner">
              <i className="bi bi-hourglass-split" style={{ marginTop: 1 }} />
              <span>
                {meta.periodLabel} 尚未走完（{meta.periodStart} 至 {meta.periodEnd}，数据截至 {fmtCutoff(meta)}），
                数值是累计到当前的进度，与上一完整期不可比；环比已标「参考」。
              </span>
            </div>
          )}

          <section className="pr-section">
            <SectionHead
              no="01"
              title="核心指标"
              sub={`每期都看的 ${coreKpis.length} 个数`}
              right="趋势点来自同一张业务线周期表，缺值期不补 0"
            />
            <KpiGrid coreKpis={coreKpis} totalPeriods={meta.availablePeriods.length} />
          </section>

          <TrendSection report={{ ...view, coreKpis }} />

          <DownloadTrend trend={downloadTrend} isPartial={meta.isPartial === true} />

          <section className="pr-section">
            <SectionHead
              no="04"
              title="业务线明细"
              sub="TapTap 预约 / 下载 / 极速版下载 / 广告 / 极速版广告 / 在线：左边汇总与分型拆解，右边该业务线榜单"
              right={`更新至 ${fmtDateTime(meta.updatedAt) || '—'}`}
            />
            {reserve && <ReserveSection reserve={reserve} periodType={periodType} />}
            {view.lines.map((line) => (
              <Fragment key={line.key}>
                <div className="pr-line-row">
                  <LineBand line={line} isPartial={meta.isPartial === true} />
                  <RankCard
                    line={line.key}
                    limit={RANK_LIMIT[line.key] || 10}
                    periodType={periodType}
                    periodKey={meta.periodKey}
                    distLabels={meta.distLabels}
                    flags={report.flags}
                    isPartial={meta.isPartial === true}
                    coverage={
                      line.key === 'online' ? line.coverage : null
                    }
                  />
                </div>
                {line.key === 'download' && (
                  <LiteDownloadSection meta={meta} isPartial={meta.isPartial === true} />
                )}
                {line.key === 'ad' && (
                  <LiteAdSection meta={meta} isPartial={meta.isPartial === true} />
                )}
              </Fragment>
            ))}
            {report.fcpm && (
              <FcpmSection fcpm={report.fcpm} isPartial={meta.isPartial === true} />
            )}
          </section>

          {report.players?.length > 0 && (
            <section className="pr-section">
              <SectionHead
                no="05"
                title="重点游戏"
                sub="XD 单品本周表现"
                right="来源：概览周表，与业务线周期表分开核算"
              />
              <PlayerCards players={report.players} flags={report.flags} isPartial={meta.isPartial === true} />
            </section>
          )}

          <section className="pr-section">
            <SectionHead
              no="06"
              title="数据质量与口径"
              sub={`${report.flags.length} 条标注`}
              right="新版报表已不再依赖下线的旧表与旧维度"
            />
            <QualitySection report={report} />
          </section>

          <footer className="pr-footer">
            <span>
              数据接口：everything-api · /api/v09/data/periodic · {meta.periodType === 'weekly' ? '周报' : '月报'}
            </span>
            <span>
              共 {meta.availablePeriods.length} 期可回看 · 窗口 {meta.window} 期 · 数据更新{' '}
              {fmtDateTime(meta.updatedAt) || '—'}
            </span>
          </footer>
        </>
      )}
    </div>
  );
}
