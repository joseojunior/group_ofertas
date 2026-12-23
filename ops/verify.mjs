import { readFileSync, existsSync } from 'node:fs'
import { parse } from 'jsonc-parser'
const file = 'wrangler.pilot.jsonc'
if (!existsSync(file)) {
  console.error(
    'Copie wrangler.pilot.example.jsonc para wrangler.pilot.jsonc e configure a homologação.',
  )
  process.exit(1)
}
const issues = []
const config = parse(readFileSync(file, 'utf8'), issues, { allowTrailingComma: true })
if (issues.length || !config?.vars || !config.d1_databases?.[0]) {
  console.error('Configuração inválida. Compare o arquivo com o modelo de homologação.')
  process.exit(1)
}
const { vars: v } = config
const errors = []
if (config.workers_dev !== false || config.preview_urls !== false || v.MODE !== 'pilot')
  errors.push('Use o ambiente isolado do piloto.')
if (!config.d1_databases[0].database_id || config.d1_databases[0].database_id.startsWith('00000000-'))
  errors.push('Informe o ID do banco de homologação.')
if (!v.ACCESS_TEAM || !v.ACCESS_AUD) errors.push('Configure o Cloudflare Access para o painel.')
if (
  !v.TEST_TARGETS ||
  !v.TEST_TARGETS.split(',').every((s) => /^(-\d+|[\d-]+@g\.us|\d+@newsletter)$/.test(s.trim()))
)
  errors.push('Confira os IDs exclusivos de teste.')
if (!/^https:\/\/[a-z0-9.-]+\.r2\.cloudflarestorage\.com\/[a-z0-9-]+\/?$/.test(v.R2_ENDPOINT))
  errors.push('Informe o endereço S3 do bucket privado com o nome do bucket.')
if (!/^https:\/\/[a-z0-9.-]+\/?$/.test(v.UAZ_URL))
  errors.push('Informe a origem HTTPS do servidor de WhatsApp.')
else if (/^https:\/\/[a-z0-9-]+\.orkesio\.dev\/?$/.test(v.UAZ_URL)) {
  if (!/^[\w-]{1,128}$/.test(v.ORK_INBOX_ID || ''))
    errors.push('Informe o ID da inbox da Orkesio em ORK_INBOX_ID.')
} else if (!v.UAZ_INSTANCE) errors.push('Informe o nome da instância da UAZAPI em UAZ_INSTANCE.')
if (!config.routes?.length) errors.push('Defina o domínio de homologação protegido.')
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else
  console.log(
    'Estrutura conferida. Acesso, credenciais e permissões ainda exigem teste no ambiente de homologação.',
  )
