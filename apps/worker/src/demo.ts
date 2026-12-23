import { blank, type Shop } from '../../../packages/contracts'
import { type Env, sql, insertOffer } from './db'
const samples: [string, Shop, string, string, number, string][] = [
  [
    'perfume',
    'ml',
    'Chanel Nº 5 Eau de Parfum 100ml',
    'Um clássico floral com notas de jasmim e rosa. Perfeito para uma ocasião especial! ✨',
    54990,
    'https://meli.la/demo-perfume',
  ],
  [
    'fone',
    'shopee',
    'Fone Bluetooth Over Ear',
    'Som envolvente e almofadas macias para ouvir suas playlists favoritas. 🎧',
    12990,
    'https://shope.ee/demo-fone',
  ],
  [
    'tenis',
    'tiktok',
    'Tênis Nike Air Max',
    'Conforto para o dia a dia em um vermelho vibrante.',
    32990,
    '',
  ],
  [
    'relogio',
    'ml',
    'Relógio clássico minimalista',
    'Design clean com pulseira ajustável.',
    8990,
    'https://meli.la/demo-relogio',
  ],
  [
    'camera',
    'shopee',
    'Câmera instantânea retrô',
    'Para registrar e guardar os melhores momentos.',
    41900,
    'https://shope.ee/demo-camera',
  ],
  [
    'bolsa',
    'tiktok',
    'Mochila urbana impermeável',
    'Espaço para o notebook e os acessórios de viagem.',
    15990,
    'https://www.tiktok.com/t/demo-bolsa',
  ],
  ['creme', 'shopee', 'Sérum facial hidratante', 'Uma rotina de cuidados simples e leve.', 4990, ''],
  [
    'cafe',
    'ml',
    'Café especial em grãos',
    'Para quem gosta de café moído na hora.',
    3990,
    'https://meli.la/demo-cafe',
  ],
]
export async function seed(e: Env) {
  if (e.MODE !== 'local' || (await sql(e, `SELECT 1 FROM audit WHERE action='seed'`).first())) return
  const now = Date.now()
  const demos = samples.map(([name, shop, title, text, price, link], i) =>
    insertOffer(
      e,
      {
        ...blank,
        title,
        shop,
        text,
        price,
        link,
        confirmed: !!link,
        sku: 'DEMO-' + name,
        image: 'demo/' + name + '.jpg',
      },
      'manual',
      1,
      'demo-' + name,
      now - 60000 * (3 + i * 11),
    ),
  )
  const ds = [
    ['Clube de ofertas', 'whatsapp', 'group'],
    ['Achadinhos', 'telegram', 'group'],
    ['Ofertas VIP', 'telegram', 'channel'],
    ['Canal de teste', 'whatsapp', 'channel'],
  ].map(([n, p, k], i) =>
    sql(
      e,
      'INSERT INTO destinations VALUES(?,?,?,?,?,?,?)',
      'local-' + i,
      n,
      p,
      k,
      'teste-' + i,
      i === 3 ? 'public' : 'internal',
      i === 3 ? 0 : 1,
    ),
  )
  try {
    await e.DB.batch([
      ...ds,
      ...demos,
      sql(e, `INSERT INTO audit(created,actor,action) VALUES(?,'local','seed')`, now),
    ])
  } catch (err) {
    if (!(await sql(e, `SELECT 1 FROM audit WHERE action='seed'`).first())) throw err
  }
}
