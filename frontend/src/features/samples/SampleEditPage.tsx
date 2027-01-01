import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { formCopy } from './formCopy'
import { SampleError } from './SampleError'
import { SampleForm, type FormFailure } from './SampleForm'
import { parseSampleCriteria, readSampleID, sampleDetailUrl } from './sampleCriteria'
import type { SamplesOutletContext } from './SamplesBoundary'
import {
  canEditSample, classifyWriteError, invalidateSampleQueries, noticeState, storedResults, suggestionOptions, valuesFromDetail,
} from './sampleWrite'
import { getSample, listSampleFilterOptions, updateSample, type SampleDetail, type SampleWriteBody } from './samplesApi'
import { sampleCopy } from './copy'
import './Samples.css'

function EditLoading() {
  const { locale } = useLocale()
  return (
    <div className="ws-state ws-state-inline">
      <svg viewBox="0 0 24 24" className="ws-spinner size-5 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-6.2-8.56" />
      </svg>
      <output className="text-sm font-semibold text-muted">{formCopy[locale].loadingForm}</output>
    </div>
  )
}

/** An expired session, a lost right and a deleted sample say the same after a reload as after a save. */
function classifyReloadError(error: unknown): FormFailure {
  const failure = classifyWriteError(error)
  return failure.kind === 'failed' ? { kind: 'reloadFailed' } : failure
}

function EditContent({ id, criteria }: { id: string; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const { token, scope, signInAgain, userId } = useOutletContext<SamplesOutletContext>()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const client = useQueryClient()
  const [reloads, setReloads] = useState(0)
  const detail = useQuery({ queryKey: ['sample-detail', scope, id], queryFn: ({ signal }) => getSample(id, token, signal), staleTime: Infinity })
  // The form is filled once, and again only by "Reload latest": neither a silent refresh nor a lost right takes away what they are typing.
  const [sample, setSample] = useState<SampleDetail>()
  if (!sample && detail.data) setSample(detail.data)
  const options = useQuery({ queryKey: ['sample-filter-options', scope], queryFn: ({ signal }) => listSampleFilterOptions(token, signal) })
  const update = useMutation({
    mutationFn: (body: SampleWriteBody) => updateSample(id, body, token),
    onSuccess: () => {
      invalidateSampleQueries(client)
    },
  })

  async function reload() {
    update.reset()
    const result = await detail.refetch()
    if (!result.isSuccess) return
    setSample(result.data)
    setReloads((count) => count + 1)
  }

  if (!sample) {
    if (detail.isError) return <SampleError error={detail.error} onRetry={() => { void detail.refetch() }} onSignIn={signInAgain} />
    return <EditLoading />
  }
  if (!canEditSample(scope, userId, sample.recorded_by_id)) {
    return <p role="alert" className="ws-alert ws-alert-title">{t.editNotAllowed}</p>
  }

  let failure: FormFailure | null = null
  if (update.isError) failure = classifyWriteError(update.error)
  // Not while it loads again: a message that goes and comes back is read out again.
  else if (update.isIdle && detail.isError && !detail.isFetching) failure = classifyReloadError(detail.error)
  // reloads only increments on a successful Reload latest, so #results focuses the first form and not its keyed remounts.
  return (
    <SampleForm
      key={`${sample.updated_at}:${reloads}`}
      mode="edit"
      focusResults={hash === '#results' && reloads === 0}
      initial={valuesFromDetail(sample)}
      stored={storedResults(sample)}
      updatedAt={sample.updated_at}
      options={suggestionOptions(options.data, options.isError)}
      pending={update.isPending}
      failure={failure}
      cancelTo={sampleDetailUrl(id, criteria)}
      onSubmit={(body) => update.mutate(body, {
        onSuccess: (saved) => {
          void navigate(sampleDetailUrl(saved.sample_id, criteria), { state: noticeState('saved', saved.sample_id) })
        },
      })}
      onReload={() => { void reload() }}
      onRetryOptions={() => { void options.refetch() }}
      onSignIn={signInAgain}
    />
  )
}

export default function SampleEditPage() {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const [params] = useSearchParams()
  const id = readSampleID(params)
  const criteria = parseSampleCriteria(params) ?? new URLSearchParams()

  return (
    <section className="ws-page">
      <PageHeading title={t.editTitle} description={id ?? t.editSubtitle} />
      {id ? <EditContent key={id} id={id} criteria={criteria} /> : <p role="alert" className="ws-alert ws-alert-title">{sampleCopy[locale].invalidId}</p>}
    </section>
  )
}
