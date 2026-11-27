import { useQuery } from '@tanstack/react-query'
import { weatherQueryOptions, type DashboardScope } from './dashboardApi'
import EnvironmentalKinetics from './EnvironmentalKinetics'

export function WeatherPanel({ query, scope, token }: { query: string; scope: DashboardScope; token: string }) {
  const result = useQuery(weatherQueryOptions(query, scope, token))

  if (result.isPending) return <EnvironmentalKinetics weather={{ status: 'pending' }} />
  if (result.isError) return <EnvironmentalKinetics weather={{ status: 'error', retry: () => { void result.refetch() } }} />
  return <EnvironmentalKinetics weather={result.data} />
}
