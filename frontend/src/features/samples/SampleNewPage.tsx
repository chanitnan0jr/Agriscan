import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { formCopy } from './formCopy'
import { SampleForm } from './SampleForm'
import { sampleDetailUrl } from './sampleCriteria'
import type { SamplesOutletContext } from './SamplesBoundary'
import { classifyWriteError, emptySampleValues, invalidateSampleQueries, noticeState, suggestionOptions } from './sampleWrite'
import { createSample, listSampleFilterOptions, type SampleWriteBody } from './samplesApi'
import './Samples.css'

export default function SampleNewPage() {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const { token, scope, signInAgain } = useOutletContext<SamplesOutletContext>()
  const navigate = useNavigate()
  const client = useQueryClient()
  const options = useQuery({
    queryKey: ['sample-filter-options', scope],
    queryFn: ({ signal }) => listSampleFilterOptions(token, signal),
  })
  const create = useMutation({
    mutationFn: (body: SampleWriteBody) => createSample(body, token),
    onSuccess: () => {
      invalidateSampleQueries(client)
    },
  })

  return (
    <section className="ws-page">
      <PageHeading title={t.addTitle} description={t.addSubtitle} />
      <SampleForm
        mode="create"
        initial={emptySampleValues}
        updatedAt=""
        options={suggestionOptions(options.data, options.isError)}
        pending={create.isPending}
        failure={create.isError ? classifyWriteError(create.error) : null}
        cancelTo="/samples"
        onSubmit={(body) => create.mutate(body, {
          onSuccess: (saved) => {
            void navigate(sampleDetailUrl(saved.sample_id, new URLSearchParams()), { state: noticeState('created', saved.sample_id) })
          },
        })}
        onReload={create.reset}
        onRetryOptions={() => { void options.refetch() }}
        onSignIn={signInAgain}
      />
    </section>
  )
}
