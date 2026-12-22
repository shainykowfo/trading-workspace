import type { ReactNode } from 'react'

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | null
  options: { value: T; label: string; tone?: 'gain' | 'loss' | 'be' }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-[10px] bg-panel p-[3px]">
      {options.map((o) => {
        const on = value === o.value
        // Выбранный вариант с тоном — заливка своим цветом (Профит — лайм, Убыток — красный, BE — жёлтый, Long/Short так же).
        const tone =
          o.tone === 'gain'
            ? 'bg-gain/15 text-gain shadow-[inset_0_0_0_1px_rgb(191_245_73/0.35)]'
            : o.tone === 'loss'
              ? 'bg-loss/15 text-loss shadow-[inset_0_0_0_1px_rgb(229_72_77/0.35)]'
              : o.tone === 'be'
                ? 'bg-be/15 text-be shadow-[inset_0_0_0_1px_rgb(161_161_166/0.35)]'
                : 'bg-on text-fg'
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`min-h-8 rounded-[7px] px-3.5 text-[13px] whitespace-nowrap transition-colors ${on ? tone : 'text-faint hover:text-fg'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Chips({
  options,
  selected,
  onToggle,
  label,
}: {
  options: string[]
  selected: string[]
  onToggle: (v: string) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = selected.includes(o)
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(o)}
            className={`min-h-10 rounded-full border px-3.5 text-sm transition-colors ${
              on ? 'border-fg/40 bg-raised text-fg' : 'border-line text-mute hover:border-control hover:text-fg'
            }`}
          >
            {o}
          </button>
        )
      })}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-mute">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-faint">{hint}</span> : null}
    </label>
  )
}

export const inputCls =
  'min-h-11 w-full rounded-[10px] border border-control bg-panel px-3.5 text-fg placeholder:text-faint focus:border-accent focus:outline-none'

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 eyebrow">{title}</legend>
      {children}
    </fieldset>
  )
}

export function Button({
  children,
  onClick,
  kind = 'ghost',
  disabled,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  kind?: 'primary' | 'ghost' | 'danger'
  disabled?: boolean
  type?: 'button' | 'submit'
}) {
  const cls =
    kind === 'primary'
      ? 'bg-accent text-black font-semibold hover:bg-accent-hi disabled:bg-white/[0.06] disabled:text-faint disabled:opacity-100'
      : kind === 'danger'
        ? 'text-loss hover:bg-loss/10'
        : 'text-fg hover:bg-raised'
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`min-h-10 rounded-[10px] px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${cls}`}
    >
      {children}
    </button>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card px-6 py-10 text-center text-sm text-mute">{children}</div>
}
