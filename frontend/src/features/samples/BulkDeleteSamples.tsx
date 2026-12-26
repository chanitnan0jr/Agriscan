import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { ApiError } from '../../shared/api/client'
import { fillTemplate, useLocale, type Locale } from '../../shared/i18n/locale'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import { fillId, formCopy } from './formCopy'
import { classifyWriteError, invalidateSampleQueries } from './sampleWrite'
import { deleteSamples } from './samplesApi'

type Copy = (typeof formCopy)[Locale]

type BulkDelete = {
  readonly rowIds: readonly string[]
  readonly chosen: ReadonlySet<string>
  readonly disabled: boolean
  /** How many the last request deleted; 0 when someone else had deleted them all before. */
  readonly notice: { readonly deleted: number } | null
  readonly choose: (ids: Iterable<string>) => void
  readonly ask: () => void
}

const mutationKey = ['sample-deletions']
const BulkDeleteContext = createContext<BulkDelete | null>(null)

function useBulkDelete(): BulkDelete {
  const value = useContext(BulkDeleteContext)
  if (!value) throw new Error('Bulk delete components must be used inside BulkDeleteProvider')
  return value
}

function countText(one: string, many: string, count: number): string {
  return fillTemplate(count === 1 ? one : many, { count: String(count) })
}

/** The IDs that the answer names as gone. */
function goneIds(error: unknown): string[] {
  if (!(error instanceof ApiError)) return []
  return error.fieldErrors.filter(({ field, code }) => field === 'sample_ids' && code === 'NOT_FOUND').map(({ message }) => message)
}

function failureText(error: unknown, t: Copy): string {
  const gone = goneIds(error)
  if (gone.length > 0) return fillTemplate(t.deleteBulkMissing, { ids: gone.join(', ') })
  if (error instanceof ApiError && error.status === 400) return t.deleteBulkTooMany
  return classifyWriteError(error).kind === 'denied' ? t.deleteDenied : t.deleteBulkFailed
}

/** Holds the samples ticked in the list, for the address they were ticked at, and the dialog that deletes them all or none. */
export function BulkDeleteProvider({ token, updating, rowIds, onSignIn, children }: {
  token: string
  /** The rows still belong to the address before this one. */
  updating: boolean
  rowIds: readonly string[]
  onSignIn: () => void
  children: ReactNode
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const client = useQueryClient()
  const { search } = useLocation()
  const [choice, setChoice] = useState<{ search: string; ids: ReadonlySet<string> }>({ search, ids: new Set() })
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState<BulkDelete['notice']>(null)

  // Another address ends the choice for good, also when Back returns to this one. So does leaving the list, for one row.
  const chosenRows = choice.search === search ? rowIds.filter((id) => choice.ids.has(id)) : []
  if (choice.search !== search || chosenRows.length !== choice.ids.size) {
    setChoice({ search, ids: new Set(chosenRows) })
    if (chosenRows.length === 0) setOpen(false)
  }
  const choose = useCallback((ids: Iterable<string>) => setChoice({ search, ids: new Set(ids) }), [search])

  function finish(deleted: number) {
    choose([])
    setOpen(false)
    setNotice({ deleted })
  }
  const remove = useMutation({
    mutationKey,
    mutationFn: (ids: readonly string[]) => deleteSamples(ids, token),
    onSuccess: (_, ids) => finish(ids.length),
    onError: (error, ids) => {
      if (classifyWriteError(error).kind === 'expired') {
        setOpen(false)
        onSignIn()
        return
      }
      const gone = new Set(goneIds(error))
      if (ids.every((id) => gone.has(id))) finish(0)
      else setChoice((now) => ({ ...now, ids: new Set([...now.ids].filter((id) => !gone.has(id))) }))
    },
    // Also after a failure: samples may be gone, or the answer was lost after they were deleted.
    onSettled: () => invalidateSampleQueries(client, 'active'),
  })

  const { reset } = remove
  const value = useMemo(() => ({
    rowIds, chosen: choice.ids, disabled: updating, notice, choose,
    ask: () => {
      reset()
      setNotice(null)
      setOpen(true)
    },
  }), [rowIds, choice.ids, updating, notice, choose, reset])

  return (
    <BulkDeleteContext value={value}>
      {/* Before the page: its effect closes the modal dialog, and only then can BulkDeleteNotice take the focus. */}
      <ConfirmDialog
        open={open}
        title={countText(t.deleteBulkTitleOne, t.deleteBulkTitleMany, chosenRows.length)}
        description={countText(t.deleteBulkBodyOne, t.deleteBulkBodyMany, chosenRows.length)}
        confirmLabel={remove.isPending ? t.deleting : t.deleteSelected}
        cancelLabel={t.cancel}
        pending={remove.isPending}
        error={remove.isError ? failureText(remove.error, t) : undefined}
        onConfirm={() => { if (client.isMutating({ mutationKey }) === 0) remove.mutate(chosenRows) }}
        onCancel={() => setOpen(false)}
      >
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the ID list. */}
        <ul aria-label={t.deleteBulkIdsLabel} className="samples-bulk-ids" tabIndex={0}>
          {chosenRows.map((id) => <li key={id}>{id}</li>)}
        </ul>
      </ConfirmDialog>
      {children}
    </BulkDeleteContext>
  )
}

/** The tools of the results bar, and in their place, while something is chosen, how many and what to do with them. */
export function BulkDeleteTools({ children }: { children: ReactNode }) {
  const { chosen, choose, ask } = useBulkDelete()
  const { locale } = useLocale()
  const t = formCopy[locale]
  const choosing = chosen.size > 0
  // Both lie in one place and the wider one gives the size, so the table below does not move.
  const shown = (visible: boolean) => ({ visibility: visible ? 'visible' : 'hidden' }) as const
  return (
    <div className="samples-bulk-tools">
      <div className="samples-bulk-actions">
        <p aria-live="polite" className="samples-count">{choosing && fillTemplate(t.selectedCount, { count: String(chosen.size) })}</p>
        <button type="button" className="ws-pill text-danger" style={shown(choosing)} onClick={ask}>{t.deleteSelected}</button>
        <button type="button" className="ws-pill" style={shown(choosing)} onClick={() => choose([])}>{t.clearSelection}</button>
      </div>
      <div style={shown(!choosing)}>{children}</div>
    </div>
  )
}

/** A `td`: the first `th` of every row stays the sample ID, which the shared table style keeps in view on phones. */
export function BulkDeleteHeadCell() {
  const { rowIds, chosen, disabled, choose } = useBulkDelete()
  const { locale } = useLocale()
  const all = chosen.size > 0 && chosen.size === rowIds.length
  return (
    <td className="samples-select">
      <label>
        <input
          ref={(box) => { if (box) box.indeterminate = chosen.size > 0 && !all }}
          type="checkbox" aria-label={formCopy[locale].selectAllOnPage} checked={all} disabled={disabled}
          onChange={() => choose(all ? [] : rowIds)}
        />
      </label>
    </td>
  )
}

export function BulkDeleteRowCell({ id }: { id: string }) {
  const { chosen, disabled, choose } = useBulkDelete()
  const { locale } = useLocale()
  return (
    <td className="samples-select">
      <label>
        <input
          type="checkbox" aria-label={fillId(formCopy[locale].selectSample, id)} checked={chosen.has(id)} disabled={disabled}
          onChange={() => choose(chosen.has(id) ? [...chosen].filter((other) => other !== id) : [...chosen, id])}
        />
      </label>
    </td>
  )
}

/** Says what was deleted and takes the focus: the button that opened the dialog is gone. */
export function BulkDeleteNotice() {
  const { notice } = useBulkDelete()
  const { locale } = useLocale()
  const t = formCopy[locale]
  const ref = useRef<HTMLOutputElement>(null)
  useEffect(() => { ref.current?.focus() }, [notice])
  if (!notice) return null
  return (
    <output ref={ref} tabIndex={-1} className="ws-notice">
      {notice.deleted === 0 ? t.deleteBulkAllMissing : countText(t.deleteBulkDeletedOne, t.deleteBulkDeletedMany, notice.deleted)}
    </output>
  )
}
