import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const revision = process.env.REVIEW_REVISION
if (!revision || !/^[a-f0-9]{7,40}$/.test(revision)) throw new Error('REVIEW_REVISION commit required')
const base = process.env.REVIEW_BASE || 'http://127.0.0.1:4173'
const out = path.resolve('docs/qa/merchandise-historical-recovery')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true })

for (const [name, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['mobile-390x844', { width: 390, height: 844 }],
]) {
  const context = await browser.newContext({ viewport, recordVideo: { dir: out, size: viewport } })
  const page = await context.newPage()
  const nonLocal = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
      nonLocal.push(url.origin)
      return route.abort()
    }
    return route.continue()
  })
  const url = `${base}/admin/content/merchandise/historical-review?historicalQa=synthetic&rev=${revision}`
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Historical merchandise recovery' }).waitFor()
  for (const id of [201, 202, 203]) await page.getByText(`Order #${id}`).waitFor()
  const providerActions = page.getByRole('button', { name: 'Create or confirm provider order' })
  if (await providerActions.count() !== 3) throw new Error('Missing disabled provider actions')
  for (let i = 0; i < 3; i++) if (await providerActions.nth(i).isEnabled()) throw new Error('Provider action enabled')
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Horizontal overflow')
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true })
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: 'Plan address recovery' }).click()
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'Prepare draft adoption' }).click()
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'Recommend checkout cleanup' }).click()
  await page.waitForTimeout(1000)
  if (nonLocal.length) throw new Error(`Non-local request blocked: ${[...new Set(nonLocal)].join(', ')}`)
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Horizontal overflow after actions')
  const video = page.video()
  await context.close()
  const webm = await video.path()
  const mp4 = path.join(out, `${name}.mp4`)
  const encode = spawnSync('ffmpeg', ['-y', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { encoding: 'utf8' })
  if (encode.status !== 0) throw new Error(`MP4 encode failed: ${encode.stderr.slice(-800)}`)
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'default=noprint_wrappers=1', mp4], { encoding: 'utf8' })
  if (probe.status !== 0 || !probe.stdout.includes('codec_name=h264')) throw new Error(`MP4 probe failed: ${probe.stderr}`)
  const decode = spawnSync('ffmpeg', ['-v', 'error', '-i', mp4, '-f', 'null', '-'], { encoding: 'utf8' })
  if (decode.status !== 0) throw new Error(`MP4 decode failed: ${decode.stderr}`)
  process.stdout.write(`${name}: ${url}\n${probe.stdout}\n`)
}
await browser.close()
