// Shared Chart.js look. Canvases can't read CSS variables, so both themes' values live
// here. The series colours are checked for colour-blind separation in this order: take
// them from the front, and don't reorder.
import { ArcElement, BarElement, CategoryScale, Chart, Legend, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js'
import { useTheme } from './i18n'

Chart.register(ArcElement, BarElement, PointElement, LineElement, CategoryScale, LinearScale, Tooltip, Legend)
Chart.defaults.font.family = "'Noto Sans SC', system-ui, sans-serif"
Chart.defaults.font.size = 11
Chart.defaults.maintainAspectRatio = false

const THEMES = {
  light: { series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'], grid: '#e8ebf0', text: '#5c6675', surface: '#ffffff' },
  dark: { series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'], grid: '#262a34', text: '#8b93a3', surface: '#191c23' },
}

export function useChartTheme() {
  const { theme } = useTheme()
  Chart.defaults.color = THEMES[theme].text
  return THEMES[theme]
}
