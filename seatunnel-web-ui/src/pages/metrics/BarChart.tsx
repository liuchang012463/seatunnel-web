import * as echarts from 'echarts';
import React, { useEffect, useRef } from 'react';
import { ST_CHART_ACCENT, ST_CHART_ACCENT_STRONG } from '@/utils/echarts-theme-st';
import { numberFormat } from '../bi/metricFormat';

interface BChartProps {
  data: (number | null)[];
  xAxisData: string[];
  title: string;
  unit: string;
}

const BarChart: React.FC<BChartProps> = ({ data, xAxisData, title, unit }) => {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;

    const chart = echarts.init(chartRef.current, 'st');

    // 根据数据量动态调整柱子宽度
    const dataLength = data.length;
    let barWidth = '40%';

    if (dataLength === 1) {
      barWidth = '10%';
    } else if (dataLength <= 3) {
      barWidth = '20%';
    } else if (dataLength <= 5) {
      barWidth = '30%';
    }

    const option: echarts.EChartsOption = {
      // title: {
      //   text: title,
      //   left: 'left',
      //   textStyle: {
      //     color: '#333',
      //     fontSize: 16,
      //     fontWeight: 'bold',
      //     fontFamily: 'Arial, sans-serif',
      //   },
      // },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#002e41',
        borderColor: '#2187a8',
        borderWidth: 1,
        padding: [8, 10],
        textStyle: {
          color: '#d5d5d5',
          fontSize: 14,
        },
        axisPointer: {
          type: 'line',
          lineStyle: {
            color: 'rgba(77, 210, 255, 0.55)',
            width: 1,
          },
        },
        formatter: (params: any) => {
          const item = Array.isArray(params) ? params[0] : params;
          if (!item) return '';
          const value = Number.isFinite(item.value) ? `${numberFormat.format(item.value)} ${unit}` : '—';
          return `${item.name}<br/>${item.seriesName}: ${value}`;
        },
      },
      xAxis: {
        type: 'category',
        data: xAxisData,
        axisLabel: {
          color: '#d5d5d5',
          fontSize: 14,
        },
        axisLine: {
          lineStyle: {
            color: '#2187a8',
          },
        },
        axisTick: {
          lineStyle: {
            color: 'rgba(213, 213, 213, 0.45)',
          },
        },
        // axisLabel: {
        //   rotate: dataLength > 6 ? 45 : 0,
        // },
      },
      yAxis: {
        type: 'value',
        name: '',
        axisLabel: {
          color: '#d5d5d5',
          fontSize: 14,
          formatter: '{value} ' + unit,
        },
        axisLine: {
          lineStyle: {
            color: '#2187a8',
          },
        },
        axisTick: {
          lineStyle: {
            color: 'rgba(213, 213, 213, 0.45)',
          },
        },
        splitLine: {
          lineStyle: {
            color: 'rgba(213, 213, 213, 0.24)',
          },
        },
      },
      series: [
        {
          name: title,
          type: 'bar',
          data: data,
          barWidth: barWidth,
          // barMaxWidth: "5%",
          itemStyle: {
            color: ST_CHART_ACCENT,
            borderRadius: [4, 4, 0, 0],
          },
          emphasis: {
            itemStyle: {
              color: ST_CHART_ACCENT_STRONG,
              shadowBlur: 10,
              shadowColor: 'rgba(0, 0, 0, 0.3)',
            },
          },
        },
      ],
      grid: {
        containLabel: true,
        left: '3%',
        right: '4%',
        bottom: dataLength > 6 ? '10%' : '2%',
        top: '15%',
      },
    };

    try {
      chart.setOption(option);
    } catch (error) {
      chart.dispose();
      throw error;
    }

    // 响应式调整
    const handleResize = () => chart.resize();
    window.addEventListener('resize', handleResize);

    // 清理函数
    return () => {
      window.removeEventListener('resize', handleResize);
      chart.dispose();
    };
  }, [data, xAxisData, title, unit]);

  return (
    <div
      ref={chartRef}
      style={{
        width: '100%',
        maxWidth: '100%',
        height: '330px',
      }}
    />
  );
};

export default BarChart;
