import { useState } from 'react'
import { Connections, Register, SettingsTabs } from './connections'
import {
  Plus,
  Pause,
  Play,
  Radio,
  Send,
  FlaskConical,
  History,
  ListOrdered,
  ArrowRight,
  RotateCw,
} from 'lucide-react'
import {
  useApp,
  Title,
  Media,
  api,
  providers,
  date,
  nextSlot,
  labels,
  PlatformIcon,
  Empty,
  type Settings,
} from './ui'

export function Queue({ history }: { history: boolean }) {
  const { state, busy, run } = useApp(),
    s = state.settings
  const { destinations, publications } = state
  const list = publications
    .filter((p) =>
      history
        ? p.deliveries.some((t) => t.tries || t.state === 'cancelled')
        : p.deliveries.some((t) => !['accepted', 'simulated', 'cancelled'].includes(t.state)),
    )
    .sort((a, b) => (history ? b.created - a.created : a.created - b.created))
  const slot = nextSlot(
    s,
    Date.now(),
    state.today,
    Math.max(0, ...publications.map((p) => p.started || 0)),
  )
  const stale = !s.paused && s.last_tick && Date.now() - s.last_tick > 180000
  return (
    <>
      <Title title={history ? 'Histórico' : 'Fila de envios'}>
        {!history && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(() => api('/scheduler', { ...s, paused: +!s.paused }, 'PATCH'))}
          >
            {s.paused ? <Play size={15} /> : <Pause size={15} />}
            {s.paused ? 'Ativar fila' : 'Pausar fila'}
          </button>
        )}
      </Title>
      <section className="panel">
        <div className="row">
          <div className="stack">
            <h2>{history ? 'Resultados por destino' : s.paused ? 'Fila pausada' : 'Fila ativa'}</h2>
            {!history && list.some((p) => !p.started) && slot && (
              <p>Próximo início previsto em {date(slot)} (Brasília)</p>
            )}
            {stale && !history ? (
              <p role="alert" className="warn">
                O agendador está atrasado. Confira o serviço antes de retomar.
              </p>
            ) : null}
            <p>
              {history
                ? state.local
                  ? 'As simulações ficam registradas aqui. Nenhuma mensagem sai deste ambiente.'
                  : 'Confira as entregas nos destinos antes de confirmar a publicação.'
                : s.start +
                  ' – ' +
                  s.end +
                  ' · Brasília · Intervalo de ' +
                  s.interval_min +
                  ' min · ' +
                  state.today +
                  ' de ' +
                  s.daily_max +
                  ' hoje'}
            </p>
          </div>
          {!history && state.local && (
            <button
              disabled={busy || !!s.paused}
              onClick={() =>
                run(
                  () => api('/simulate', {}),
                  'Ciclo local executado. A janela e o intervalo continuam valendo.',
                )
              }
            >
              <FlaskConical size={15} />
              Rodar ciclo
            </button>
          )}
        </div>
        {!list.length && (
          <Empty
            title={history ? 'Nenhuma tentativa registrada' : 'Fila vazia'}
            icon={history ? History : ListOrdered}
          >
            {history ? (
              'As tentativas aparecem após o início de uma publicação.'
            ) : (
              <a href="#ofertas">Revisar ofertas</a>
            )}
          </Empty>
        )}
        {list.map((p) => (
          <div className="record" key={p.id}>
            <div className="row">
              <div className="thumb">
                <Media f={p.snapshot} small />
              </div>
              <div className="stack">
                <h3>{p.snapshot.title}</h3>
                <p>
                  {p.started ? 'Iniciada em ' + date(p.started) : 'Enfileirada em ' + date(p.created)} ·
                  Rodada {p.epoch}
                </p>
              </div>
              {!history &&
                p.deliveries.some((t) => ['waiting', 'retry', 'failed'].includes(t.state)) && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Cancelar as entregas pendentes desta oferta?'))
                        run(
                          () => api('/publications/' + p.id + '/cancel', {}),
                          'Pendências canceladas.',
                        )
                    }}
                  >
                    Cancelar pendentes
                  </button>
                )}
            </div>
            {p.deliveries.map((t) => {
              const d = destinations.find((d) => d.id === t.dest)!
              function act(action: string) {
                if (
                  action !== 'retry' &&
                  !window.confirm(
                    action === 'seen'
                      ? 'Conferiu a mensagem no destino?'
                      : 'Confirmou que a publicação não apareceu?',
                  )
                )
                  return
                run(() => api('/deliveries/' + t.id + '/action', { action }), 'Entrega atualizada.')
              }
              return (
                <div className="delivery" key={t.id}>
                  <PlatformIcon name={d.platform} />
                  <div className="stack">
                    <strong>{d.name}</strong>
                    <small>
                      {t.tries} tentativa(s) {t.note ? ' · ' + t.note : ''}{' '}
                      {t.message ? ' · ID ' + t.message : ''}
                    </small>
                  </div>
                  <span className={'badge ' + t.state}>
                    <i />
                    {t.checked ? 'Conferida' : labels[t.state]}
                  </span>
                  {t.state === 'failed' && p.epoch === s.epoch && (
                    <button disabled={busy} onClick={() => act('retry')}>
                      Tentar novamente
                    </button>
                  )}
                  {['unknown', 'accepted'].includes(t.state) && !t.checked && (
                    <button disabled={busy} onClick={() => act('seen')}>
                      Conferi no destino
                    </button>
                  )}
                  {t.state === 'unknown' && (
                    <button disabled={busy} onClick={() => act('absent')}>
                      Confirmar ausência
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </section>
    </>
  )
}

function Schedule() {
  const { state, busy, run } = useApp(),
    s = state.settings
  const [v, set] = useState<Settings>(s)
  const next = s.phase === 'internal' ? 'public' : 'internal'
  return (
    <>
      <Title title="Configurações" />
      <SettingsTabs />
      <div className="panel form">
        <form
          onSubmit={(ev) => {
            ev.preventDefault()
            run(() => api('/scheduler', v, 'PATCH'), 'Horários salvos.')
          }}
        >
          <fieldset disabled={busy}>
            <h2>Programação da fila</h2>
            <p>Horário de Brasília. A aprovação coloca a oferta na fila, mesmo durante a pausa.</p>
            <div className="pair">
              {(['start', 'end'] as const).map((k) => (
                <label key={k}>
                  {k === 'start' ? 'Início' : 'Fim'}
                  <input
                    type="time"
                    value={v[k]}
                    required
                    onChange={(e) => set({ ...v, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <div className="pair">
              {(['interval_min', 'daily_max', 'cooldown'] as const).map((k, i) => (
                <label key={k}>
                  {
                    [
                      'Intervalo entre ofertas (min)',
                      'Limite de ofertas por dia',
                      'Bloquear repetições por (h)',
                    ][i]
                  }
                  <input
                    type="number"
                    min={1}
                    max={[1440, 500, 720][i]}
                    required
                    value={v[k] || ''}
                    onChange={(e) => set({ ...v, [k]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <div className="actions">
              <button className="primary">Salvar configurações</button>
            </div>
          </fieldset>
        </form>
      </div>
      <div className="panel form spaced">
        <h2>
          Rodada {s.epoch} · {s.phase === 'internal' ? 'Interna' : 'Pública'}
        </h2>
        <p>
          A troca arquiva as ofertas da rodada, cancela as pendências, desativa os destinos e volta a
          exigir aprovação manual. Pause a fila antes de continuar.
        </p>
        {next === 'public' && (
          <div className="warn">
            O canal de teste do WhatsApp é público. Confira as nove publicações internas antes de
            trocar.
          </div>
        )}
        <button
          disabled={busy || !!s.paused}
          onClick={() => {
            if (confirm('Encerrar esta rodada e arquivar suas ofertas?'))
              run(
                () => api('/rounds/activate', { phase: next, revision: s.revision }),
                'Rodada iniciada. Confira os destinos.',
              )
          }}
        >
          Iniciar rodada {next === 'public' ? 'pública' : 'interna'}
          <ArrowRight size={15} />
        </button>
      </div>
    </>
  )
}
function Registry({ dest, start }: { dest: boolean; start?: string }) {
  const { state, run, busy, go } = useApp(),
    s = state.settings
  const [adding, show] = useState(start === 'grupos')
  function close() {
    show(false)
    if (start) go(dest ? 'destinos' : 'fontes')
  }
  const values = dest ? state.destinations : state.sources.filter((t) => t.id !== 'manual')
  return (
    <>
      <Title title={dest ? 'Destinos' : 'Fontes'}>
        <button className="primary" onClick={() => (adding ? close() : show(true))}>
          {adding ? (
            'Fechar'
          ) : (
            <>
              <Plus size={17} />
              {dest ? 'Novo destino' : 'Nova fonte'}
            </>
          )}
        </button>
      </Title>
      {adding && <Register dest={dest} close={close} />}
      {!adding && dest && (
        <div className="groupShortcut panel">
          <PlatformIcon name="whatsapp" />
          <div className="stack">
            <h3>Grupos do WhatsApp</h3>
            <p>
              {state.connections.find((c) => c.provider === 'whatsapp')?.configured
                ? 'Busque pelo nome ou ID e escolha um grupo da sua instância.'
                : 'Conecte a Orkesio ou a UAZAPI para escolher grupos pelo nome.'}
            </p>
          </div>
          {state.connections.find((c) => c.provider === 'whatsapp')?.configured ? (
            <button onClick={() => show(true)}>Buscar grupos</button>
          ) : (
            <button onClick={() => go('integracoes/whatsapp')}>Configurar WhatsApp</button>
          )}
        </div>
      )}
      <section className="panel">
        <div className="row">
          <div className="stack">
            <h2>{dest ? 'Grupos e canais' : 'Origens das ofertas'}</h2>
            <p>
              {dest
                ? 'O piloto permite um grupo e um canal por plataforma, em suas respectivas rodadas. Para trocar de grupo, pause a fila e desative o anterior.'
                : 'A aprovação automática só libera ofertas completas. Lojas são consultadas a cada 15 minutos.'}
            </p>
          </div>
        </div>
        {!values.length && (
          <Empty
            icon={dest ? Send : Radio}
            title={dest ? 'Nenhum destino cadastrado' : 'Nenhuma fonte conectada'}
          >
            {dest
              ? 'Cadastre um grupo ou canal de teste.'
              : 'Adicione um grupo, canal ou busca de produtos.'}
          </Empty>
        )}
        {dest
          ? state.destinations.map((d) => (
              <div key={d.id} className="row">
                <PlatformIcon name={d.platform} />
                <div className="stack">
                  <h3>{d.name}</h3>
                  <p>
                    {providers[d.platform]} · {d.kind === 'group' ? 'Grupo' : 'Canal'} · {d.external}
                  </p>
                </div>
                {d.phase === s.phase ? (
                  <button
                    role="switch"
                    aria-checked={!!d.active}
                    disabled={busy || !!s.paused}
                    className="switch"
                    onClick={() => {
                      if (
                        !d.active ||
                        confirm('Desativar o destino e cancelar as entregas pendentes para ele?')
                      )
                        run(() =>
                          api(
                            '/destinations/' + d.id,
                            { active: !d.active, revision: s.revision },
                            'PATCH',
                          ),
                        )
                    }}
                  >
                    {d.active ? 'Ativo' : 'Inativo'}
                    <i />
                  </button>
                ) : (
                  <span className="badge">Rodada {d.phase === 'public' ? 'pública' : 'interna'}</span>
                )}
              </div>
            ))
          : state.sources
              .filter((d) => d.id !== 'manual')
              .map((d) => {
                const update = (active: boolean, auto: boolean) =>
                  run(() => api('/sources/' + d.id, { active, auto }, 'PATCH'))
                return (
                  <div key={d.id} className="row">
                    <div className="stack">
                      <h3>{d.name}</h3>
                      <p>
                        {providers[d.provider]} · {d.external}
                      </p>
                      <small>{d.note}</small>
                    </div>
                    {!['whatsapp', 'telegram'].includes(d.provider) && (
                      <button
                        disabled={busy || !d.active}
                        onClick={() =>
                          run(() => api('/sources/' + d.id + '/sync', {}), 'Coleta concluída.')
                        }
                      >
                        <RotateCw size={15} />
                        Coletar
                      </button>
                    )}
                    <select
                      disabled={busy || s.phase === 'public'}
                      aria-label={'Aprovação de ' + d.name}
                      value={d.auto}
                      onChange={(ev) => update(!!d.active, ev.target.value === '1')}
                    >
                      <option value={0}>Revisão manual</option>
                      <option value={1}>Automática</option>
                    </select>
                    <button
                      role="switch"
                      aria-checked={!!d.active}
                      disabled={busy}
                      className="switch"
                      onClick={() => update(!d.active, !!d.auto)}
                    >
                      {d.active ? 'Ativa' : 'Inativa'}
                      <i />
                    </button>
                  </div>
                )
              })}
      </section>
    </>
  )
}
export function Config({ view, detail }: { view: string; detail?: string }) {
  const { state } = useApp()
  if (view === 'configuracoes')
    return detail === 'credenciais' ? (
      <Connections settings />
    ) : (
      <Schedule key={state.settings.revision} />
    )
  if (view === 'integracoes') return <Connections detail={detail} />
  return <Registry dest={view === 'destinos'} start={detail} />
}
