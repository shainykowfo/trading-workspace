import { tr } from '../lib/i18n'
import DOMPurify from 'dompurify'
import { useLiveQuery } from 'dexie-react-hooks'
import { marked } from 'marked'
import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { profile } from '../lib/profile'
import type { Trade } from '../types'
import { Button } from './ui'

/** Разбор коуча из reviews/<id>.md. Markdown пишет Claude Code — чистим через DOMPurify (главный путь для XSS). */
export function CoachReview({ trade }: { trade: Trade }) {
  const review = useLiveQuery(() => db.reviews.get(trade.id), [trade.id])
  const html = useMemo(() => (review ? DOMPurify.sanitize(marked.parse(review.markdown, { async: false })) : ''), [review])
  if (review === undefined) return null
  if (!review)
    return (
      <section className="card p-5 text-sm text-mute">
        {tr('Разбора коуча пока нет. ')}{trade.toReview ? tr('Сделка в очереди «На разбор» — задание для коуча копируется на этой вкладке журнала.') : tr('Нажмите «На разбор», чтобы коуч её разобрал.')}
      </section>
    )
  const stale = review.tradeUpdatedAt !== null && review.tradeUpdatedAt !== trade.updatedAt
  return (
    <section className="card px-5 pt-4 pb-5">
      <h2 className="mb-3 flex items-center justify-between gap-3 text-[13px] font-medium text-mute">
        {tr('Разбор коуча')}
        {stale ? <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-xs text-warn">{tr('Разбор устарел: сделку правили после него')}</span> : null}
      </h2>
      <div className="coach-md max-w-prose text-[15px] leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  )
}

/** Текст задания для Claude Code: разобрать сделки из очереди и закоммитить reviews/<id>.md. */
export function coachTask(trades: Trade[], repo = profile.dataRepo): string {
  const list = trades.map((t) => `- ${t.id} (updatedAt ${t.updatedAt})`).join('\n')
  return profile.coachTask(repo, list)
}

export function CoachTaskButton({ trades }: { trades: Trade[] }) {
  const [done, setDone] = useState(false)
  if (!trades.length) return null
  return (
    <div className="card mt-3 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <p className="text-sm text-mute">
        {tr('Разбор без доплат: задание вставляется в Claude Code, коуч пишет разборы в репо, синк приносит их сюда.')}
      </p>
      <Button
        kind="primary"
        onClick={async () => {
          await navigator.clipboard.writeText(coachTask(trades))
          setDone(true)
        }}
      >
        {done ? tr('Скопировано') : tr('Скопировать задание для коуча')}
      </Button>
    </div>
  )
}
