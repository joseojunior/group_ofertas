import { test, expect } from '@playwright/test'
test('salva a instância, seleciona grupo por nome e ID e conserva o disparo simulado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/#configuracoes')
  await page.getByRole('link', { name: 'Credenciais' }).click()
  await page.getByRole('button', { name: 'Configurar WhatsApp' }).click()
  await page.getByLabel('URL do servidor').fill('https://teste.uazapi.com')
  await page
    .getByLabel('Token da instância', { exact: true })
    .fill('token-ficticio-somente-no-banco-isolado')
  await page.getByRole('button', { name: 'Salvar credenciais' }).click()
  await expect(page.getByRole('button', { name: 'Buscar grupos' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Token da instância', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('URL do servidor')).toHaveValue('https://teste.uazapi.com')
  await page.route('**/api/v1/integrations/whatsapp/groups', (route) => {
    const b = route.request().postDataJSON()
    const list = [
      { jid: '120111@g.us', name: 'Teste de ofertas', allowed: true },
      { jid: '120222@g.us', name: 'Segundo grupo', allowed: true },
    ]
    return route.fulfill({
      json: { groups: list.filter((g) => (g.jid + g.name).includes(b.search)), nextOffset: null },
    })
  })
  await page.getByRole('button', { name: 'Buscar grupos' }).click()
  const search = page.getByRole('searchbox')
  await search.fill('120111')
  await page.getByRole('button', { name: 'Teste de ofertas 120111@g.us' }).click()
  await expect(page.locator('input[name=external]')).toHaveValue('120111@g.us')
  await expect(page.locator('input[name=name]')).toHaveValue('Teste de ofertas')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByRole('button', { name: 'Cadastrar destino' }).click()
  await expect(page.getByRole('heading', { name: 'Teste de ofertas' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Inativo' })).toBeVisible()
  await page.getByRole('button', { name: 'Buscar grupos' }).click()
  await expect(page.getByText('Já cadastrado')).toBeVisible()
  await page.goto('/#fontes')
  await page.getByRole('button', { name: 'Nova fonte' }).click()
  await page.getByRole('searchbox').fill('Segundo')
  await page.getByRole('button', { name: 'Segundo grupo 120222@g.us' }).click()
  await page.getByRole('button', { name: 'Cadastrar fonte' }).click()
  await expect(page.getByRole('heading', { name: 'Segundo grupo' })).toBeVisible()
  await expect(page.getByText('Simulação local')).toBeVisible()
})

test('Orkesio escolhe inbox, carrega grupos por cursor e mostra canais somente leitura', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.route('**/api/v1/integrations/whatsapp/inboxes', (route) =>
    route.fulfill({
      json: {
        inboxes: [
          { id: 'id1', name: 'Atendimento' },
          { id: 'id2', name: 'Vendas' },
        ],
      },
    }),
  )
  await page.route('**/api/v1/integrations/whatsapp/groups', (route) => {
    const { kind, cursor } = route.request().postDataJSON()
    const channel = kind === 'channel'
    const entry = channel
      ? { jid: '789@newsletter', name: 'Boletim', readOnly: true }
      : cursor === 'next+1'
        ? { jid: '120444@g.us', name: 'Mais ofertas' }
        : { jid: '120333@g.us', name: 'Ofertas' }
    return route.fulfill({
      json: {
        groups: [{ ...entry, allowed: true }],
        nextCursor: channel || cursor ? null : 'next+1',
        nextOffset: null,
      },
    })
  })
  await page.goto('/#integracoes/whatsapp')
  const server = page.getByLabel('URL do servidor')
  await server.fill('vendas')
  const token = page.getByLabel('Token da inbox', { exact: true })
  await token.fill('token-ficticio-apenas-para-o-teste')
  await page.getByRole('button', { name: 'Buscar inboxes' }).click()
  const select = page.getByRole('combobox', { name: 'Inbox', exact: true })
  await expect(select).toHaveValue('')
  await select.selectOption('id2')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByRole('button', { name: 'Salvar credenciais' }).click()
  await expect(server).toHaveValue('https://vendas.orkesio.dev')
  await expect(token).toHaveValue('')
  await expect(page.getByLabel('ID da inbox')).toHaveValue('id2')
  await page.getByRole('button', { name: 'Buscar grupos', exact: true }).click()
  await page.getByRole('button', { name: 'Carregar mais grupos' }).click()
  await expect(page.getByText('120333@g.us', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Mais ofertas 120444@g.us' }).click()
  await expect(page.locator('input[name=external]')).toHaveValue('120444@g.us')
  await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('channel')
  await expect(page.getByRole('button', { name: /Boletim .*Somente leitura/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Cadastrar destino' })).toBeDisabled()
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
})
