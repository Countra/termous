import type { EChartsCoreOption } from 'echarts/core'
import type { ThemeMode } from '#shared/theme'
import type { MonitorTrendSample } from '../model/useSessionMonitor'
import { formatPercent, formatRate, formatTime } from './monitorFormat'
import styles from './SystemMonitorPanel.module.scss'

interface TrendLine {
  label: string
  value: (sample: MonitorTrendSample) => number | null | undefined
}

type TrendPoint = [time: number, value: number | null]

function trendPoints(history: MonitorTrendSample[], read: TrendLine['value']): TrendPoint[] {
  const points: TrendPoint[] = []
  let previous: MonitorTrendSample | undefined
  for (const sample of history) {
    // 掉线和暂停后的趋势保留时间缺口，刷新间隔变化以两端较长的配置为准。
    if (previous && sample.time - previous.time > Math.max(previous.intervalSeconds, sample.intervalSeconds) * 2_000) {
      points.push([previous.time + previous.intervalSeconds * 1_000, null])
    }
    points.push([sample.time, read(sample) ?? null])
    previous = sample
  }
  return points
}

export function monitorTrendOption(
  history: MonitorTrendSample[],
  lines: TrendLine[],
  theme: ThemeMode,
  locale: string,
  unit: 'percent' | 'rate',
): EChartsCoreOption {
  const dark = theme === 'dark'
  const textColor = dark ? '#aeb7c5' : '#596273'
  const gridColor = dark ? 'rgb(174 183 197 / 14%)' : 'rgb(89 98 115 / 16%)'
  const colors = dark ? ['#61a8ff', '#36d399'] : ['#1f6feb', '#12835a']
  const percent = unit === 'percent'
  const format = (value: number) => percent ? `${formatPercent(value)}%` : formatRate(value)

  return {
    color: colors,
    animation: false,
    backgroundColor: 'transparent',
    grid: { left: 0, right: 4, top: percent ? 6 : 4, bottom: 0, outerBoundsMode: 'same' },
    xAxis: {
      type: 'time',
      splitNumber: 2,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: textColor, fontSize: 10, hideOverlap: true, formatter: (value: number) => formatTime(value, locale) },
      axisPointer: { label: { show: false } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: percent ? 100 : undefined,
      interval: percent ? 50 : undefined,
      splitNumber: 2,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { show: percent, color: textColor, fontSize: 10, formatter: (value: number) => `${value}%` },
      splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: textColor } },
      renderMode: 'html',
      appendTo: 'body',
      className: styles['chart-tooltip'],
      backgroundColor: dark ? '#252a33' : '#ffffff',
      borderColor: gridColor,
      textStyle: { color: textColor, fontSize: 12 },
      valueFormatter: (value: unknown) => value == null || value === '-' ? '—' : format(Number(value)),
    },
    series: lines.map((line, index) => {
      const data = trendPoints(history, line.value)
      return {
        name: line.label,
        type: 'line',
        data,
        connectNulls: false,
        showSymbol: data.filter((point) => point[1] != null).length === 1,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 1.75 },
        areaStyle: { color: colors[index], opacity: percent ? 0.11 : 0.055 },
      }
    }),
  }
}
