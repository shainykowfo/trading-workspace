import { LOCALE, tr } from '../lib/i18n'
import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Empty } from '../components/ui'
import { BACKUP_STATE, backupLog, isApp, restoreVersion, runBackup, type BackupCommit, type BackupState } from '../lib/backup'
import { db } from '../lib/db'

const when = (iso: string) =>
  new Date(iso).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })

/** История версий журнала: каждый автобэкап в GitHub — версия, к любой можно откатиться. */
export function History() {
  const state = useLiveQuery(() => db.meta.get(BACKUP_STATE))?.value as BackupState | undefined
  const [log, setLog] = useState<BackupCommit[] | null>(null)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    try {
      setLog(await backupLog())
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    if (isApp()) void load()
  }, [load, state?.lastCommit])

  if (!isApp()) return <Empty>{tr('История версий есть только в приложении на компьютере.')}</Empty>

  const saveNow = async () => {
    setBusy(true)
    setMsg('')
    const s = await runBackup()
    setMsg(s.error ? tr('Не сохранилось: {0}', s.error) : tr('Сохранено.'))
    await load()
    setBusy(false)
  }

  const restore = async (c: BackupCommit) => {
    setBusy(true)
    setMsg('')
    try {
      const r = await restoreVersion(c, when(c.at))
      setMsg(tr('Журнал откатан к версии {0}: записей {1}, скринов {2}.', when(c.at), r.records, r.shots))
    } catch (e) {
      setMsg(tr('Откат не выполнен: {0}', e instanceof Error ? e.message : String(e)))
    }
    setAsk(null)
    await load()
    setBusy(false)
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">{tr('История')}</h1>
          <p className="mt-1 text-sm text-mute">
            {tr('Каждое изменение через минуту сохраняется версией в приватный GitHub. Откат меняет сделки, пропуски, дни, скрины и страницы Setup / Risk; настройки не трогает.')}
          </p>
        </div>
        <Button onClick={saveNow} disabled={busy}>
          {busy ? tr('Сохраняю…') : tr('Сохранить версию сейчас')}
        </Button>
      </header>

      <p role="status" className="text-sm">
        {state?.lastAt ? (
          state.error ? (
            <span className="text-loss">{tr('Последний бэкап с ошибкой: ')}{state.error}</span>
          ) : (
            <span className="text-mute">
              {tr('Последний бэкап ')}{when(state.lastAt)} · {state.pushed ? tr('в GitHub') : tr('только на компьютере, отправится при следующем')}
            </span>
          )
        ) : (
          <span className="text-mute">{tr('Бэкапа ещё не было — первый пройдёт через несколько секунд после запуска.')}</span>
        )}
      </p>
      {msg ? <p className="text-sm">{msg}</p> : null}
      {err ? <p className="text-sm text-loss">{tr('Не удалось прочитать историю: ')}{err}</p> : null}

      {log === null && !err ? <p className="text-sm text-mute">{tr('Загружаю…')}</p> : null}
      {log?.length === 0 ? <Empty>{tr('Версий пока нет.')}</Empty> : null}
      {log?.length ? (
        <ol className="card divide-y divide-line">
          {log.map((c, i) => (
            <li key={c.hash} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className="num w-[8.5rem] shrink-0 text-sm text-mute">{when(c.at)}</span>
              <span className="min-w-0 flex-1 text-sm">{c.message}</span>
              <span className="num text-xs text-faint">{c.hash.slice(0, 7)}</span>
              {i === 0 ? (
                <span className="w-24 text-right text-xs text-faint">{tr('сейчас')}</span>
              ) : ask === c.hash ? (
                <span className="flex items-center gap-1">
                  <Button kind="danger" onClick={() => void restore(c)} disabled={busy}>
                    {tr('Откатить')}
                  </Button>
                  <Button onClick={() => setAsk(null)} disabled={busy}>
                    {tr('Отмена')}
                  </Button>
                </span>
              ) : (
                <Button onClick={() => setAsk(c.hash)} disabled={busy}>
                  {tr('Откатить сюда')}
                </Button>
              )}
            </li>
          ))}
        </ol>
      ) : null}
      {ask ? <p className="text-sm text-mute">{tr('Текущее состояние сначала сохранится отдельной версией — откат можно отменить откатом.')}</p> : null}
    </div>
  )
}
