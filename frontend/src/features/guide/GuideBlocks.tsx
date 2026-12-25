import { Link } from 'react-router'
import { useAuth } from '../auth/auth'
import type { GuideBlock, GuideNeeds } from './guideContent'
import { GuideTable } from './GuideTable'

/** A link to a page the reader cannot open is left out. */
function PageLink({ to, label, needs }: { to: string; label: string; needs: GuideNeeds | undefined }) {
  const { session, can } = useAuth()
  const open = needs === undefined || (needs === 'signedIn' ? session !== null : needs.some(can))
  if (!open) return null
  return <p><Link to={to} className="guide-link">{label}</Link></p>
}

function Block({ block }: { block: GuideBlock }) {
  switch (block.kind) {
    case 'p': return <p>{block.text}</p>
    case 'h': return <h3 className="guide-subheading">{block.text}</h3>
    case 'note': return <p className="guide-note">{block.text}</p>
    case 'steps': return <ol className="guide-steps">{block.items.map((item) => <li key={item}>{item}</li>)}</ol>
    case 'list': return <ul className="guide-list">{block.items.map((item) => <li key={item}>{item}</li>)}</ul>
    case 'table': return (
      <GuideTable label={block.caption} head={block.head} showCaption>
        {block.rows.map(([first, ...rest]) => (
          <tr key={first}>
            <th scope="row">{first}</th>
            {rest.map((cell, index) => <td key={block.head[index + 1]}>{cell}</td>)}
          </tr>
        ))}
      </GuideTable>
    )
    case 'link': return <PageLink to={block.to} label={block.label} needs={block.needs} />
  }
}

/** Draws one section's data. Text only: nothing is parsed as markup. */
export function GuideBlocks({ blocks }: { blocks: readonly GuideBlock[] }) {
  return blocks.map((block) => <Block key={JSON.stringify(block)} block={block} />)
}
