import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Radio,
  Menu,
  ChevronRight,
  History,
  Settings2,
  ListOrdered,
  Play,
  Pause,
  CheckCircle2,
  TriangleAlert,
  X,
  FlaskConical,
  Plug,
  Tags,
  PanelsTopLeft,
  Send,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { Ctx, api, type State, type Action } from './ui'
import { Offers, Editor } from './offers'
import { Queue, Config } from './operations'
const links: Record<string, [string, LucideIcon]> = {
  ofertas: ['Ofertas', Tags],
  fila: ['Fila de envios', ListOrdered],
  historico: ['Histórico', History],
  fontes: ['Fontes', Radio],
  destinos: ['Destinos', Send],
  integracoes: ['Integrações', Plug],
  configuracoes: ['Configurações', Settings2],
}
const navigate = (s: string) => (location.hash = s)
function App() {
  const [state, setState] = useState<State>(),
    [error, setError] = useState(''),
    [hash, setHash] = useState(location.hash)
  const [mobile, setMobile] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, notify] = useState<{ msg: string; bad: boolean }>()
  const [raw, detail] = hash.replace('#', '').split('/')
  const view = links[raw] ? raw : 'ofertas'
  const revision = useRef(0),
    pending = useRef(false)
  const refresh = useCallback(async () => {
    const n = ++revision.current
    const data = await api('/state')
    if (n === revision.current) {
      setState(data)
      setError('')
    }
  }, [])
  const run: Action = async (task, msg) => {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    notify(undefined)
    try {
      await task()
      await refresh()
      if (msg) notify({ msg, bad: false })
      return true
    } catch (err) {
      notify({ msg: (err as Error).message, bad: true })
      await refresh().catch(() => {})
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    const reload = () => {
      if (!pending.current) refresh().catch((err) => setError(err.message))
    }
    reload()
    const int = setInterval(() => {
      if (!document.hidden) reload()
    }, 20000)
    const change = () => {
      setHash(location.hash)
      setMobile(false)
      window.scrollTo(0, 0)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobile(false)
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('keydown', escape)
    return () => {
      clearInterval(int)
      window.removeEventListener('hashchange', change)
      window.removeEventListener('keydown', escape)
    }
  }, [refresh])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => notify(undefined), notice.bad ? 7500 : 3600)
      return () => clearTimeout(t)
    }
  }, [notice])
  useEffect(() => {
    document.title = links[view][0] + ' · Disparo'
  }, [view])
  if (!state)
    return (
      <div className="loading">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={() => location.reload()}>Tentar novamente</button>
          </>
        ) : (
          <>
            <img src="/mark.svg" width="38" alt="Disparo" />
            <div className="skeleton" />
            Carregando ofertas…
          </>
        )}
      </div>
    )
  const s = state.settings
  const count = state.publications.filter((p) =>
    p.deliveries.some((t) => ['waiting', 'retry', 'sending'].includes(t.state)),
  ).length
  const toggle = () =>
    run(
      () => api('/scheduler', { ...s, paused: +!s.paused }, 'PATCH'),
      s.paused ? 'Fila ativada. Os horários configurados serão respeitados.' : 'Fila pausada.',
    )
  return (
    <Ctx.Provider
      value={{ state, busy, run, go: navigate, toast: (msg) => notify({ msg, bad: false }) }}
    >
      <div className={'shell ' + (mobile ? 'open' : '')}>
        {mobile && (
          <button aria-label="Fechar menu" className="scrim" onClick={() => setMobile(false)} />
        )}
        <aside>
          <a href="#ofertas" className="logo" onClick={() => setMobile(false)}>
            <img width="34" height="34" src="/mark.svg" alt="" />
            Disparo
          </a>
          <nav>
            {Object.entries(links).map(([k, [label, Icon]], i) => (
              <div key={k}>
                {(i === 0 || i === 3) && (
                  <div className="section">{i === 0 ? 'Operação' : 'Gerenciar'}</div>
                )}
                <a
                  href={'#' + k}
                  aria-current={view === k ? 'page' : undefined}
                  onClick={() => setMobile(false)}
                >
                  <Icon size={19} />
                  {label}
                  {k === 'fila' && count > 0 && <b>{count}</b>}
                </a>
              </div>
            ))}
          </nav>
          <div className="sidebottom">
            <a href="#configuracoes" className="quota">
              <div>
                <span>Ofertas hoje</span>
                <strong>
                  {state.today} / {s.daily_max}
                </strong>
              </div>
              <progress value={state.today} max={s.daily_max} />
              <div>
                {s.start} – {s.end} · Brasília
              </div>
            </a>
            <div className="account">
              <div className="avatar">
                <UsersRound size={18} />
              </div>
              <div>
                <strong>{state.user}</strong>
                <span>Rodada {s.phase === 'internal' ? 'interna' : 'pública'}</span>
              </div>
            </div>
          </div>
        </aside>
        <div className="stage">
          <header>
            <button className="icon hamburger" aria-label="Abrir menu" onClick={() => setMobile(true)}>
              <Menu />
            </button>
            <div className="crumb">
              <PanelsTopLeft size={17} />
              {['ofertas', 'fila', 'historico'].includes(view) ? 'Operação' : 'Gerenciar'}
              <ChevronRight size={14} />
              <strong>{links[view][0]}</strong>
            </div>
            <div className="topend">
              <span className="mode">
                <FlaskConical size={16} />
                {state.local
                  ? 'Simulação local'
                  : s.phase === 'public'
                    ? 'Teste público'
                    : 'Teste interno'}
              </span>
              <div className="divider" />
              <button
                className="queueToggle"
                disabled={busy}
                onClick={toggle}
                aria-label={s.paused ? 'Ativar fila' : 'Pausar fila'}
              >
                <i className={s.paused ? 'dot orange' : 'dot green'} />
                {s.paused ? 'Fila pausada' : 'Fila ativa'}
                <span>
                  {s.paused ? (
                    <Play size={13} fill="currentColor" />
                  ) : (
                    <Pause size={13} fill="currentColor" />
                  )}
                </span>
              </button>
            </div>
          </header>
          <main>
            {error && <div className="warn">Dados desatualizados. {error}</div>}
            {view === 'ofertas' ? (
              detail ? (
                <Editor key={detail} detail={detail} />
              ) : (
                <Offers />
              )
            ) : view === 'fila' || view === 'historico' ? (
              <Queue history={view === 'historico'} />
            ) : (
              <Config key={view + detail} view={view} detail={detail} />
            )}
          </main>
        </div>
        {notice && (
          <div role={notice.bad ? 'alert' : 'status'} className={'toast ' + (notice.bad ? 'bad' : '')}>
            {notice.bad ? <TriangleAlert /> : <CheckCircle2 />}
            {notice.msg}
            <button aria-label="Fechar" onClick={() => notify(undefined)}>
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
