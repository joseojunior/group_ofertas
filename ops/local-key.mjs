import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// A chave é exclusiva desta instalação e nunca é entregue ao navegador.
const file = '.dev.vars'
const found = existsSync(file)
if (!found || !/^\s*CREDENTIALS_KEY\s*=/m.test(readFileSync(file, 'utf8'))) {
  writeFileSync(file, '\nCREDENTIALS_KEY=' + randomBytes(32).toString('base64url') + '\n', {
    flag: found ? 'a' : 'wx',
    mode: 0o600,
  })
}
