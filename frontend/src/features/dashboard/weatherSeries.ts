import { chartVar } from './chartColors'

export const weatherSeries = {
  air: { key: 'temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('air'), dash: '', weight: 2.5 },
  humidity: { key: 'relative_humidity_pct', unit: '%', axis: 'humidity', stroke: chartVar('humidity'), dash: '7 4', weight: 2 },
  rain: { key: 'precipitation_mm_hour', unit: 'mm/h', axis: 'rain', stroke: chartVar('rain'), dash: '2 3', weight: 2 },
  soil: { key: 'soil_temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('soil'), dash: '', weight: 2 },
} as const
