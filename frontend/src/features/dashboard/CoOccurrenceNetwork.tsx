import { Link2Off } from 'lucide-react'
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3-force'
import { chartVar } from './chartColors'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

type Network = DashboardSections['co_contamination']['network']
type Node = Network['nodes'][number] & SimulationNodeDatum & { radius: number; x: number; y: number }
const nodeColors = 6

export default function CoOccurrenceNetwork({ networkData }: { networkData: Network }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (networkData.links.length === 0) {
    return (
      <div className="db-panel-empty">
        <span className="db-chip"><Link2Off aria-hidden="true" className="size-5" /></span>
        <p className="font-bold">{t.networkEmpty}</p>
        <p className="text-xs">{t.networkEmptyNote}</p>
      </div>
    )
  }

  const nodes = layOutNetwork(networkData)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return (
    <svg viewBox="0 0 500 420" role="img" aria-label={t.networkLabel} className="size-full">
      {networkData.links.map(({ source, target, value }) => {
        const a = byId.get(source)
        const b = byId.get(target)
        if (!a || !b) return null
        return <line key={JSON.stringify([source, target])} x1={a.x} x2={b.x} y1={a.y} y2={b.y}
          stroke="var(--dashboard-chart-axis)" strokeOpacity={0.7} strokeWidth={2 + Math.sqrt(value)}>
          <title>{source} · {target} · {value} {t.samplesInline}</title>
        </line>
      })}
      {nodes.map((node, index) => {
        const color = chartVar('node-' + (index % nodeColors + 1))
        return (
          <g key={node.id} transform={`translate(${node.x},${node.y})`}>
            <circle r={node.radius} fill={color} stroke="var(--color-surface)" strokeWidth={2} />
            {/* The edge keeps a code readable where it is wider than a small circle. */}
            <text textAnchor="middle" dominantBaseline="central" fill={chartVar('node-ink')} stroke={color} strokeWidth={5} strokeLinejoin="round" paintOrder="stroke"
              className="text-xs font-bold">{node.id}</text>
            <title>{node.label} · {node.frequency} {t.samplesInline}</title>
          </g>
        )
      })}
    </svg>
  )
}

function layOutNetwork(network: Network): Node[] {
  const attached = new Set(network.links.flatMap(({ source, target }) => [source, target]))
  const maxFrequency = network.nodes.reduce((max, node) => Math.max(max, node.frequency), 1)
  const nodes = network.nodes.filter(({ id }) => attached.has(id))
    .map((node, index): Node => ({
      id: node.id, label: node.label, frequency: node.frequency, radius: 20 + 24 * node.frequency / maxFrequency,
      x: 250 + Math.cos(index * 2.4) * (20 + index * 3), y: 210 + Math.sin(index * 2.4) * (20 + index * 3),
    }))
  const known = new Set(nodes.map(({ id }) => id))
  const links = network.links.filter(({ source, target }) => known.has(source) && known.has(target)).map(({ source, target, value }) => ({ source, target, value }))
  // Use the legacy force layout without a live animation or SVG DOM mutations.
  forceSimulation(nodes).stop()
    .force('link', forceLink<Node, (typeof links)[number]>(links).id((node) => node.id).distance((link) => 140 - Math.min(link.value, 25)))
    .force('charge', forceManyBody().strength(-260))
    .force('center', forceCenter(250, 210))
    .force('collision', forceCollide<Node>().radius((node) => node.radius + 8))
    .tick(100)
  for (const node of nodes) {
    node.x = Math.max(node.radius, Math.min(500 - node.radius, node.x))
    node.y = Math.max(node.radius, Math.min(420 - node.radius, node.y))
  }
  return nodes
}
