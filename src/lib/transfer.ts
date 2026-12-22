// Перенос токена на iPhone: ноутбук шифрует {token, repo, branch} PIN-кодом (PBKDF2 → AES-GCM) и показывает QR.
// На телефоне код вставляется в приложении с иконки (у Safari и иконки разные хранилища) и открывается тем же PIN.
import { tr } from './i18n'
import type { SyncConfig } from './sync'

const enc = new TextEncoder()
const ITER = 210_000

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(t, (c) => c.charCodeAt(0))
}

async function keyFrom(pin: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function sealConfig(cfg: SyncConfig, pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pin, salt), enc.encode(JSON.stringify(cfg))))
  const all = new Uint8Array(28 + ct.length)
  all.set(salt)
  all.set(iv, 16)
  all.set(ct, 28)
  return `nym1.${b64url(all)}`
}

/** Код или ссылка с кодом → настройки синка. Ошибка — неверный PIN или код. */
export async function openConfig(code: string, pin: string): Promise<SyncConfig> {
  const m = /nym1\.([A-Za-z0-9_-]+)/.exec(code)
  if (!m) throw new Error(tr('Это не код Trading Workspace.'))
  const all = unb64url(m[1])
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(16, 28) }, await keyFrom(pin, all.slice(0, 16)), all.slice(28))
    const cfg = JSON.parse(new TextDecoder().decode(pt)) as SyncConfig
    if (!cfg.token || !cfg.repo) throw new Error()
    return cfg
  } catch {
    throw new Error(tr('PIN не подходит.'))
  }
}

export function randomPin(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
}
