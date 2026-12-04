import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, copyFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

const base = process.env.QA_BASE_URL ?? 'http://127.0.0.1:3100'
const output = resolve('docs/qa/sms-consent-admin-invitation-control')
const approvalId = '11111111-1111-4111-8111-111111111111'
mkdirSync(output, { recursive: true })

async function main() {
const browser = await chromium.launch({ headless: true })
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]] as const) {
    const context = await browser.newContext({ viewport: { width, height }, recordVideo: { dir: output, size: { width, height } } })
    const page = await context.newPage()
    const unexpected: string[] = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(base).origin) { unexpected.push(`${route.request().method()} ${url.origin}`); return route.abort() }
      if (url.pathname.startsWith('/api/')) { unexpected.push(`${route.request().method()} ${url.pathname}`); return route.abort() }
      return route.continue()
    })
    await page.goto(`${base}/admin/outreach/sms-invitation-control-qa`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'Invitation control review' }).waitFor()
    await page.screenshot({ path: join(output, `${name}-initial.png`) })
    await page.waitForTimeout(600)
    await page.getByRole('textbox', { name: /Immutable approval ID/ }).fill('invalid')
    await page.getByRole('button', { name: 'Review approval' }).click()
    await page.getByRole('status').getByText(/Enter the exact approval ID/).waitFor()
    await page.waitForTimeout(700)
    await page.getByRole('textbox', { name: /Immutable approval ID/ }).fill(approvalId)
    await page.getByRole('button', { name: 'Review approval' }).click()
    await page.getByText('Review recipient A · contact 1').waitFor()
    await page.getByText('Exact immutable receipt bindings').click()
    await page.screenshot({ path: join(output, `${name}-review.png`), fullPage: true })
    await page.waitForTimeout(700)
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Prepare one invitation link' }).click()
    await page.getByText('/sms-opt-in#invite=synthetic-local-review').waitFor()
    await page.screenshot({ path: join(output, `${name}-issued.png`), fullPage: true })
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'Clear link' }).click()
    await page.getByRole('status').getByText(/Link cleared/).waitFor()
    await page.waitForTimeout(700)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    if (overflow) throw new Error(`${name} has horizontal overflow`)
    if (unexpected.length) throw new Error(`${name} made unexpected requests: ${unexpected.join(', ')}`)
    const video = page.video()
    await context.close()
    if (!video) throw new Error(`${name} video missing`)
    const source = join(output, `${name}.webm`)
    const recorded = await video.path()
    copyFileSync(recorded, source)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', source, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(output, `${name}.mp4`)])
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1', join(output, `${name}.mp4`)], { stdio: 'pipe' })
    unlinkSync(source)
    unlinkSync(recorded)
    console.log(`${name}: synthetic path, no API/provider requests, no horizontal overflow, MP4 verified`)
  }
} finally {
  await browser.close()
}
}

main().catch(error => { console.error(error); process.exitCode = 1 })
