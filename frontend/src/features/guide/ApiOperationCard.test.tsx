import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/spec.json'
import { ApiOperationCard } from './ApiOperationCard'
import { parseSpec, type ApiOperation } from './apiSpec'

const spec = parseSpec(fixture)
const [create, health] = spec?.operations ?? []
if (!spec || !create || !health) throw new Error('fixture')

function open(operation: ApiOperation) {
  return render(<MemoryRouter><LocaleProvider><ApiOperationCard spec={spec as NonNullable<typeof spec>} operation={operation} /></LocaleProvider></MemoryRouter>)
}

it('starts closed and builds its details when opened', async () => {
  open(create)
  expect(screen.getByRole('group')).not.toHaveAttribute('open')
  expect(screen.queryByText('You become its owner.')).not.toBeInTheDocument()

  await userEvent.click(screen.getByText('Register a sample'))
  expect(await screen.findByText('You become its owner.')).toBeVisible()
  expect(screen.getByText('Needs one of these permissions: sample:create, sample:import_create')).toBeVisible()
  expect(screen.getByText('2 requests per second, bursts up to 5 (shared by: import)')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Link to this endpoint' })).toHaveAttribute('href', '/#createSample')
  expect(screen.getByRole('group', { name: 'POST /api/v1/samples Parameters' })).toBeVisible()
  expect(screen.getByRole('group', { name: 'POST /api/v1/samples Request body' })).toHaveTextContent('children')
  expect(screen.getByLabelText('POST /api/v1/samples Request body', { selector: 'pre' })).toHaveTextContent('"name": "root"')
  expect(screen.getByRole('group', { name: 'POST /api/v1/samples 422 Error codes' })).toHaveTextContent('A field is invalid.')
  // Error answers share one shape, shown once on the page instead of under each endpoint.
  expect(screen.queryByRole('group', { name: 'POST /api/v1/samples 422 Fields' })).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'POST /api/v1/samples 201 Fields' })).not.toBeInTheDocument()
  expect(screen.getByText('text/csv')).toBeVisible()
})

it('says so when there is no limit and leaves out empty parts', async () => {
  open(health)
  await userEvent.click(screen.getByText('Check the service'))
  expect(await screen.findByText('No limit')).toBeVisible()
  expect(screen.getByText('Anyone, without signing in')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Parameters' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Request body' })).not.toBeInTheDocument()
  // Only the card itself: no table, and so no scroll group.
  expect(screen.getAllByRole('group')).toHaveLength(1)
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('shows an access kind it does not know as sent', async () => {
  open({ ...health, access: 'mutual_tls' })
  await userEvent.click(screen.getByText('Check the service'))
  expect(await screen.findByText('mutual_tls')).toBeVisible()
})

it('is a heading with a marker, and words one permission and tables without descriptions plainly', async () => {
  const bare = { ...health, access: 'permission', actions: ['sample:export_records'], parameters: [{ name: 'q', place: 'query', required: false, description: { en: '', th: '' }, schema: { type: 'string' } }] }
  open(bare)
  const heading = screen.getByRole('heading', { level: 3, name: 'GET /health Check the service' })
  expect(heading).toBeVisible()
  const summary = screen.getByText('Check the service').closest('summary')
  expect(summary?.firstElementChild).toHaveClass('api-marker')
  expect(summary?.firstElementChild).toHaveAttribute('aria-hidden', 'true')
  expect(heading.parentElement).toBe(summary)
  await userEvent.click(screen.getByText('Check the service'))
  expect(await screen.findByText('Needs the permission sample:export_records')).toBeVisible()
  expect(screen.getByRole('group', { name: 'GET /health Parameters' })).toBeVisible()
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).not.toContain('Description')
})

it.each([
  ['signed_in', 'Any signed-in user'],
  ['refresh_cookie', 'Needs the refresh cookie'],
] as const)('names the access kind %s in words', async (access, text) => {
  open({ ...health, access })
  await userEvent.click(screen.getByText('Check the service'))
  expect(await screen.findByText(text)).toBeVisible()
  expect(screen.queryByText(access)).not.toBeInTheDocument()
})

it('shows fields for a JSON success answer and only error codes for a 400 answer', async () => {
  open({
    ...health,
    responses: [
      {
        status: '200',
        description: { en: 'Found.', th: 'พบข้อมูล' },
        content: [{ type: 'application/json', schema: { type: 'object', required: ['verdict'], properties: { verdict: { type: 'string', description: 'Outcome' } } }, example: undefined }],
        errorCodes: [],
      },
      {
        status: '400',
        description: { en: 'Bad request.', th: 'คำขอไม่ถูกต้อง' },
        content: [{ type: 'application/json', schema: { type: 'object', properties: { hiddenOnError: { type: 'string' } } }, example: undefined }],
        errorCodes: ['SAMPLE_INVALID'],
      },
    ],
  })
  await userEvent.click(screen.getByText('Check the service'))
  const fields = within(screen.getByRole('group', { name: 'GET /health 200 Fields' }))
  expect(fields.getByRole('row', { name: /verdict/ })).toHaveTextContent('stringYesOutcome')
  expect(screen.queryByRole('group', { name: 'GET /health 200 Error codes' })).not.toBeInTheDocument()

  const errors = within(screen.getByRole('group', { name: 'GET /health 400 Error codes' }))
  expect(errors.getByText('SAMPLE_INVALID')).toBeVisible()
  expect(errors.getByText('A field is invalid.')).toBeVisible()
  expect(screen.queryByRole('group', { name: 'GET /health 400 Fields' })).not.toBeInTheDocument()
  expect(screen.queryByText('hiddenOnError')).not.toBeInTheDocument()
})
