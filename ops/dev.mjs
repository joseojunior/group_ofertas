import { spawn, spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
const run = (file, ...args) => {
  const r = spawnSync(process.execPath, [file, ...args], { stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js')
const isolate = process.argv.includes('--isolated')
const store = isolate ? ['--persist-to', resolve('.tmp/test-' + process.pid + '-' + Date.now())] : []
run('ops/local-key.mjs')
if (!isolate) run('node_modules/vite/bin/vite.js', 'build')
run(wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...store)
const port = isolate ? 8799 : Number(process.env.PORT || 8787)
const worker = spawn(
  process.execPath,
  [
    wrangler,
    'dev',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    String(port),
    '--test-scheduled',
    ...store,
    '--show-interactive-dev-session=false',
  ],
  { stdio: 'inherit' },
)
// Em desenvolvimento o gatilho é acionado pelo processo local, sem depender do navegador.
const timer = setInterval(
  () => fetch('http://127.0.0.1:' + port + '/__scheduled?cron=*+*+*+*+*').catch(() => {}),
  60000,
)
worker.on('exit', (code) => {
  clearInterval(timer)
  process.exitCode = code || 0
})
