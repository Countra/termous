import { useEffect, useRef } from 'react'
import { LineChart, PieChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import styles from './EChartView.module.scss'

echarts.use([LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

interface EChartViewProps {
  option: EChartsCoreOption
  className?: string
  theme?: 'dark' | 'light'
}

export function EChartView({ option, className = '', theme = 'dark' }: EChartViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<EChartsType | null>(null)
  const optionRef = useRef(option)

  useEffect(() => {
    optionRef.current = option
    chartRef.current?.setOption(option, { notMerge: false, lazyUpdate: true })
  }, [option])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return undefined
    }
    let resizeFrame: number | undefined
    function syncLayout() {
      resizeFrame = undefined
      // 标签切换和侧栏展开期间容器可能暂时没有布局尺寸。
      if (!container?.clientWidth || !container.clientHeight) return
      if (chartRef.current) {
        chartRef.current.resize()
        return
      }
      const chart = echarts.init(container, theme)
      chartRef.current = chart
      chart.setOption(optionRef.current, { notMerge: false, lazyUpdate: true })
    }
    const observer = new ResizeObserver(() => {
      resizeFrame ??= window.requestAnimationFrame(syncLayout)
    })
    observer.observe(container)
    syncLayout()
    return () => {
      if (resizeFrame !== undefined) {
        window.cancelAnimationFrame(resizeFrame)
      }
      observer.disconnect()
      chartRef.current?.dispose()
      chartRef.current = null
    }
  }, [theme])

  return <div ref={containerRef} className={`echart-view ${styles.root} ${className}`.trim()} />
}
