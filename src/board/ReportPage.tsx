import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LoaderCircle,
  Sparkles,
  Timer,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  ReportListItem,
  ReportPayload,
  ReportTask,
  ReportTotals,
  TimerState,
} from "@/lib/types";
import {
  addDays,
  businessDate,
  formatClock,
  formatDateCN,
  formatDateFull,
  formatDateShort,
  formatDuration,
  formatTime,
} from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast, useBoardStore } from "@/store/boardStore";

const REPORT_STATE: Record<string, { label: string; tone: string }> = {
  done: { label: "完成", tone: "bg-leaf-soft text-[#4f7a4d]" },
  running: { label: "部分完成", tone: "bg-brand-soft text-brand-dark" },
  paused: { label: "部分完成", tone: "bg-brand-soft text-brand-dark" },
  pending: { label: "未完成", tone: "bg-[#f0e9de] text-muted" },
  missed: { label: "错过", tone: "bg-[#fbe4df] text-[#b34e3d]" },
};

const ZERO_TOTALS: ReportTotals = {
  plannedSeconds: 0,
  effectiveSeconds: 0,
  totalCount: 0,
  completedCount: 0,
  partialCount: 0,
  missedCount: 0,
  pendingCount: 0,
  autonomyRate: 0,
  completionRate: 0,
};

function StatCard({
  icon: Icon,
  tone,
  label,
  value,
  unit,
  sub,
}: {
  icon: typeof Clock3;
  tone: string;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-[18px] border border-line bg-paper px-3 py-2.5">
      <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tone)}>
        <Icon size={15} strokeWidth={2.3} />
      </div>
      <div className="min-w-0">
        <div className="truncate text-[9.5px] font-extrabold tracking-[0.05em] text-faint">{label}</div>
        <div className="mt-0.5 flex items-baseline gap-1">
          <span className="font-numeric text-[18px] font-extrabold leading-none tracking-[-0.02em] text-ink">
            {value}
          </span>
          {unit && <span className="text-[9.5px] font-bold text-faint">{unit}</span>}
          {sub && <span className="font-numeric ml-0.5 text-[9.5px] font-bold text-faint">{sub}</span>}
        </div>
      </div>
    </div>
  );
}

function EmptyReport({ today, selectedDate }: { today: string; selectedDate: string | null }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-3 text-center">
      <img src="/lulu-face.png" alt="" className="h-11 w-11 rounded-full opacity-30" draggable={false} />
      {selectedDate === today ? (
        <>
          <div className="mt-2 text-[12px] font-extrabold text-ink">今日日报还在路上</div>
          <div className="mt-1 max-w-[210px] text-[10px] leading-relaxed text-muted">
            每晚 23:59:50 会自动生成并保存为快照。先把今天过好，剩下的交给噜噜。
          </div>
        </>
      ) : (
        <>
          <div className="mt-2 text-[12px] font-extrabold text-ink">这一天没有日报快照</div>
          <div className="mt-1 max-w-[210px] text-[10px] leading-relaxed text-muted">
            点击图表里的其它日期，或等待当晚 23:59:50 自动生成。
          </div>
        </>
      )}
    </div>
  );
}

function TaskRow({ task }: { task: ReportTask }) {
  const meta = REPORT_STATE[task.state] ?? REPORT_STATE.pending;
  const progress =
    task.plannedSeconds > 0
      ? Math.min(100, Math.round((task.effectiveSeconds / task.plannedSeconds) * 100))
      : 0;
  return (
    <div className="rounded-xl bg-[#fbf8f3] px-2.5 py-1.5">
      <div className="flex items-center gap-2">
        <span className="font-numeric w-[42px] shrink-0 text-[8.5px] font-extrabold tracking-[0.04em] text-faint">
          {task.code}
        </span>
        <span className="min-w-0 flex-1 truncate text-[10.5px] font-bold text-ink" title={task.title}>
          {task.title}
        </span>
        <span className="font-numeric shrink-0 text-[9px] font-bold text-muted">
          {Math.round(task.effectiveSeconds / 60)}/{Math.round(task.plannedSeconds / 60)} 分
        </span>
        <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold leading-none", meta.tone)}>
          {meta.label}
        </span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#eee4d7]">
        <div
          className={cn(
            "h-full rounded-full",
            task.state === "done" ? "bg-leaf" : task.state === "missed" ? "bg-[#d27a6b]" : "bg-brand",
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

export function ReportPage() {
  const timer = useBoardStore((state) => state.timer);
  const reportVersion = useBoardStore((state) => state.reportVersion);
  const reportDateRequest = useBoardStore((state) => state.reportDateRequest);
  const reportRequestNonce = useBoardStore((state) => state.reportRequestNonce);
  const businessToday = timer?.today.businessDate ?? businessDate();

  const [days, setDays] = useState<7 | 30>(7);
  const [list, setList] = useState<ReportListItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReportPayload | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const chartWrapRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<{ resize: () => void } | null>(null);
  const handledReportVersionRef = useRef(reportVersion);
  const handledRequestNonceRef = useRef(reportRequestNonce);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await api.reportList(days);
      setList(data);
      setError(null);
      setSelectedDate((previous) => {
        if (previous && data.some((item) => item.date === previous)) return previous;
        const todayReport = data.find((item) => item.date === businessToday);
        return todayReport?.date ?? data[data.length - 1]?.date ?? null;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "读取日报失败";
      setError(message);
      toast(message, "error");
    } finally {
      setLoadingList(false);
    }
  }, [days, businessToday]);

  useEffect(() => {
    void loadList();
  }, [loadList, reportVersion]);

  // 新的日报生成后，如果今天的快照已经出现，就跳到今天。
  useEffect(() => {
    if (handledReportVersionRef.current === reportVersion) return;
    if (list.some((item) => item.date === businessToday)) {
      setSelectedDate(businessToday);
      handledReportVersionRef.current = reportVersion;
    }
  }, [reportVersion, list, businessToday]);

  // 从桌宠气泡“查看报告”进入时定位到指定日期。
  useEffect(() => {
    if (handledRequestNonceRef.current === reportRequestNonce) return;
    if (reportDateRequest && list.some((item) => item.date === reportDateRequest)) {
      setSelectedDate(reportDateRequest);
      handledRequestNonceRef.current = reportRequestNonce;
    }
  }, [reportRequestNonce, reportDateRequest, list]);

  useEffect(() => {
    if (!selectedDate) {
      setSelected(null);
      return;
    }
    let disposed = false;
    setLoadingDetail(true);
    setSelected(null);
    api
      .reportGet(selectedDate)
      .then((payload) => {
        if (!disposed) setSelected(payload);
      })
      .catch((err) => {
        if (!disposed) {
          toast(err instanceof Error ? err.message : "读取日报详情失败", "error");
        }
      })
      .finally(() => {
        if (!disposed) setLoadingDetail(false);
      });
    return () => {
      disposed = true;
    };
  }, [selectedDate]);

  useEffect(() => {
    const element = chartWrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => chartInstanceRef.current?.resize());
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const chartDates = useMemo(
    () => Array.from({ length: days }, (_, index) => addDays(businessToday, -(days - 1 - index))),
    [businessToday, days],
  );
  const listMap = useMemo(() => new Map(list.map((item) => [item.date, item])), [list]);
  const chartData = useMemo(() => {
    const plan: (number | null)[] = [];
    const effective: (number | null)[] = [];
    const autonomy: (number | null)[] = [];
    for (const date of chartDates) {
      const item = listMap.get(date);
      plan.push(item ? Math.round(item.totals.plannedSeconds / 60) : null);
      effective.push(item ? Math.round(item.totals.effectiveSeconds / 60) : null);
      autonomy.push(item ? Math.round(item.totals.autonomyRate) : null);
    }
    return { plan, effective, autonomy };
  }, [chartDates, listMap]);
  const hasChartData = list.some((item) => chartDates.includes(item.date));

  const option = useMemo<EChartsOption>(() => {
    const maxAutonomy = Math.max(120, Math.ceil(Math.max(0, ...chartData.autonomy.filter((v): v is number => v != null)) / 20) * 20);
    const tooltipFormatter = (rawParams: unknown) => {
      const params = Array.isArray(rawParams) ? rawParams : [rawParams];
      const index = (params[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0;
      const date = chartDates[index];
      if (!date) return "";
      const item = listMap.get(date);
      const rows = [
        { name: "计划总时长", color: "#b39a7d", value: item ? `${Math.round(item.totals.plannedSeconds / 60)} 分钟` : "暂无日报" },
        { name: "有效总时长", color: "#e6853f", value: item ? `${Math.round(item.totals.effectiveSeconds / 60)} 分钟` : "暂无日报" },
        { name: "自律率", color: "#6f9b6d", value: item ? `${Math.round(item.totals.autonomyRate)}%` : "暂无日报" },
      ];
      return `
        <div style="min-width:152px;font-family:'Nunito Variable','Microsoft YaHei UI',sans-serif;">
          <div style="font-size:11px;font-weight:800;color:#493526;margin-bottom:6px;">${formatDateCN(date)}</div>
          ${rows
            .map(
              (row) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;margin:3px 0;font-size:10.5px;">
                <span style="display:inline-flex;align-items:center;gap:5px;color:#86725f;"><span style="width:6px;height:6px;border-radius:50%;background:${row.color};display:inline-block;"></span>${row.name}</span>
                <span style="font-weight:800;color:#493526;">${row.value}</span>
              </div>`,
            )
            .join("")}
        </div>`;
    };

    return {
      animationDuration: 500,
      animationDurationUpdate: 350,
      grid: { left: 34, right: 34, top: 14, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#fffdf9",
        borderColor: "#e9ded0",
        borderWidth: 1,
        padding: [9, 11],
        textStyle: { color: "#493526", fontSize: 11 },
        extraCssText: "box-shadow:0 12px 28px rgba(76,48,22,0.16);border-radius:12px;",
        axisPointer: { type: "line", lineStyle: { color: "#d7c5b0", type: "dashed" } },
        formatter: tooltipFormatter,
      },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: chartDates,
        axisLine: { lineStyle: { color: "#eadfd1" } },
        axisTick: { show: false },
        axisLabel: {
          color: "#a08c78",
          fontSize: 9.5,
          interval: days === 30 ? 4 : 0,
          formatter: (value: string) => formatDateShort(value),
        },
      },
      yAxis: [
        {
          type: "value",
          min: 0,
          splitNumber: 3,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: "#b09d89", fontSize: 9 },
          splitLine: { lineStyle: { color: "#f0e7db", type: "dashed" } },
        },
        {
          type: "value",
          min: 0,
          max: maxAutonomy,
          splitNumber: 3,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: "#b09d89", fontSize: 9, formatter: "{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "计划总时长",
          type: "line",
          smooth: 0.32,
          symbol: "circle",
          symbolSize: 4,
          showSymbol: false,
          connectNulls: false,
          data: chartData.plan,
          lineStyle: { width: 2, color: "#b39a7d", type: "dashed" },
          itemStyle: { color: "#b39a7d" },
          emphasis: { focus: "series", scale: 1.5 },
          z: 3,
        },
        {
          name: "有效总时长",
          type: "line",
          smooth: 0.32,
          symbol: "circle",
          symbolSize: 5,
          showSymbol: false,
          connectNulls: false,
          data: chartData.effective,
          lineStyle: { width: 2.8, color: "#e6853f" },
          itemStyle: { color: "#e6853f", borderColor: "#fffdf9", borderWidth: 2 },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "rgba(230,133,63,0.20)" },
                { offset: 1, color: "rgba(230,133,63,0.015)" },
              ],
            },
          },
          emphasis: { focus: "series", scale: 1.5 },
          z: 4,
        },
        {
          name: "自律率",
          type: "line",
          yAxisIndex: 1,
          smooth: 0.32,
          symbol: "circle",
          symbolSize: 4,
          showSymbol: false,
          connectNulls: false,
          data: chartData.autonomy,
          lineStyle: { width: 1.8, color: "#6f9b6d" },
          itemStyle: { color: "#6f9b6d" },
          areaStyle: { color: "rgba(111,155,109,0.08)" },
          emphasis: { focus: "series", scale: 1.5 },
          z: 2,
        },
      ],
    };
  }, [chartData, chartDates, days, listMap]);

  const totals = selected?.totals ?? ZERO_TOTALS;
  const selectedIndex = selectedDate ? chartDates.indexOf(selectedDate) : -1;
  const previousDate = selectedIndex > 0 ? chartDates[selectedIndex - 1] : null;
  const nextDate =
    selectedIndex >= 0 && selectedIndex < chartDates.length - 1
      ? chartDates[selectedIndex + 1]
      : null;
  const plannedMinutes = Math.round(totals.plannedSeconds / 60);
  const effectiveMinutes = Math.round(totals.effectiveSeconds / 60);
  const selectedLabel = selectedDate
    ? selectedDate === businessToday && selected
      ? "今日 · 实时快照"
      : formatDateFull(selectedDate)
    : "暂无日报";

  return (
    <div className="relative flex h-full min-h-0 flex-col px-5 pb-3 pt-4">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[19px] font-extrabold tracking-[-0.02em] text-ink">自律日报</h1>
            <span className="rounded-full bg-sun-soft px-2 py-0.5 text-[9.5px] font-extrabold text-[#9d6f1b]">
              每晚 23:59:50 生成
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-semibold text-muted">
            <Sparkles size={11} className="text-brand" />
            {selectedLabel}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-paper p-1">
          {[7, 30].map((value) => (
            <button
              key={value}
              type="button"
              className={cn(
                "h-7 rounded-full px-3 text-[10.5px] font-extrabold transition-all",
                days === value
                  ? "bg-ink text-paper shadow-sm"
                  : "text-muted hover:bg-cream hover:text-ink",
              )}
              onClick={() => setDays(value as 7 | 30)}
            >
              近 {value} 天
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 grid shrink-0 grid-cols-4 gap-2.5">
        <StatCard
          icon={Clock3}
          tone="bg-[#f3eadf] text-[#997a5a]"
          label="计划总时长"
          value={`${plannedMinutes}`}
          unit="分钟"
        />
        <StatCard
          icon={Timer}
          tone="bg-brand-soft text-brand-dark"
          label="有效总时长"
          value={`${effectiveMinutes}`}
          unit="分钟"
        />
        <StatCard
          icon={TrendingUp}
          tone="bg-leaf-soft text-[#598257]"
          label="自律率"
          value={`${Math.round(totals.autonomyRate)}`}
          unit="%"
        />
        <StatCard
          icon={CheckCircle2}
          tone="bg-lilac-soft text-[#8573b7]"
          label="完成率"
          value={`${Math.round(totals.completionRate)}`}
          unit="%"
          sub={totals.totalCount > 0 ? `${totals.completedCount}/${totals.totalCount}` : undefined}
        />
      </div>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-[1.27fr_1fr] gap-3">
        <div className="flex min-h-0 flex-col rounded-[22px] border border-line bg-paper px-3.5 pb-2 pt-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="text-[12px] font-extrabold text-ink">计划 vs 有效</div>
            <div className="flex items-center gap-3 text-[9px] font-bold text-muted">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0 w-4 border-t-2 border-dashed border-[#b39a7d]" />
                计划
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-[3px] w-4 rounded-full bg-brand" />
                有效
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-[3px] w-4 rounded-full bg-leaf" />
                自律率
              </span>
            </div>
          </div>
          <div ref={chartWrapRef} className="relative min-h-0 flex-1">
            {hasChartData ? (
              <ReactECharts
                option={option}
                notMerge
                style={{ height: "100%", width: "100%" }}
                onChartReady={(instance) => {
                  chartInstanceRef.current = instance;
                }}
                onEvents={{
                  click: (params: { dataIndex?: number }) => {
                    if (typeof params.dataIndex === "number") {
                      const date = chartDates[params.dataIndex];
                      if (date) setSelectedDate(date);
                    }
                  },
                }}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center">
                {loadingList ? (
                  <LoaderCircle size={20} className="animate-spin text-brand" />
                ) : (
                  <>
                    <img src="/lulu-face.png" alt="" className="h-11 w-11 rounded-full opacity-30" draggable={false} />
                    <div className="mt-2 text-[11.5px] font-extrabold text-ink">还没有日报数据</div>
                    <div className="mt-1 max-w-[230px] text-[10px] leading-relaxed text-muted">
                      每天都有一条计划线、一条有效线，噜噜会在 23:59:50 把它们画进折线图里。
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between text-[9px] font-semibold text-faint">
            <span>点击折线或日期可切换下方任务</span>
            <span>左轴：分钟 · 右轴：%</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-col rounded-[22px] border border-line bg-paper p-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-extrabold text-ink">
                {selectedDate ? formatDateFull(selectedDate) : "日报任务"}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[9px] font-semibold text-faint">
                {selected ? (
                  <>
                    <span>生成于 {formatTime(selected.generatedAt)}</span>
                    <span>·</span>
                    <span>快照</span>
                  </>
                ) : (
                  <span>选择图表中的日期查看任务</span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label="前一天"
                className="flex h-6 w-6 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-30"
                onClick={() => previousDate && setSelectedDate(previousDate)}
                disabled={!previousDate}
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                aria-label="后一天"
                className="flex h-6 w-6 items-center justify-center rounded-full text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-30"
                onClick={() => nextDate && setSelectedDate(nextDate)}
                disabled={!nextDate}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {selected && selected.totals.totalCount > 0 && (
            <div className="mt-2 flex shrink-0 flex-wrap gap-1.5 text-[8.5px] font-extrabold">
              <span className="rounded-full bg-leaf-soft px-2 py-0.5 text-[#4f7a4d]">完成 {selected.totals.completedCount}</span>
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand-dark">部分 {selected.totals.partialCount}</span>
              <span className="rounded-full bg-[#f0e9de] px-2 py-0.5 text-muted">未完成 {selected.totals.pendingCount}</span>
              <span className="rounded-full bg-[#fbe4df] px-2 py-0.5 text-[#b34e3d]">错过 {selected.totals.missedCount}</span>
            </div>
          )}

          <div className="scroll-thin mt-2 min-h-0 flex-1 overflow-y-auto pr-0.5">
            {loadingDetail ? (
              <div className="space-y-1.5">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="shimmer h-[42px] rounded-xl" />
                ))}
              </div>
            ) : !selectedDate ? (
              <EmptyReport today={businessToday} selectedDate={null} />
            ) : !selected ? (
              <EmptyReport today={businessToday} selectedDate={selectedDate} />
            ) : selected.tasks.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                <img src="/lulu-face.png" alt="" className="h-9 w-9 rounded-full opacity-25" draggable={false} />
                <div className="text-[11px] font-extrabold text-ink">这一天没有安排任务</div>
                <div className="text-[10px] text-muted">空白的一天，也值得被记住。</div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {selected.tasks.map((task) => (
                  <TaskRow key={`${task.instanceId}-${task.code}`} task={task} />
                ))}
              </div>
            )}
          </div>

          {selected && selected.tasks.length > 0 && (
            <div className="mt-2 shrink-0 border-t border-line/70 pt-2 text-[9px] font-semibold text-faint">
              有效 {formatDuration(selected.totals.effectiveSeconds)} / 计划 {formatDuration(selected.totals.plannedSeconds)}
              <span className="float-right">自律率 {Math.round(selected.totals.autonomyRate)}%</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-2 flex shrink-0 items-center justify-between text-[9px] font-semibold text-faint">
        <span>业务日以本地时区 04:00 分界 · 日报生成后即为快照</span>
        <span>有效时长扣除暂停与系统空闲</span>
      </div>

      {error && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-[#efc9c0] bg-[#fdf0ec] px-3 py-1.5 text-[10.5px] font-bold text-[#b34e3d]">
          {error}
        </div>
      )}
    </div>
  );
}
