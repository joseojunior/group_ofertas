# Disparo Oferta

Painel responsivo para preparar ofertas de afiliados, revisar a mensagem e acompanhar uma entrega por grupo ou canal. O ambiente padrão funciona no computador da equipe, com dados persistentes e envio simulado.

## Abrir o painel

Use Node 24 e npm. Na primeira instalação, execute os comandos na pasta do projeto.

```powershell
npm ci
npm run dev
```

Abra [o painel local](http://127.0.0.1:8787/). O comando monta o site, aplica as migrações locais e inicia o Worker no endereço de loopback. Ele aciona a fila a cada minuto, mesmo com o navegador fechado. As alterações no painel precisam de nova compilação. O armazenamento local fica em `.wrangler/state`.

**Simulação local** usa oito ofertas ilustrativas e quatro destinos fictícios. Links, preços, fotos e horários servem para experimentar a interface. Os disparos, as coletas automáticas e a recepção de webhooks reais ficam desligados. A busca de inboxes, grupos e canais e o teste de conexão consultam as APIs reais com as credenciais informadas. A fila começa pausada. Esse endereço funciona no computador que executa o processo. Para usar o próprio telefone, suba a [homologação protegida](ops/PILOTO.md).

## Conectar o WhatsApp e escolher um grupo ou canal

1. Abra [Configurações → Credenciais → WhatsApp](http://127.0.0.1:8787/#integracoes/whatsapp). Informe o subdomínio da sua conta, como `empresa`, ou a URL completa `https://empresa.orkesio.dev`. Use o [token da inbox](https://orkesio.com/docs/autenticacao/). O [guia de migração](https://orkesio.com/docs/guias/migrar-da-uazapi/) confirma que o token da instância continua válido. Ao trocar o servidor, digite o token de novo.
2. Clique em **Buscar inboxes** e escolha o WhatsApp pelo nome ou informe o ID da inbox manualmente. O painel usa apenas contas de WhatsApp Web. Clique em **Salvar credenciais** e em **Testar conexão**. O teste consulta a lista de grupos sem enviar mensagens. O segredo do webhook só é necessário para receber ofertas na homologação.
3. Acesse [Destinos → Buscar grupos](http://127.0.0.1:8787/#destinos/grupos). Selecione **Grupo** ou **Canal** no campo **Tipo** e pesquise por nome ou ID. A consulta de [grupos](https://orkesio.com/docs/api/whatsapp-web/groups-list/) é paginada e dispensa os participantes. A lista de [canais](https://orkesio.com/docs/api/whatsapp-web/newsletters-list/) indica quais permitem publicação.
4. Selecione o destino e confira o ID preenchido. O cadastro inicia inativo. Para ativar outro grupo do WhatsApp na rodada interna, pause a fila e desative o grupo anterior. Em homologação, apenas IDs autorizados em `TEST_TARGETS` podem ser cadastrados.
5. Para acompanhar uma origem autorizada, use **Fontes → Nova fonte**. Os canais de leitura também podem ser fontes. Telegram, Mercado Livre, Shopee e TikTok Shop têm formulários em **Integrações**.

Servidores anteriores da UAZAPI continuam disponíveis pelo endereço HTTPS `*.uazapi.com` e token da instância. Nesse modo, informe o ID dos canais manualmente. Para um domínio próprio da UAZAPI, defina a origem confiável em `UAZ_URL` no servidor.

O servidor cria a chave local em `.dev.vars`, fora do Git, na primeira execução de `npm run dev`. Os tokens salvos pelo painel são criptografados no banco e não são devolvidos ao navegador. Guarde a chave separadamente nos backups. Qualquer pessoa com acesso ao mesmo ambiente local pode operar o painel. Não exponha o servidor de desenvolvimento na rede.

## Experimentar em poucos minutos

1. Em **Ofertas**, selecione uma oferta em revisão. Confira a mídia e alterne entre WhatsApp e Telegram. Em **Editar**, troque a descrição ou anexe um MP4. O vídeo tem prioridade sobre a foto.
2. Abra **Destinos**. Na primeira rodada há um grupo de cada plataforma e um canal privado do Telegram. Alterações exigem a fila pausada. O grupo monitorado em **Fontes** só recebe publicações se também estiver nos destinos.
3. Volte à oferta, confira os três destinos e use **Aprovar e enfileirar**. O botão de aprovação nunca envia diretamente. Para revisar uma oferta incompleta use **Pendentes**.
4. Abra **Fila de envios** e ative a fila. **Rodar ciclo** executa uma verificação local imediata e preserva os limites. A janela inicial vai das 8h às 22h de Brasília, com 15 minutos entre ofertas, até 30 por dia e 24 horas de bloqueio do mesmo produto. Esses valores podem ser ajustados em **Configurações**.
5. Confira em **Histórico** as três entregas simuladas e a contagem de uma oferta. Pause novamente antes de alterar a rodada.

O cadastro aceita um MP4 pronto de até 20 MB e uma foto JPEG ou PNG de até 5 MB. A aplicação guarda os originais no R2 por meio do Worker, com validação de tamanho e assinatura do formato. Não há transcodificação. O envio real depende também dos codecs e das limitações de cada provedor.

Uma URL curta pode não identificar o item. Preencha o ID ou SKU original nesses casos. O marcador de link próprio representa a confirmação da equipe. A atribuição financeira é verificada no painel da loja, separadamente.

## Código

| Local | Função |
| --- | --- |
| [Painel React](apps/web/src) | Lista, formulário, prévia, histórico, fila, fontes e configuração |
| [Worker](apps/worker/src/index.ts) | API HTTP, autenticação e eventos externos |
| [Fila](apps/worker/src/queue.ts) | Reserva de publicação, janela, cota e recuperação por destino |
| [Entrada](apps/worker/src/imports.ts) | Captura, agrupamento de álbuns do Telegram e busca nas lojas |
| [Adaptadores](packages/adapters/providers.ts) | Telegram, Orkesio, UAZAPI e operações habilitadas das lojas |
| [Regras e contratos](packages/domain/index.ts) | Validação, identificação do produto, horários e legenda |
| [Migração](migrations/0001_pilot.sql) | D1, versões, eventos, destinos, auditoria, tentativas e bloqueio de duplicatas |

## Testes

```powershell
npm run check
npm run test:e2e
npm run preview:pilot
```

O primeiro comando verifica o TypeScript, compila o site e roda os testes de integração e de domínio. O segundo requer Chrome instalado e usa um servidor separado na porta 8799 com banco temporário. Os testes geram um MP4 de teste no navegador. O terceiro empacota a configuração de homologação com `--dry-run`. Nenhum dos três comandos publica ofertas nem cria recursos na nuvem.

## Limites da primeira versão

- A listagem mostra até 400 ofertas da rodada e as últimas 400 publicações. O histórico mantém os registros no D1. As consultas das lojas importam até cinco candidatos por coleta, sem varrer todo o catálogo.
- O upload passa pelo Worker. Não há envio de arquivos maiores nem exclusão automática da mídia final. Dimensione o R2 e defina retenção antes de ampliar o uso.
- O Mercado Livre usa a pesquisa por categoria e o link informado manualmente. Os adaptadores de TikTok Shop e Shopee dependem das credenciais, operações e permissões reais. No MVP, a equipe fornece e renova os tokens.
- O painel não instala webhooks na conta existente. A homologação exige conferir os endereços e as permissões. O histórico registra o aceite do provedor. Só a conferência humana confirma a publicação no destino.
- **Produção fica fora desta configuração.** Os ambientes reconhecidos são `local` e `pilot`.

## Referências

A estrutura de fila e histórico foi orientada pelos projetos [Pega Oferta](https://github.com/matheusmongarde/pega-oferta) e [Bot Achadinhos](https://github.com/ronnysoares51/bot-achadinhos). O piloto segue o [roadmap aprovado](https://chatgpt.com/space/page_3aed74bad318819193f22ef7ecea2876).

Fotos de exemplo do Unsplash, usadas apenas no acervo local, sob a [licença do Unsplash](https://unsplash.com/license). Substitua por mídia autorizada da sua oferta para o piloto.

- [perfume.jpg](https://images.unsplash.com/photo-1541643600914-78b084683601)
- [fone.jpg](https://images.unsplash.com/photo-1505740420928-5e560c06d30e)
- [tenis.jpg](https://images.unsplash.com/photo-1542291026-7eec264c27ff)
- [relogio.jpg](https://images.unsplash.com/photo-1523275335684-37898b6baf30)
- [camera.jpg](https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f)
- [bolsa.jpg](https://images.unsplash.com/photo-1553062407-98eeb64c6a62)
- [cafe.jpg](https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6)
- [creme.jpg](https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b)
