import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Button, Field, Segmented, inputCls } from '../components/ui'
import { getLastAccountId, setLastAccountId, useAccounts } from '../lib/accounts'
import { db } from '../lib/db'
import { centsToInput, fmtR, parseUsd, plural, tone, usd } from '../lib/format'
import { isDuplicate, readTrades, toTradeInput, type ImportResult } from '../lib/importCsv'
import { saveTrade } from '../lib/repo'
import { settings as S } from '../lib/settings'
import { nyParts } from '../lib/time'

const ZONES = [
  { value: 'Europe/Berlin', label: tr('Берлин') },
  { value: 'America/New_York', label: tr('Нью-Йорк') },
  { value: 'UTC', label: 'UTC' },
] as const
type Zone = (typeof ZONES)[number]['value']

/** Импорт CSV: Tradovate Performance и похожие выгрузки. Сначала превью, запись — одной кнопкой. */
export function ImportCsv() {
  const accounts = useAccounts()
  const existing = useLiveQuery(() => db.trades.toArray())
  const [text, setText] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  const [tz, setTz] = useState<Zone>(() => (localStorage.getItem('tj.importTz') as Zone) || 'Europe/Berlin')
  const [fee, setFee] = useState(() => localStorage.getItem('tj.importFee') ?? '0')
  const [risk, setRisk] = useState(centsToInput(S.defaultRiskCents))
  const [accountId, setAccountId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<number | null>(null)

  useEffect(() => {
    void getLastAccountId().then((id) => setAccountId((a) => a ?? id))
  }, [])

  const res: ImportResult | null = useMemo(() => (text === null ? null : readTrades(text, tz)), [text, tz])
  const feeCents = parseUsd(fee) ?? 0
  const riskCents = risk.trim() === '' ? null : parseUsd(risk)
  const rows = useMemo(
    () =>
      res && existing
        ? res.trades.map((p) => ({ p, dup: isDuplicate(p, existing), input: toTradeInput(p, { tz, feeCentsPerContract: Math.abs(feeCents), riskCents, window: S.window, accountId }) }))
        : [],
    [res, existing, tz, feeCents, riskCents, accountId],
  )
  const fresh = rows.filter((r) => !r.dup)
  const total = fresh.reduce((a, r) => a + r.input.pnlCents, 0)

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setDone(null)
    setFileName(f.name)
    setText(await f.text())
  }

  const run = async () => {
    setBusy(true)
    localStorage.setItem('tj.importTz', tz)
    localStorage.setItem('tj.importFee', fee)
    for (const r of fresh) await saveTrade(r.input, [])
    await setLastAccountId(accountId)
    setBusy(false)
    setDone(fresh.length)
    setText(null)
  }

  const open = accounts?.filter((a) => !a.closed) ?? []

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[24px] leading-tight font-semibold md:text-[30px]">{tr('Импорт CSV')}</h1>
        <p className="mt-1 max-w-2xl text-sm text-faint">
          {tr('Tradovate: Account Reports → Performance → Download CSV. Время, сторона и P&L встанут сами; Setup, оценку и скрины добавишь в карточке сделки. Повторы пропускаются.')}
        </p>
      </header>

      {done !== null ? (
        <p role="status" className="card px-5 py-4 text-sm">
          {tr('Добавлено ')}{done} {plural(done, tr('сделка'), tr('сделки'), tr('сделок'))}.{' '}
          <a href="#/" className="text-fg underline decoration-control underline-offset-4">
            {tr('Открыть журнал')}
          </a>
        </p>
      ) : null}

      <section className="card grid gap-4 p-5 md:grid-cols-2">
        <label
          className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-control px-4 text-center hover:border-mute md:row-span-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void onFile(e.dataTransfer.files[0])
          }}
        >
          <span className="text-sm font-medium">{fileName || tr('Выбрать CSV')}</span>
          <span className="text-xs text-faint">{tr('или перетащить файл сюда')}</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <Field label={tr('Время в файле')} hint={tr('Пояс, в котором платформа пишет время (настройка платформы).')}>
          <Segmented label={tr('Пояс')} value={tz} options={ZONES.map((z) => ({ value: z.value, label: z.label }))} onChange={setTz} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr('Комиссия за контракт, $')} hint={tr('Round turn; 0 — P&L как в файле')}>
            <input inputMode="decimal" className={`${inputCls} num`} value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
          <Field label={tr('Риск на сделку, $')} hint={tr('Для R')}>
            <input inputMode="decimal" className={`${inputCls} num`} value={risk} onChange={(e) => setRisk(e.target.value)} />
          </Field>
        </div>
        {open.length ? (
          <Field label={tr('Аккаунт')}>
            <select className={inputCls} value={accountId ?? ''} onChange={(e) => setAccountId(e.target.value || null)}>
              <option value="">{tr('Не указан')}</option>
              {open.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </section>

      {res?.missing.length ? (
        <p role="alert" className="rounded-[10px] border border-loss/40 bg-loss/10 px-4 py-2.5 text-sm text-loss">
          {tr('Файл не похож на выгрузку сделок: нет колонок ')}{res.missing.join(', ')}.
        </p>
      ) : null}

      {res && !res.missing.length ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <p className="text-sm">
              {tr('Новых ')}<span className="num">{fresh.length}</span>
              {rows.length - fresh.length ? <span className="text-faint">{tr(' · уже в журнале ')}{rows.length - fresh.length}</span> : null}
              {res.errors.length ? <span className="text-loss">{tr(' · не прочитано строк ')}{res.errors.length}</span> : null}
              {fresh.length ? <span className={`num ml-2 ${tone(total)}`}>{usd(total, true)}</span> : null}
            </p>
            <Button kind="primary" onClick={run} disabled={busy || !fresh.length}>
              {busy ? tr('Добавляю…') : tr('Добавить {0}', fresh.length)}
            </Button>
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-panel text-left">
                <tr className="eyebrow">
                  <th className="px-5 py-2 font-normal">{tr('Дата NY')}</th>
                  <th className="px-2 py-2 font-normal">{tr('Вход–выход')}</th>
                  <th className="px-2 py-2 font-normal">{tr('Инстр.')}</th>
                  <th className="px-2 py-2 text-right font-normal">P&L</th>
                  <th className="px-5 py-2 text-right font-normal">R</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ p, dup, input }) => {
                  const a = nyParts(p.entryAt)
                  const b = nyParts(p.exitAt)
                  return (
                    <tr key={`${p.symbol}${p.side}${p.entryAt}`} className={`border-t border-line ${dup ? 'text-faint line-through' : ''}`}>
                      <td className="num px-5 py-2">{a.date}</td>
                      <td className="num px-2 py-2">
                        {a.time}–{b.time}
                        {input.outsideWindow && !dup ? <span className="ml-2 text-xs text-warn">{tr('вне окна')}</span> : null}
                      </td>
                      <td className="px-2 py-2">
                        {p.symbol} <span className="text-faint">{p.side === 'long' ? 'long' : 'short'} ×{p.qty}</span>
                      </td>
                      <td className={`num px-2 py-2 text-right ${dup ? '' : tone(input.pnlCents)}`}>{usd(input.pnlCents, true)}</td>
                      <td className="num px-5 py-2 text-right">{fmtR(input.r)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {res.errors.length ? (
              <p className="border-t border-line px-5 py-3 text-xs text-faint">
                {tr('Не прочитано: ')}{res.errors.slice(0, 8).map((e) => tr('строка {0} — {1}', e.line, e.reason)).join('; ')}
                {res.errors.length > 8 ? '…' : ''}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  )
}
