import { useState, useRef, type FormEvent } from 'react'
import {
  Search,
  SlidersHorizontal,
  Plus,
  X,
  Check,
  ArrowLeft,
  Pencil,
  Copy,
  Video,
  Image,
  Link2,
  Maximize2,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Trash2,
} from 'lucide-react'
import {
  api,
  shops,
  useApp,
  issues,
  caption,
  body,
  titleLine,
  Media,
  StoreIcon,
  money,
  PlatformIcon,
  age,
  Title,
  Empty,
  blank,
  skuOf,
  shopOf,
  clock,
  type Fields,
  type Offer,
  type Shop,
} from './ui'

const status = {
  review: 'Em revisão',
  pending: 'Pendentes',
  queued: 'Na fila',
  closed: 'Finalizadas',
  rejected: 'Rejeitadas',
}
const display = { ...status, pending: 'Pendente', closed: 'Finalizada', rejected: 'Rejeitada' }
function Message({ f }: { f: Fields }) {
  const [tg, setTg] = useState(false)
  const { state } = useApp()
  return (
    <>
      <div className="channels">
        {['WhatsApp', 'Telegram'].map((name, i) => (
          <button
            key={name}
            className={tg === !!i ? 'chosen' : ''}
            aria-pressed={tg === !!i}
            onClick={() => setTg(!!i)}
          >
            <PlatformIcon name={name.toLowerCase()} />
            {name}
          </button>
        ))}
      </div>
      <div className={'chat ' + (tg ? 'tg' : '')}>
        <div className="bubble">
          <Media f={f} />
          <div className="caption">
            <strong>{f.title ? titleLine(f) : 'Nome do produto'}</strong>
            <p>{body(f) || 'Descrição da oferta'}</p>
            <div>👇 Pega aqui</div>
            {f.link && shopOf(f.link) === f.shop ? (
              state.local && f.link.includes('demo-') ? (
                <span className="link">{f.link}</span>
              ) : (
                <a href={f.link} target="_blank" rel="noreferrer">
                  {f.link}
                </a>
              )
            ) : (
              <em>Link de afiliado pendente</em>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
function Preview({ o, back }: { o: Offer; back: () => void }) {
  const { run, state, busy, go, toast } = useApp(),
    s = state.settings
  const [confirm, setConfirm] = useState(false),
    [zoom, magnify] = useState(false),
    dialog = useRef<HTMLDialogElement>(null)
  const errors = issues(o)
  const editable = ['review', 'pending', 'rejected'].includes(o.status)
  const targets = state.destinations.filter((d) => d.active && d.phase === s.phase)
  async function approve() {
    if (
      !(await run(
        () =>
          api('/offers/' + o.id + '/approve', {
            version: o.version,
            revision: s.revision,
            publicOK: confirm,
          }),
        'Oferta adicionada à fila de envios.',
      ))
    )
      return
    back()
  }
  return (
    <section className="preview panel">
      <div className="previewhead">
        <button className="icon mobileBack" onClick={back} aria-label="Voltar à lista">
          <ArrowLeft size={19} />
        </button>
        <h2>Prévia da oferta</h2>
        <button
          className="icon"
          aria-label="Copiar legenda"
          title="Copiar legenda"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(caption(o))
              toast('Legenda copiada.')
            } catch {
              toast('Selecione o texto para copiar.')
            }
          }}
        >
          <Copy size={17} />
        </button>
        <button
          className="icon"
          title="Ampliar prévia"
          aria-label="Ampliar prévia"
          onClick={() => {
            magnify(true)
            dialog.current?.showModal()
          }}
        >
          <Maximize2 size={17} />
        </button>
      </div>
      <Message f={o} />
      <dialog ref={dialog} onClose={() => magnify(false)}>
        <div className="previewhead">
          <h2>{o.title}</h2>
          <button className="icon" aria-label="Fechar prévia" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {zoom && <Message f={o} />}
      </dialog>
      <div className="foot">
        {editable ? (
          <>
            {!!errors.length && <div className="warn">{errors[0]}</div>}
            <details className="targetsummary">
              <summary>
                <span>
                  {targets.length} {targets.length === 1 ? 'destino ativo' : 'destinos ativos'}
                </span>
                <ChevronDown size={15} />
              </summary>
              {targets.map((d) => (
                <div key={d.id}>
                  <PlatformIcon name={d.platform} />
                  {d.name}
                </div>
              ))}
              <a href="#destinos">Gerenciar destinos</a>
            </details>
            {s.phase === 'public' && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirm}
                  onChange={(e) => setConfirm(e.target.checked)}
                />
                Autorizo a divulgação no canal público de teste.
              </label>
            )}
            <div className="actions">
              <button
                title="Rejeitar oferta"
                className="danger square"
                disabled={busy || o.status === 'rejected'}
                aria-label="Rejeitar oferta"
                onClick={() => {
                  if (window.confirm('Rejeitar esta oferta?'))
                    run(
                      () => api('/offers/' + o.id + '/reject', { version: o.version }),
                      'Oferta rejeitada.',
                    ).then((ok) => {
                      if (ok) back()
                    })
                }}
              >
                <X size={19} />
              </button>
              <button onClick={() => go('ofertas/' + o.id)}>
                <Pencil size={15} />
                Editar
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  !!errors.length ||
                  !targets.length ||
                  o.status !== 'review' ||
                  (s.phase === 'public' && !confirm)
                }
                onClick={approve}
              >
                <Check size={17} />
                Aprovar e enfileirar
              </button>
            </div>
          </>
        ) : (
          <button
            className="primary wide"
            onClick={() => go(o.status === 'queued' ? 'fila' : 'historico')}
          >
            {o.status === 'queued' ? 'Ver fila de envios' : 'Ver histórico'}
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    </section>
  )
}
export function Offers() {
  const { state, go } = useApp()
  const [selected, select] = useState(sessionStorage.getItem('chosen') || ''),
    [detail, show] = useState(!!sessionStorage.getItem('chosen'))
  const [tab, setTab] = useState('all'),
    [query, search] = useState(''),
    [filters, filter] = useState(false),
    [store, choose] = useState(''),
    [source, origin] = useState(''),
    [kind, format] = useState(''),
    [day, setDay] = useState('')
  const norm = (q: string) =>
    q
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  const base = state.offers.filter(
    (o) =>
      (!store || store === o.shop) &&
      (!source || source === o.source) &&
      (!kind || (kind === 'video' ? o.video : !o.video && o.image)) &&
      (!day || day === clock(o.created).day) &&
      norm(o.title + ' ' + o.sku + ' ' + shops[o.shop]).includes(norm(query)),
  )
  const visible = base.filter((o) => tab === 'all' || o.status === tab)
  const current = visible.find((o) => o.id === selected) || visible[0]
  function back() {
    show(false)
    sessionStorage.removeItem('chosen')
  }
  function reset() {
    choose('')
    origin('')
    format('')
    setDay('')
    setTab('all')
    search('')
  }
  return (
    <div className={detail && current ? 'inDetail' : ''}>
      <Title title="Ofertas">
        <button
          className="primary"
          onClick={() => {
            sessionStorage.removeItem('chosen')
            go('ofertas/nova')
          }}
        >
          <Plus size={18} />
          Nova oferta
        </button>
      </Title>
      <div className="workspace">
        <section className="inbox panel">
          <div className="toolbar">
            <label className="search">
              <Search size={18} />
              <input
                aria-label="Buscar ofertas"
                placeholder="Buscar ofertas..."
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {query && (
                <button className="icon" aria-label="Limpar busca" onClick={() => search('')}>
                  <X size={15} />
                </button>
              )}
            </label>
            <button
              className={filters || store || source || kind || day ? 'tinted' : ''}
              aria-expanded={filters}
              onClick={() => filter(!filters)}
            >
              <SlidersHorizontal size={16} />
              Filtros
            </button>
          </div>
          {filters && (
            <div className="filters">
              <select aria-label="Loja" value={store} onChange={(e) => choose(e.target.value)}>
                <option value="">Todas as lojas</option>
                {Object.entries(shops).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
              <select aria-label="Fonte" value={source} onChange={(e) => origin(e.target.value)}>
                <option value="">Todas as fontes</option>
                {state.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select aria-label="Tipo de mídia" value={kind} onChange={(e) => format(e.target.value)}>
                <option value="">Todas as mídias</option>
                <option value="video">Vídeo</option>
                <option value="image">Foto</option>
              </select>
              <input
                type="date"
                aria-label="Data de criação"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
              <select value={tab} onChange={(e) => setTab(e.target.value)} aria-label="Situação">
                <option value="all">Todas</option>
                {Object.entries(status).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
              <button onClick={reset}>Limpar filtros</button>
            </div>
          )}
          <div className="tabs">
            {Object.entries({
              all: 'Todas',
              review: status.review,
              pending: status.pending,
              queued: status.queued,
            }).map(([k, label]) => (
              <button
                key={k}
                className={tab === k ? 'active' : ''}
                aria-pressed={tab === k}
                onClick={() => setTab(k)}
              >
                {label}
                <span>{k === 'all' ? base.length : base.filter((o) => o.status === k).length}</span>
              </button>
            ))}
          </div>
          <div className="list">
            {visible.map((o) => (
              <button
                key={o.id}
                className={'offer ' + (current?.id === o.id ? 'selected' : '')}
                aria-pressed={current?.id === o.id}
                onClick={() => {
                  select(o.id)
                  sessionStorage.setItem('chosen', o.id)
                  show(true)
                  if (innerWidth <= 900) window.scrollTo(0, 0)
                }}
              >
                <div className="thumb">
                  <Media f={o} small />
                  {!!o.video && (
                    <i>
                      <Video size={13} />
                    </i>
                  )}
                </div>
                <div className="info">
                  <strong>{o.title || 'Rascunho sem título'}</strong>
                  <div className="meta">
                    <StoreIcon name={o.shop} />
                    {shops[o.shop]}
                    <i />
                    {age(o.created)}
                  </div>
                  <span className={'badge ' + o.status}>
                    <i />
                    {display[o.status]}
                  </span>
                </div>
                <span className="price">{o.price ? money(o.price) : '—'}</span>
              </button>
            ))}
            {!visible.length && (
              <Empty
                title={
                  state.offers.length ? 'Nenhuma oferta encontrada' : 'Comece pela primeira oferta'
                }
              >
                {state.offers.length ? (
                  <button onClick={reset}>Mostrar todas as ofertas</button>
                ) : (
                  'Adicione um produto, uma mídia e o link da sua conta.'
                )}
              </Empty>
            )}
          </div>
        </section>
        {current ? (
          <Preview
            o={current}
            key={current.id + '-' + current.version + '-' + state.settings.revision}
            back={back}
          />
        ) : (
          <div className="panel">
            <Empty title="Prévia da oferta">Selecione uma oferta para conferir a mensagem.</Empty>
          </div>
        )}
      </div>
    </div>
  )
}
export function Editor({ detail }: { detail: string }) {
  const { state, go, run, busy } = useApp(),
    existing = state.offers.find((o) => o.id === detail)
  const [f, set] = useState<Fields>(existing || blank),
    [epoch] = useState(state.settings.epoch),
    [version] = useState(existing?.version)
  const request = useRef(crypto.randomUUID())
  const patch = (p: Partial<Fields>) => set((old) => ({ ...old, ...p }))
  const problems = issues(f)
  function back() {
    if (existing) sessionStorage.setItem('chosen', existing.id)
    go('ofertas')
  }
  if (detail !== 'nova' && !existing)
    return (
      <Empty title="Oferta indisponível">
        <a href="#ofertas">Voltar às ofertas</a>
      </Empty>
    )
  async function save(e: FormEvent) {
    e.preventDefault()
    let key = ''
    const ok = await run(
      async () => {
        key = (
          await api(
            '/offers' + (existing ? '/' + existing.id : ''),
            { ...f, epoch, version },
            existing ? 'PATCH' : 'POST',
            request.current,
          )
        ).id
      },
      problems.length ? 'Rascunho salvo.' : 'Oferta pronta para revisão.',
    )
    if (ok) {
      sessionStorage.setItem('chosen', key)
      go('ofertas')
    }
  }
  const exp = f.expires ? clock(f.expires) : null
  return (
    <>
      <Title title={existing ? 'Editar oferta' : 'Nova oferta'} back={back} />
      <div className="workspace editor">
        <form className="panel form" onSubmit={save}>
          <fieldset disabled={busy}>
            <h2>Dados da oferta</h2>
            <div className="pair">
              <label>
                Loja
                <select
                  value={f.shop}
                  onChange={(e) =>
                    patch({
                      shop: e.target.value as Shop,
                      confirmed: false,
                      link: '',
                      url: '',
                      sku: '',
                    })
                  }
                >
                  {Object.entries(shops).map(([v, s]) => (
                    <option key={v} value={v}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Preço (R$)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="10000000"
                  placeholder="0,00"
                  defaultValue={f.price ? f.price / 100 : ''}
                  onChange={(e) => patch({ price: Math.round(Number(e.target.value) * 100) })}
                />
              </label>
            </div>
            <label>
              Nome do produto
              <input
                maxLength={130}
                placeholder="Ex. Perfume 100 ml"
                value={f.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              Descrição
              <textarea
                rows={3}
                placeholder="Descreva a oferta em poucas palavras"
                value={f.text}
                maxLength={1600}
                onChange={(e) => patch({ text: e.target.value })}
              />
              <small>{caption(f).length} / 1.024 caracteres na legenda completa</small>
            </label>
            <h3>Mídia da oferta</h3>
            <p>O vídeo tem prioridade. Se ele faltar, usaremos a foto.</p>
            <div className="pair">
              {(['video', 'image'] as const).map((k) => (
                <div key={k} className="upload">
                  {f[k] ? (
                    <>
                      <span>{k === 'video' ? 'Vídeo anexado' : 'Foto anexada'}</span>
                      <button
                        type="button"
                        className="icon"
                        onClick={() => patch({ [k]: '' })}
                        aria-label={'Remover ' + k}
                      >
                        <Trash2 size={17} />
                      </button>
                    </>
                  ) : (
                    <label>
                      {k === 'video' ? <Video size={20} /> : <Image size={20} />}
                      <strong>{k === 'video' ? 'Anexar vídeo' : 'Anexar foto'}</strong>
                      <small>{k === 'video' ? 'MP4 até 20 MB' : 'JPG ou PNG até 5 MB'}</small>
                      <input
                        type="file"
                        aria-label={k === 'video' ? 'Anexar vídeo' : 'Anexar foto'}
                        accept={k === 'video' ? 'video/mp4' : 'image/jpeg,image/png'}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ''
                          if (file)
                            run(async () => {
                              if (file.size > (k === 'video' ? 20 : 5) * 1024 * 1024)
                                throw Error('Arquivo acima do limite.')
                              const result = await api('/media', file)
                              if (result.video !== (k === 'video'))
                                throw Error('Confira o formato do arquivo.')
                              patch({ [k]: result.key })
                            }, 'Arquivo anexado.')
                        }}
                      />
                    </label>
                  )}
                </div>
              ))}
            </div>
            <h3>Link e identificação</h3>
            <label>
              URL original do produto
              <input
                placeholder="https://"
                value={f.url}
                onChange={(e) => {
                  const url = e.target.value.trim()
                  patch({
                    url,
                    shop: shopOf(url) || f.shop,
                    sku: skuOf(url) || '',
                    confirmed: false,
                    link: '',
                  })
                }}
              />
            </label>
            <div className="pair">
              <label>
                Código do produto
                <input
                  placeholder="ID ou SKU da loja"
                  value={f.sku}
                  maxLength={100}
                  onChange={(e) => patch({ sku: e.target.value, confirmed: false })}
                />
              </label>
              <label>
                Validade em Brasília
                <input
                  type="datetime-local"
                  value={exp ? exp.day + 'T' + exp.time : ''}
                  onChange={(e) =>
                    patch({ expires: e.target.value ? Date.parse(e.target.value + ':00-03:00') : 0 })
                  }
                />
              </label>
            </div>
            <label>
              Link de afiliado
              <div className="flex">
                <input
                  placeholder="https://"
                  value={f.link}
                  onChange={(e) => patch({ link: e.target.value.trim(), confirmed: false })}
                />
                <button
                  type="button"
                  onClick={() =>
                    run(async () => {
                      const { link } = await api('/link', f)
                      patch({ link, confirmed: true })
                    }, 'Link gerado.')
                  }
                >
                  <Link2 size={16} />
                  Gerar link
                </button>
              </div>
            </label>
            {f.shop === 'ml' && (
              <a
                href="https://www.mercadolivre.com.br/l/afiliados-primeiros-passos"
                target="_blank"
                rel="noreferrer"
              >
                Abrir o gerador do Mercado Livre <ExternalLink size={13} />
              </a>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={f.confirmed}
                onChange={(e) => patch({ confirmed: e.target.checked })}
              />
              Conferi o produto e o link da minha conta.
            </label>
            {problems.length > 0 && (
              <div className="warn">
                {problems.map((p) => (
                  <div key={p}>{p}</div>
                ))}
              </div>
            )}
            <div className="actions">
              <button type="button" onClick={back}>
                Cancelar
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Salvando…' : problems.length ? 'Salvar rascunho' : 'Salvar oferta'}
              </button>
            </div>
          </fieldset>
        </form>
        <div className="panel preview">
          <div className="previewhead">
            <h2>Prévia da oferta</h2>
          </div>
          <Message f={f} />
        </div>
      </div>
    </>
  )
}
