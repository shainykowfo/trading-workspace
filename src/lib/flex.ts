// Monte Carlo для funded LucidFlex (правила — справка Lucid «LucidFlex Payouts», сверено 06.12.2026).
// Выплата: 5 дней с прибылью ≥ minDay за цикл, профит цикла > 0, запрос от $500 и не больше 50 % профита (cap).
// MLL тянется по закрытию дня и встаёт на +$100, когда дорастёт; запрос выплаты сразу ставит его на +$100.

export interface FlexRules {
  mll: number
  minDay: number
  cap: number
  dll: number
}

export const FLEX: Record<'25K' | '50K', FlexRules> = {
  '25K': { mll: 1000, minDay: 100, cap: 1000, dll: 600 },
  '50K': { mll: 2000, minDay: 150, cap: 2000, dll: 1200 },
}

const MIN_PAYOUT = 500
const LOCK = 100
const MAX_PAYOUTS = 5
/** После убытка вторая сделка за день бывает примерно в половине случаев (до 2 сделок в день). */
const P_SECOND = 0.5

export interface FlexInput {
  risk: number
  /** 0..1 */
  wr: number
  /** Выигрыш в R. */
  rr: number
  tradesPerMonth: number
  /** $ на сделку: комиссии и проскальзывание. */
  fee: number
  days: number
}

export interface FlexStats {
  /** Доля прогонов с хотя бы одной выплатой за срок. */
  pPayout: number
  /** Средняя сумма тебе (90 %) за срок. */
  paid: number
  /** Доля слитых аккаунтов за срок. */
  pBlown: number
  /** Медиана торговых дней до первой выплаты (среди тех, у кого она была). */
  daysToPayout: number | null
}

/** Детерминированный ГСЧ: цифры на экране не прыгают при каждом рендере. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function simulateFlex(rules: FlexRules, inp: FlexInput, runs = 4000, seed = 1): FlexStats {
  const rand = rng(seed)
  const pDay = Math.min(1, inp.tradesPerMonth / (21 * (1 + P_SECOND * (1 - inp.wr))))
  const win = inp.rr * inp.risk - inp.fee
  const loss = -inp.risk - inp.fee
  let payoutRuns = 0
  let paidSum = 0
  let blown = 0
  const first: number[] = []
  for (let i = 0; i < runs; i++) {
    let bal = 0
    let peak = 0
    let floor = -rules.mll
    let locked = false
    let green = 0
    let cycleStart = 0
    let payouts = 0
    let firstDay = 0
    let dead = false
    for (let d = 1; d <= inp.days && !dead; d++) {
      if (rand() >= pDay) continue
      const dayStart = bal
      for (let n = 0; n < 2; n++) {
        const won = rand() < inp.wr
        bal += won ? win : loss
        if (bal <= floor) {
          dead = true
          break
        }
        if (won || dayStart - bal >= rules.dll || rand() >= P_SECOND) break
      }
      if (dead) break
      if (bal - dayStart >= rules.minDay) green++
      if (!locked) {
        peak = Math.max(peak, bal)
        floor = Math.min(peak - rules.mll, LOCK)
        locked = floor >= LOCK
      }
      if (green >= 5 && bal - cycleStart > 0 && bal * 0.5 >= MIN_PAYOUT && payouts < MAX_PAYOUTS) {
        const amount = Math.min(Math.floor(bal * 0.5), rules.cap)
        bal -= amount
        paidSum += amount * 0.9
        payouts++
        green = 0
        cycleStart = bal
        floor = LOCK
        locked = true
        firstDay ||= d
      }
    }
    if (dead) blown++
    if (payouts) {
      payoutRuns++
      first.push(firstDay)
    }
  }
  first.sort((a, b) => a - b)
  return { pPayout: payoutRuns / runs, paid: paidSum / runs, pBlown: blown / runs, daysToPayout: first.length ? first[Math.floor(first.length / 2)] : null }
}
