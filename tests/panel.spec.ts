import { test, expect } from '@playwright/test'
test('oferta criada no celular e revisada no computador', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByText('Simulação local')).toBeVisible()
  await page.getByRole('button', { name: 'Nova oferta' }).click()
  await page.getByLabel('Nome do produto').fill('Oferta do teste móvel')
  await page.getByPlaceholder('Descreva a oferta em poucas palavras').fill('Texto de teste')
  await page.getByLabel('Anexar foto').setInputFiles('apps/web/public/demo/perfume.jpg')
  await expect(page.getByText('Foto anexada')).toBeVisible()
  await page.getByPlaceholder('ID ou SKU da loja').fill('TESTE-01')
  await page.getByPlaceholder('https://').last().fill('https://meli.la/demo-link')
  await page.getByLabel('Conferi o produto').check()
  await page.getByRole('button', { name: 'Salvar oferta' }).click()
  await expect(page.getByText('Prévia da oferta')).toBeVisible()
  await expect(page.getByText('3 destinos ativos')).toBeVisible()
  const desktop = await browser.newPage({ viewport: { width: 1360, height: 880 } })
  await desktop.goto('http://127.0.0.1:8799/')
  await desktop.getByPlaceholder('Buscar ofertas...').fill('teste móvel')
  await expect(desktop.locator('.offer')).toHaveCount(1)
  const photo = desktop.locator('.preview > .chat img')
  await expect
    .poll(() => photo.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await desktop.getByRole('button', { name: 'Telegram' }).first().click()
  await expect(desktop.locator('section > .tg')).toBeVisible()
  await desktop.getByRole('button', { name: 'Aprovar e enfileirar' }).click()
  await expect(desktop.getByText('Oferta adicionada à fila de envios.')).toBeVisible()
  await desktop.getByRole('link', { name: /Fila de envios/ }).click()
  await expect(desktop.locator('.record')).toHaveCount(1)
  await expect(desktop.locator('.delivery')).toHaveCount(3)
  await expect(desktop.locator('.delivery .waiting')).toHaveCount(3)
  await desktop.close()
})
test('navegação e layout sem corte lateral no celular', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  for (const name of [
    'Ofertas',
    'Fila de envios',
    'Histórico',
    'Fontes',
    'Destinos',
    'Integrações',
    'Configurações',
  ]) {
    await page.getByRole('button', { name: 'Abrir menu' }).click()
    await page
      .getByRole('link', { name: new RegExp('^' + name) })
      .first()
      .click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(360)
  }
})
test('o formulário aceita rascunhos e bloqueia a aprovação incompleta', async ({ page }) => {
  await page.goto('/#ofertas/nova')
  await page.getByLabel('Nome do produto').fill('Pendente')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByRole('button', { name: 'Aprovar e enfileirar' })).toBeDisabled()
  await expect(page.getByText('Complete o título e a descrição.')).toBeVisible()
})
