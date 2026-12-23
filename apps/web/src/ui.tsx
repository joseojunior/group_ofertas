import { createContext, useContext, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Handshake,
  Music2,
  ShoppingBag,
  PackageSearch,
  type LucideIcon,
} from 'lucide-react'
import type { Fields, State, Shop } from '../../../packages/contracts'
export * from '../../../packages/contracts'
export * from '../../../packages/domain'
export async function api(
  path: string,
  data?: unknown,
  method = data === undefined ? 'GET' : 'POST',
  key = crypto.randomUUID(),
) {
  const file = data instanceof File
  const response = await fetch('/api/v1' + path, {
    method,
    headers: {
      'X-Panel': '1',
      'Idempotency-Key': key,
      'Content-Type': file ? data.type : 'application/json',
    },
    body: file ? data : data === undefined ? undefined : JSON.stringify(data),
  })
  const result: any = await response
    .json()
    .catch(() => ({ error: 'O servidor não respondeu. Atualize o painel.' }))
  if (!response.ok) throw new Error(result.error || 'Não foi possível concluir.')
  return result
}
export type Action = (task: () => Promise<unknown>, message?: string) => Promise<boolean>
export const Ctx = createContext<{
  state: State
  busy: boolean
  run: Action
  go: (path: string) => void
  toast: (s: string) => void
}>(null!)
export const useApp = () => useContext(Ctx)
export const date = (ms: number) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(ms)
export function age(n: number) {
  const m = Math.max(0, Math.floor((Date.now() - n) / 60000))
  return m === 0 ? 'Agora' : m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' : date(n)
}
export function PlatformIcon({ name }: { name: string }) {
  return name === 'telegram' ? (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="11.5" fill="#249edd" />
      <path
        fill="white"
        d="M5 11.6 18 6.5q.9-.3.7.8l-2 10q-.3 1-1.1.5l-4.5-3.4 5-5.2q.2-.5-.4-.2l-6.2 4.2-4.4-1q-.7-.2-.1-.6"
      />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path fill="#16b85a" d="M4 18A10.5 10.5 0 1 1 8 22l-7 1Z" />
      <path
        fill="white"
        d="M8 6c-2 1-2 4-1 6 2 3 5 6 9 6 2 0 3-2 2-3l-3-1.5-1.5 1.5c-1.7-.3-4-2.4-4.5-4l1.2-1.5L9 6z"
      />
    </svg>
  )
}
export function StoreIcon({ name }: { name: Shop }) {
  const Icon = name === 'ml' ? Handshake : name === 'shopee' ? ShoppingBag : Music2
  return (
    <i className={'shop ' + name}>
      <Icon size={13} strokeWidth={2.4} />
    </i>
  )
}
export function Empty({
  title,
  children,
  icon: Icon = PackageSearch,
}: {
  title: string
  children: ReactNode
  icon?: LucideIcon
}) {
  return (
    <div className="empty">
      <Icon size={34} strokeWidth={1.45} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  )
}
export function Title({
  title,
  children,
  back,
}: {
  title: string
  children?: ReactNode
  back?: () => void
}) {
  return (
    <div className="title">
      <div className="flex">
        {back && (
          <button className="icon" onClick={back} aria-label="Voltar">
            <ArrowLeft />
          </button>
        )}
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  )
}
export const mediaUrl = (key: string) => (key.startsWith('demo/') ? '/' + key : '/api/v1/media/' + key)
export function Media({ f, small = false }: { f: Fields; small?: boolean }) {
  return f.video ? (
    <video
      preload="metadata"
      muted={small}
      playsInline
      poster={f.image ? mediaUrl(f.image) : undefined}
      controls={!small}
      src={mediaUrl(f.video) + '#t=0.1'}
    />
  ) : f.image ? (
    <img src={mediaUrl(f.image)} alt={small ? '' : f.title} />
  ) : (
    <span className="placeholder">
      <PackageSearch size={small ? 20 : 32} />
      {!small && 'Aguardando mídia'}
    </span>
  )
}
export function Back({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button className="ghost" onClick={onClick}>
      <ChevronRight size={17} style={{ transform: 'rotate(180deg)' }} />
      {children}
    </button>
  )
}
