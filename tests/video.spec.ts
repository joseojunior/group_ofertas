import { test, expect } from '@playwright/test'
test('MP4 real tem prioridade sobre foto e reproduz depois de reabrir', async ({ page }) => {
  await page.goto('/#ofertas/nova')
  await page.getByLabel('Nome do produto').fill('Oferta com vídeo')
  await page.getByLabel('Anexar foto').setInputFiles('apps/web/public/demo/fone.jpg')
  await expect(page.getByText('Foto anexada')).toBeVisible()
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 360
    const ctx = canvas.getContext('2d')!,
      stream = canvas.captureStream(15)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs=avc1.42001E' })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
    recorder.start()
    for (let n = 0; n < 12; n++) {
      ctx.fillStyle = '#112443'
      ctx.fillRect(0, 0, 240, 360)
      ctx.fillStyle = '#fff'
      ctx.font = '26px sans-serif'
      ctx.fillText('Teste ' + n, 48, 185)
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  })
  await page
    .getByLabel('Anexar vídeo')
    .setInputFiles({ name: 'teste.mp4', mimeType: 'video/mp4', buffer: Buffer.from(bytes) })
  await expect(page.getByText('Vídeo anexado')).toBeVisible()
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page).toHaveURL(/#ofertas$/)
  await expect(page.locator('section.preview > .chat video')).toBeVisible()
  await page.reload()
  const v = page.locator('.preview > .chat video')
  await expect(v).toBeVisible()
  await v.evaluate(async (element) => {
    const video = element as HTMLVideoElement
    video.muted = true
    await video.play()
  })
  await expect.poll(() => v.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(0.2)
})
