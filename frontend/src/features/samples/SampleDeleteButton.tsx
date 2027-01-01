import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useLocale, type Locale } from '../../shared/i18n/locale'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import { fillId, formCopy } from './formCopy'
import { classifyWriteError, invalidateSampleQueries, noticeState } from './sampleWrite'
import { samplesUrl } from './sampleCriteria'
import { deleteSample } from './samplesApi'

function deleteFailureText(error: unknown, t: (typeof formCopy)[Locale]): string {
  const { kind } = classifyWriteError(error)
  if (kind === 'denied') return t.deleteDenied
  if (kind === 'missing') return t.deleteMissing
  return t.deleteFailed
}

/** Delete with an in-app confirmation that names the sample; leaves for the list on success. */
export function SampleDeleteButton({ id, token, criteria, onSignIn }: {
  id: string; token: string; criteria: URLSearchParams; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const client = useQueryClient()
  const remove = useMutation({
    mutationFn: () => deleteSample(id, token),
    onSuccess: () => {
      invalidateSampleQueries(client)
    },
    onError: (error) => {
      if (classifyWriteError(error).kind !== 'expired') return
      setOpen(false)
      onSignIn()
    },
  })

  return (
    <>
      <button type="button" className="ws-control text-danger" onClick={() => { remove.reset(); setOpen(true) }}>{t.deleteSample}</button>
      <ConfirmDialog
        open={open}
        title={t.deleteTitle}
        description={fillId(t.deleteBody, id)}
        confirmLabel={remove.isPending ? t.deleting : t.confirmDelete}
        cancelLabel={t.cancel}
        pending={remove.isPending}
        error={remove.isError ? deleteFailureText(remove.error, t) : undefined}
        onConfirm={() => remove.mutate(undefined, {
          onSuccess: () => {
            void navigate(samplesUrl(criteria), { state: noticeState('deleted', id) })
          },
        })}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}
