# Homologação do Disparo Oferta

**Estado inicial** — a configuração modelo bloqueia os envios. O banco inicia pausado, sem ofertas, fontes automáticas ou destinos ativos. Não reutilize a base de desenvolvimento para homologação.

## 1. Preparar os recursos

1. Em uma conta de teste autorizada da Cloudflare, criar um D1 e um bucket privado do R2. Manter o acesso público ao bucket desativado. Criar uma credencial S3 de leitura restrita ao bucket para compartilhar com a Orkesio ou a UAZAPI apenas URLs assinadas de curta duração.
2. Escolher um domínio de teste para o Worker. Criar uma aplicação no Cloudflare Access restrita à equipe para o domínio inteiro. Deixar acessíveis aos provedores somente a rota `/hooks/telegram` e a rota do WhatsApp em uso, `/hooks/orkesio` ou `/hooks/uazapi`. O Worker autentica os eventos. O servidor [verifica assinatura, emissor e público da sessão](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
3. Copiar `wrangler.pilot.example.jsonc` para `wrangler.pilot.jsonc` na raiz. O arquivo local é ignorado pelo Git. Atualizar o ID do D1, nomes do banco e do bucket, e incluir a propriedade `routes` no nível superior do arquivo. Para um domínio personalizado, seu valor tem o formato `[{"pattern":"piloto.exemplo.com","custom_domain":true}]`.
4. Preencher as variáveis abaixo. O painel mostra o estado da conexão. Apenas o Worker acessa segredos.

| Variável       | Valor                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ACCESS_TEAM`  | Apenas o nome da equipe no domínio do Access, sem o sufixo `.cloudflareaccess.com`                                                                                 |
| `ACCESS_AUD`   | Identificador AUD da aplicação de homologação                                                                                                                      |
| `TEST_TARGETS` | IDs exatos de teste separados por vírgulas. Usar IDs negativos do Telegram, JIDs de grupo `@g.us` e canal `@newsletter` do WhatsApp                                |
| `UAZ_URL`      | Origem HTTPS da conta, como `https://empresa.orkesio.dev`, ou o servidor anterior da UAZAPI                                                                        |
| `ORK_INBOX_ID` | ID da inbox para o servidor Orkesio. Obtenha o ID no painel em **Buscar inboxes** ou em [GET /access/me](https://orkesio.com/docs/api/whatsapp-web/access-get-me/) |
| `UAZ_INSTANCE` | Somente no servidor anterior da UAZAPI. Nome exato recebido nos webhooks                                                                                           |
| `R2_ENDPOINT`  | Endereço `https://<conta>.r2.cloudflarestorage.com/<bucket>`                                                                                                       |
| `ENABLE_PILOT` | Manter `no` na instalação. Só o valor `yes` permite iniciar a fila em homologação                                                                                  |

## Credenciais pelo painel

Para habilitar a edição, defina `CREDENTIAL_ADMINS` com os e-mails dos administradores autorizados no Access separados por vírgula. Salve `CREDENTIALS_KEY` como um segredo exclusivo da homologação, gerado com 32 bytes aleatórios codificados em base64url sem preenchimento. Mantenha a chave fora do banco e dos arquivos de configuração. Preserve-a entre versões. Substituí-la sem migrar os registros impede a leitura dos tokens.

Em **Configurações → Credenciais**, os administradores podem cadastrar e atualizar os dados da Orkesio, da UAZAPI, do Telegram e das lojas. O painel guarda as alterações criptografadas no D1. Remover uma configuração do painel restaura valores definidos diretamente no servidor. Os segredos de infraestrutura, incluindo as chaves de leitura do R2, continuam exclusivos do servidor.

Na Orkesio, informe o servidor e o token da inbox. Use **Buscar inboxes** e escolha a conta. A consulta de grupos e canais usa os cabeçalhos `token` e `inboxid`. Ao trocar de servidor, digite o token novamente. Escolha **Salvar credenciais** e **Testar conexão** para conferir a leitura dos grupos. Configure o R2 para servir a mídia. A listagem permite copiar os IDs de grupos ainda não autorizados, mas somente os IDs de teste em `TEST_TARGETS` podem ser cadastrados como destinos.

**Credenciais do servidor** ficam em [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Cadastrar pelo painel da Cloudflare após o primeiro deploy bloqueado ou com `npx wrangler secret put NOME --config wrangler.pilot.jsonc`. Usar a entrada interativa. Não colocar valores em arquivos versionados ou nesta conversa.

| Conexão                     | Segredos necessários                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| WhatsApp e leitura de mídia | `UAZ_TOKEN`, `R2_KEY`, `R2_SECRET` e, para receber eventos da Orkesio, `ORK_WEBHOOK_SECRET` |
| Telegram                    | `TELEGRAM_TOKEN`, `TELEGRAM_SECRET`                                                         |
| Mercado Livre               | `ML_TOKEN`                                                                                  |
| Shopee Afiliados            | `SHOPEE_ID`, `SHOPEE_SECRET`                                                                |
| TikTok Shop                 | `TIKTOK_KEY`, `TIKTOK_SECRET`, `TIKTOK_TOKEN` do criador                                    |

## 2. Instalar o ambiente de teste

Na raiz do projeto, com a conta correta selecionada e os recursos já criados, validar antes de publicar.

```powershell
npm run check
npm run test:e2e
npm run verify:pilot
npx wrangler deploy --config wrangler.pilot.jsonc --dry-run
```

Os comandos a seguir alteram o banco remoto e a versão publicada. Antes de atualizar um ambiente existente, preservar uma cópia recuperável e registrar a versão anterior.

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.pilot.jsonc
npx wrangler deploy --config wrangler.pilot.jsonc
```

Conferir a proteção em janela anônima e o acesso da equipe. Conferir em **Integrações** as consultas individuais. Cadastrar fontes em modo manual. A pausa bloqueia disparos, mas a captura de fontes autorizadas continua.

## 3. Conectar as fontes

- **Orkesio.** [Criar um webhook](https://orkesio.com/docs/api/whatsapp-web/webhooks-create/) da inbox de teste no formato nativo em `https://<domínio>/hooks/orkesio` para `message.received` e `newsletter.message`. Preservar os receptores existentes. Salvar o segredo completo `whsec_…` retornado na criação em **Segredo do webhook** no painel ou como `ORK_WEBHOOK_SECRET` no Worker. A aplicação [verifica a assinatura](https://orkesio.com/docs/guias/verificar-assinatura-webhook/), o horário, o ID do evento e a inbox antes de importar mensagens de fontes autorizadas. Ao trocar de inbox, conferir o webhook e seu segredo antes de reativar as fontes.
- **UAZAPI anterior.** Consultar `GET /webhook` antes de alterar a instância. Guardar apenas os identificadores das configurações existentes. Adicionar um receptor independente pelo [endpoint de webhooks](https://docs.uazapi.com/endpoint/post/webhook) com `action=add`, sem ID, para `messages` e `newsletter_messages` em `https://<domínio>/hooks/uazapi`. Confirmar que os eventos incluem o token e `instanceName`. Reler a configuração, guardar o ID novo e verificar que as integrações anteriores continuam intactas. Após uma resposta perdida, consultar a lista antes de repetir a inclusão.
- **Telegram.** Usar bot dedicado. Conferir `getWebhookInfo` e registrar [setWebhook](https://core.telegram.org/bots/api#setwebhook) em `https://<domínio>/hooks/telegram` com `secret_token` igual a `TELEGRAM_SECRET` e eventos `message` e `channel_post`. Conferir que o bot pode ler as fontes autorizadas e publicar mídia nos destinos. No canal, precisa da permissão de publicar.
- **Lojas.** Em **Fontes**, usar uma categoria como `MLB1051` para a [busca no Mercado Livre](https://developers.mercadolivre.com.br/pt_br/mais-vendidos-no-mercado-livre), e uma palavra-chave por fonte no TikTok Shop e na Shopee. Uma coleta é tentada a cada minuto entre fontes com pelo menos 15 minutos desde a última consulta. Testar com um produto de cada loja.
- **Links.** No Mercado Livre, conferir a disponibilidade de integração da conta e colar o link do [gerador oficial](https://www.mercadolivre.com.br/l/afiliados-primeiros-passos). No TikTok, testar a [busca](https://partner.tiktokshop.com/docv2/page/search-open-collaboration-products-202405) e a [geração](https://partner.tiktokshop.com/docv2/page/generate-general-sharing-links-202505) separadamente. Na Shopee, validar `productOfferV2` e `generateShortLink` na API de afiliados. Se uma das operações falhar, preservar a pendência e corrigir no painel. Não publicar o link de outra conta.

## 4. Executar o piloto autorizado

1. Conferir os IDs e as permissões dos quatro destinos exclusivos de teste. Apenas depois da conferência e da autorização de envios, definir `ENABLE_PILOT` como `yes` e atualizar a versão de homologação. A fila continua pausada até ser ativada pela equipe.
2. Ativar exclusivamente um grupo de WhatsApp, um grupo de Telegram e um canal privado de Telegram. Preparar três ofertas de produtos diferentes, uma por loja. Incluir uma com vídeo e foto e outra só com foto. Aprovar e conferir os três destinos. Ativar a fila.
3. Esperar nove publicações. Conferir reprodução, legenda, produto e link para cada destino. Registrar o visto em **Histórico**. O aceite da API não prova a chegada nem a atribuição.
4. Pausar. Resolver as entregas em andamento e as marcadas **A conferir**. Conferir que não restou tentativa em aberto. Em **Configurações**, iniciar a rodada pública. A troca desativa os destinos e a aprovação automática. Os itens anteriores não migram.
5. Ativar somente o canal de teste do WhatsApp. [Os canais do WhatsApp são públicos](https://faq.whatsapp.com/671443411431514/?locale=pt_BR). Com autorização para exposição pública, usar três novas ofertas e marcar a confirmação individual antes de aprovar cada uma.
6. Conferir as três publicações, pausar e voltar `ENABLE_PILOT` para `no` no próximo deploy. A meta é de 12 publicações conferidas, sem duplicação nem vazamento. Verificar a atribuição no relatório da loja, sem inferir comissão pela abertura de um link.

## 5. Recuperação

Se houver suspeita de conteúdo ou destino indevido, pausar a fila, desativar a fonte afetada e preservar o registro. Não repetir uma entrega incerta. Primeiro localizar o envio no grupo ou canal. Na Orkesio e na UAZAPI o `track_id` identifica a tentativa. Na UAZAPI anterior ele também ajuda na [consulta](https://docs.uazapi.com/endpoint/post/message~find). Confirmar a ausência no histórico apenas depois da conferência. O botão de nova tentativa fica restrito ao destino que falhou.

Para recuar a versão, selecionar a implantação anterior compatível no painel da Cloudflare com os envios desabilitados. Conciliar as publicações antes de restaurar dados. Se a captura for desativada, remover somente o webhook criado para o piloto. Rever as demais configurações da instância e a lista de pendências antes de reativar.
