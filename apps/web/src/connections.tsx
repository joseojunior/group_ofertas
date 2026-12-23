import { useRef, useState, useEffect, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import {
  credentialFields,
  type Connection,
  type CredentialField,
  type CredentialValues,
  type GroupPage,
  type Inbox,
  normalizedOrigin,
  isOrkesio,
} from '../../../packages/contracts/integrations'
import { Title, api, providers, PlatformIcon, StoreIcon, date, useApp, type Provider } from './ui'
import './connections.css'

const labels: Record<CredentialField, string> = {
  UAZ_URL: 'URL do servidor',
  ORK_INBOX_ID: 'ID da inbox',
  ORK_WEBHOOK_SECRET: 'Segredo do webhook',
  UAZ_INSTANCE: 'Nome da instância',
  UAZ_TOKEN: 'Token da instância',
  TELEGRAM_TOKEN: 'Token do bot',
  TELEGRAM_SECRET: 'Segredo do webhook',
  ML_TOKEN: 'Token de acesso',
  SHOPEE_ID: 'App ID',
  SHOPEE_SECRET: 'App Secret',
  TIKTOK_KEY: 'App Key',
  TIKTOK_SECRET: 'App Secret',
  TIKTOK_TOKEN: 'Token do criador',
}
function Test({ connection: c, disabled = false }: { connection: Connection; disabled?: boolean }) {
  const { busy, run } = useApp()
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={() =>
        run(
          () => api('/integrations/' + c.provider + '/check', {}),
          'Conexão verificada. Nenhum disparo foi feito.',
        )
      }
    >
      <ShieldCheck size={16} />
      Testar conexão
    </button>
  )
}
function Credentials({ connection: c }: { connection: Connection }) {
  const { state, run, busy, go } = useApp()
  const [values, set] = useState<CredentialValues>({})
  const p = c.provider,
    wa = p === 'whatsapp'
  const [inboxList, showInboxes] = useState<Inbox[] | null>(null)
  const server = (values.UAZ_URL ?? c.display.UAZ_URL ?? '').trim()
  const orkesio = wa && (!server || isOrkesio(normalizedOrigin(server)))
  const changedHost =
    !!c.display.UAZ_URL &&
    normalizedOrigin(server).toLowerCase().replace(/\/$/, '') !== c.display.UAZ_URL.replace(/\/$/, '')
  const inboxId = values.ORK_INBOX_ID ?? c.display.ORK_INBOX_ID ?? ''
  function change(k: CredentialField, v: string) {
    if (k === 'UAZ_URL' || k === 'UAZ_TOKEN') {
      showInboxes(null)
      if (k === 'UAZ_URL')
        set({ ...values, [k]: v, ORK_INBOX_ID: '', ORK_WEBHOOK_SECRET: '', UAZ_INSTANCE: '' })
      else set({ ...values, [k]: v })
    } else set({ ...values, [k]: v })
  }
  async function loadInboxes() {
    await run(async () => {
      const result: { inboxes: Inbox[] } = await api('/integrations/whatsapp/inboxes', {
        url: server,
        token: values.UAZ_TOKEN,
      })
      showInboxes(result.inboxes)
      const choice =
        result.inboxes.length === 1
          ? result.inboxes[0].id
          : result.inboxes.find((i) => i.id === inboxId)?.id || ''
      set({ ...values, ORK_INBOX_ID: choice })
    })
  }
  const write = state.canManageCredentials && state.credentialsReady
  const changes = Object.fromEntries(
    Object.entries(values)
      .map(([k, v]) => [k, v.trim()])
      .filter(
        ([k, v]) =>
          v && (c.display[k as CredentialField] !== v || (changedHost && k === 'ORK_INBOX_ID')),
      ),
  )
  async function save(ev: FormEvent) {
    ev.preventDefault()
    if (
      await run(
        () =>
          api('/integrations/' + p + '/credentials', { revision: c.revision, values: changes }, 'PUT'),
        'Credenciais salvas no servidor.',
      )
    )
      set({})
  }
  return (
    <>
      <Title
        title={wa ? (orkesio ? 'WhatsApp · Orkesio' : 'WhatsApp · UAZAPI') : providers[p]}
        back={() => go('integracoes')}
      />
      <section className="panel form accessForm">
        <div className="flex">
          <KeyRound size={19} />
          <h2>Credenciais</h2>
          <span className={'badge ' + (c.configured ? 'accepted' : '')}>
            <i />
            {c.configured ? 'Configuradas' : 'Pendente'}
          </span>
        </div>
        <p>
          {wa
            ? orkesio
              ? 'Informe o subdomínio ou a URL da Orkesio e o token da inbox. Busque as contas disponíveis e escolha qual WhatsApp usar.'
              : 'Servidor UAZAPI anterior. Use o token da instância conectada ao WhatsApp.'
            : 'Informe os dados da conta que a equipe usará nesta integração.'}
        </p>
        {!write && (
          <div className="warn">
            {!state.canManageCredentials
              ? 'A edição das credenciais exige acesso de administrador.'
              : 'A chave de proteção precisa ser configurada no servidor.'}
          </div>
        )}
        <form onSubmit={save} autoComplete="off">
          <fieldset disabled={!write || busy}>
            {credentialFields[p].map((k) => {
              if ((k === 'UAZ_INSTANCE' && orkesio) || (k.startsWith('ORK_') && !orkesio)) return null
              if (k === 'ORK_INBOX_ID')
                return (
                  <div className="inboxSearch" key={k}>
                    <div className="flex">
                      <strong>Conta do WhatsApp</strong>
                      <button
                        type="button"
                        onClick={loadInboxes}
                        disabled={
                          !server ||
                          !(
                            values.UAZ_TOKEN?.trim() ||
                            (!changedHost && c.present.includes('UAZ_TOKEN'))
                          )
                        }
                      >
                        <Search size={15} />
                        Buscar inboxes
                      </button>
                    </div>
                    {inboxList?.length ? (
                      <label>
                        Inbox
                        <select
                          required
                          value={inboxId}
                          onChange={(ev) => change('ORK_INBOX_ID', ev.target.value)}
                        >
                          <option value="">Selecione uma inbox</option>
                          {inboxList.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name === i.id ? i.id : i.name + ' · ' + i.id}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label>
                        ID da inbox
                        <input
                          value={inboxId}
                          required
                          placeholder="Buscar acima ou informar o ID"
                          maxLength={128}
                          autoComplete="off"
                          onChange={(ev) => change('ORK_INBOX_ID', ev.target.value)}
                        />
                      </label>
                    )}
                    {inboxList?.length === 0 && (
                      <small role="status">
                        Este token não retornou inboxes de WhatsApp Web. Confira as permissões.
                      </small>
                    )}
                  </div>
                )
              const secret = k !== 'UAZ_URL' && k !== 'UAZ_INSTANCE'
              const optional =
                k === 'UAZ_INSTANCE' || k === 'TELEGRAM_SECRET' || k === 'ORK_WEBHOOK_SECRET'
              const present =
                c.present.includes(k) &&
                !(changedHost && secret) &&
                !(k === 'ORK_WEBHOOK_SECRET' && inboxId !== c.display.ORK_INBOX_ID)
              const hint =
                present && secret
                  ? 'Já salvo. Deixe em branco para manter.'
                  : k === 'UAZ_URL'
                    ? 'https://empresa.orkesio.dev'
                    : k === 'ORK_WEBHOOK_SECRET'
                      ? 'whsec_… · para receber mensagens'
                      : k === 'UAZ_INSTANCE'
                        ? 'Usado na recepção de mensagens'
                        : 'Informe o valor'
              return (
                <label key={k}>
                  <span>
                    {k === 'UAZ_TOKEN' && orkesio ? 'Token da inbox' : labels[k]}
                    {optional && <small> · opcional para consulta</small>}
                  </span>
                  <input
                    type={secret ? 'password' : 'text'}
                    autoComplete={secret ? 'new-password' : 'off'}
                    spellCheck={false}
                    autoCapitalize="none"
                    placeholder={hint}
                    maxLength={4096}
                    required={!optional && (!present || !secret)}
                    value={values[k] ?? c.display[k] ?? ''}
                    onChange={(ev) => change(k, ev.target.value)}
                  />
                </label>
              )
            })}
            <small className="secretHint">
              <LockKeyhole size={15} />
              Os tokens ficam criptografados no servidor e não são exibidos após salvar.
            </small>
            <div className="actions">
              <button type="button" onClick={() => go('integracoes')}>
                Cancelar
              </button>
              <button
                className="primary"
                disabled={!Object.keys(changes).length || (orkesio && !inboxId.trim())}
              >
                Salvar credenciais
              </button>
            </div>
          </fieldset>
        </form>
        {c.configured && (
          <div className="connectionResult">
            <p>
              {c.note || 'Teste a conexão para validar o acesso.'} {c.updated ? date(c.updated) : ''}
            </p>
            <div className="actions">
              <Test connection={c} disabled={!!Object.keys(changes).length} />
              {wa && (
                <button
                  className="tinted"
                  disabled={busy || !!Object.keys(changes).length}
                  onClick={() => go('destinos/grupos')}
                >
                  Buscar grupos
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        )}
        {c.saved && write && (
          <button
            className="ghost remove"
            disabled={busy}
            onClick={async () => {
              if (
                confirm(
                  'Remover as credenciais salvas pelo painel? Se houver credenciais do servidor, elas voltarão a valer.',
                )
              ) {
                if (
                  await run(
                    () =>
                      api('/integrations/' + p + '/credentials', { revision: c.revision }, 'DELETE'),
                    'Configuração do painel removida.',
                  )
                )
                  set({})
              }
            }}
          >
            Remover credenciais do painel
          </button>
        )}
      </section>
    </>
  )
}

export function Connections({ detail, settings = false }: { detail?: string; settings?: boolean }) {
  const { state, go } = useApp()
  const active = state.connections.find((c) => c.provider === detail)
  if (active) return <Credentials key={active.provider + active.revision} connection={active} />
  return (
    <>
      <Title title={settings ? 'Configurações' : 'Integrações'} />
      {settings && <SettingsTabs credentials />}
      <section className="panel connections">
        <div className="row">
          <div className="stack">
            <h2>Credenciais das integrações</h2>
            <p>
              {state.local
                ? 'As buscas e os testes de conexão consultam as contas reais. Os disparos continuam simulados.'
                : 'Configure as contas e verifique o acesso sem disparar mensagens.'}
            </p>
          </div>
        </div>
        {state.connections.map((c) => (
          <div key={c.provider} className="row connection">
            <div className="providerIcon">
              {c.provider === 'whatsapp' || c.provider === 'telegram' ? (
                <PlatformIcon name={c.provider} />
              ) : (
                <StoreIcon name={c.provider} />
              )}
            </div>
            <div className="stack">
              <h3>
                {providers[c.provider]}
                {c.provider === 'whatsapp'
                  ? c.configured && !c.orkesio
                    ? ' · UAZAPI'
                    : ' · Orkesio'
                  : ''}
              </h3>
              <small>
                {c.note ||
                  (c.configured
                    ? 'Credenciais configuradas'
                    : c.provider === 'whatsapp'
                      ? 'Conecte a conta para buscar grupos e canais.'
                      : 'Aguardando credenciais')}
              </small>
            </div>
            <div className="actions">
              {c.configured && <Test connection={c} />}
              {state.canManageCredentials && (
                <button
                  className={c.provider === 'whatsapp' && !c.configured ? 'primary' : ''}
                  aria-label={(c.configured ? 'Editar' : 'Configurar') + ' ' + providers[c.provider]}
                  onClick={() => go('integracoes/' + c.provider)}
                >
                  {c.configured ? 'Editar credenciais' : 'Configurar'}
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
          </div>
        ))}
      </section>
    </>
  )
}
export function SettingsTabs({ credentials = false }: { credentials?: boolean }) {
  return (
    <div className="settingsTabs">
      <a href="#configuracoes" aria-current={!credentials ? 'page' : undefined}>
        <Settings2 size={17} />
        Fila e rodadas
      </a>
      <a href="#configuracoes/credenciais" aria-current={credentials ? 'page' : undefined}>
        <KeyRound size={17} />
        Credenciais
      </a>
    </div>
  )
}
type Group = GroupPage['groups'][number]
function GroupPicker({
  channel,
  dest,
  selected,
  select,
}: {
  channel: boolean
  dest: boolean
  selected: string
  select: (g: Group) => void
}) {
  const { state, toast } = useApp()
  const config = state.connections.find((c) => c.provider === 'whatsapp')!
  const [page, setPage] = useState<GroupPage>({ groups: [], nextOffset: null })
  const [query, search] = useState(''),
    [loading, setLoading] = useState(true),
    [error, fail] = useState('')
  const seq = useRef(0)
  async function fetchPage(offset = 0, force = false, cursor?: string) {
    const n = ++seq.current
    setLoading(true)
    fail('')
    try {
      const data: GroupPage = await api('/integrations/whatsapp/groups', {
        search: query.trim(),
        offset,
        force,
        cursor,
        kind: channel ? 'channel' : 'group',
      })
      if (n !== seq.current) return
      setPage((prev) => ({
        groups:
          offset || cursor
            ? [...prev.groups, ...data.groups.filter((g) => !prev.groups.some((s) => s.jid === g.jid))]
            : data.groups,
        nextOffset: data.nextOffset,
        nextCursor: data.nextCursor,
      }))
    } catch (err) {
      if (n === seq.current) fail((err as Error).message)
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }
  useEffect(() => {
    if (!config.configured) return
    setLoading(true)
    setPage({ groups: [], nextOffset: null })
    fail('')
    const token = window.setTimeout(() => fetchPage(), query ? 340 : 0)
    return () => {
      seq.current++
      window.clearTimeout(token)
    }
  }, [query, config.revision, config.configured])
  if (!config.configured)
    return (
      <div className="configureCall">
        <UsersRound size={22} />
        <div className="stack">
          <strong>Buscar grupos do WhatsApp</strong>
          <p>Conecte a Orkesio para escolher um grupo pelo nome ou ID.</p>
        </div>
        <a href="#integracoes/whatsapp">
          Configurar WhatsApp <ArrowRight size={15} />
        </a>
      </div>
    )
  const exists = (g: Group) =>
    dest
      ? state.destinations.some((d) => d.platform === 'whatsapp' && d.external === g.jid)
      : state.sources.some((d) => d.provider === 'whatsapp' && d.external === g.jid)
  return (
    <div className="picker">
      <div className="flex">
        <h3>{channel ? 'Canais' : 'Grupos'} do WhatsApp</h3>
        <button type="button" className="ghost" disabled={loading} onClick={() => fetchPage(0, true)}>
          <RefreshCw size={14} />
          Atualizar
        </button>
      </div>
      <div className="groupQuery">
        <Search size={17} />
        <input
          type="search"
          maxLength={120}
          aria-label={channel ? 'Buscar canal por nome ou ID' : 'Buscar grupo por nome ou ID'}
          placeholder="Buscar por nome ou ID"
          value={query}
          onChange={(ev) => search(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') ev.preventDefault()
          }}
        />
      </div>
      <div className="groupList" aria-busy={loading}>
        {error ? (
          <div role="alert" className="warn">
            {error}{' '}
            <button className="ghost" type="button" onClick={() => fetchPage()}>
              Tentar novamente
            </button>
          </div>
        ) : (
          <>
            {page.groups.map((g) => {
              const registered = exists(g)
              const deny = dest && (!g.allowed || g.readOnly)
              const active = selected === g.jid
              return (
                <div className={'groupRow' + (active ? ' picked' : '')} key={g.jid}>
                  <button
                    type="button"
                    className="chooseGroup"
                    disabled={deny || registered}
                    aria-pressed={active}
                    onClick={() => select(g)}
                  >
                    {active ? <CheckCircle2 size={17} /> : <UsersRound size={17} />}
                    <div className="stack">
                      <strong>{g.name}</strong>
                      <small>{g.jid}</small>
                    </div>
                    {registered || deny ? (
                      <small>
                        {registered
                          ? 'Já cadastrado'
                          : g.readOnly
                            ? 'Somente leitura'
                            : 'Fora do piloto'}
                      </small>
                    ) : active ? (
                      <Check size={16} />
                    ) : (
                      <ChevronRight size={15} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="icon"
                    title="Copiar ID"
                    aria-label={'Copiar ID de ' + g.name}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(g.jid)
                        toast('ID copiado.')
                      } catch {
                        toast('Selecione o ID do grupo para copiar.')
                      }
                    }}
                  >
                    <Copy size={15} />
                  </button>
                </div>
              )
            })}
            {loading ? (
              <p role="status">Buscando {channel ? 'canais' : 'grupos'}…</p>
            ) : !page.groups.length ? (
              <p>
                Nenhum {channel ? 'canal' : 'grupo'} encontrado. Confira o nome, o ID ou a conta
                conectada.
              </p>
            ) : null}
            {(page.nextOffset !== null || page.nextCursor) && !loading && (
              <button
                type="button"
                className="ghost wide"
                onClick={() => fetchPage(page.nextOffset ?? 0, false, page.nextCursor ?? undefined)}
              >
                Carregar mais grupos
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export function Register({ dest, close }: { dest: boolean; close: () => void }) {
  const { run, busy, state } = useApp()
  const modern = state.connections.find((c) => c.provider === 'whatsapp')?.orkesio
  const [provider, set] = useState<Provider>('whatsapp'),
    [kind, type] = useState('group')
  const [name, setName] = useState(''),
    [external, setId] = useState(''),
    [manual, override] = useState(false)
  const wa = provider === 'whatsapp',
    fromGroups = wa && (kind === 'group' || modern) && !manual
  function reset() {
    setName('')
    setId('')
    override(false)
  }
  async function save(ev: FormEvent) {
    ev.preventDefault()
    const payload = dest ? { platform: provider, kind, external, name } : { provider, external, name }
    if (
      await run(
        () => api(dest ? '/destinations' : '/sources', payload),
        dest
          ? 'Destino cadastrado como inativo. Ative-o para as próximas ofertas.'
          : 'Fonte cadastrada em modo manual.',
      )
    )
      close()
  }
  return (
    <form className="panel form spacedBottom" onSubmit={save}>
      <fieldset disabled={busy}>
        <h2>{dest ? 'Novo destino de teste' : 'Nova fonte autorizada'}</h2>
        <div className="pair">
          <label>
            Plataforma
            <select
              value={provider}
              onChange={(ev) => {
                reset()
                set(ev.target.value as Provider)
                type('group')
              }}
            >
              {(
                ['whatsapp', 'telegram', ...(dest ? [] : ['ml', 'tiktok', 'shopee'])] as Provider[]
              ).map((p) => (
                <option value={p} key={p}>
                  {providers[p]}
                </option>
              ))}
            </select>
          </label>
          {(dest || wa) && (
            <label>
              Tipo
              <select
                value={kind}
                onChange={(ev) => {
                  reset()
                  type(ev.target.value)
                }}
              >
                <option value="group">Grupo</option>
                <option value="channel">Canal</option>
              </select>
            </label>
          )}
        </div>
        {fromGroups && (
          <GroupPicker
            channel={kind === 'channel'}
            key={kind}
            dest={dest}
            selected={external}
            select={(g) => {
              setId(g.jid)
              setName(g.name)
            }}
          />
        )}
        {wa && (kind === 'group' || modern) && (
          <button
            type="button"
            className="ghost manualChoice"
            onClick={() => {
              setId('')
              setName('')
              override(!manual)
            }}
          >
            {manual ? 'Buscar no WhatsApp' : 'Informar ID manualmente'}
          </button>
        )}
        {(!fromGroups || external) && (
          <div className="pair">
            <label>
              Nome
              <input
                name="name"
                required
                maxLength={100}
                value={name}
                onChange={(ev) => setName(ev.target.value)}
              />
            </label>
            <label>
              {wa || provider === 'telegram'
                ? 'ID do grupo ou canal'
                : provider === 'ml'
                  ? 'Categoria (MLB…)'
                  : 'Palavra-chave'}
              <input
                name="external"
                required
                value={external}
                readOnly={fromGroups}
                onChange={(ev) => setId(ev.target.value)}
                placeholder={
                  wa
                    ? kind === 'group'
                      ? '…@g.us'
                      : '…@newsletter'
                    : provider === 'telegram'
                      ? '-100…'
                      : ''
                }
              />
            </label>
          </div>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button className="primary" disabled={!external.trim() || !name.trim()}>
            Cadastrar {dest ? 'destino' : 'fonte'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
