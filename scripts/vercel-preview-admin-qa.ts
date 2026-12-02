import * as fs from 'node:fs'
import * as path from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import {
  getVercelAutomationBypassSecretForBaseUrl,
  getVercelEnvTargetForBaseUrl,
  getVercelProjectEnvValues,
  getVercelProjectEnvValuesForBaseUrl,
  resolveVercelProjectForBaseUrl,
} from './vercel-validation-env'

export type PreviewAdminQaOptions = {
  baseUrl: string
  route: string
  authStatePath: string
  createAuthState: boolean
  headless: boolean
}

export function usage() {
  return [
    'Usage:',
    '  npm run qa:preview-admin -- --base-url <preview-url> --route <admin-route>',
    '',
    'Options:',
    '  --base-url <url>      Required. Vercel preview or production-equivalent URL.',
    '  --route <path>        Route to verify. Defaults to /admin.',
    '  --auth-state <path>   Storage-state path. Defaults to .auth/<host>-admin-storage-state.json.',
    '  --no-create-auth      Use an existing auth-state file instead of running admin:auth:save.',
    '  --headed              Run headed Playwright.',
  ].join('\n')
}

function readArg(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name)
  if (index === -1) return undefined
  const value = argv[index + 1]
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} requires a value.`)
  }
  return value
}

export function sanitizeAuthStateName(baseUrl: string) {
  const hostname = new URL(baseUrl).hostname
  return hostname.replace(/[^a-z0-9.-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
}

export function defaultAuthStatePath(baseUrl: string, cwd = process.cwd()) {
  return path.join(cwd, '.auth', `${sanitizeAuthStateName(baseUrl)}-admin-storage-state.json`)
}

function normalizeRoute(route: string) {
  const normalized = route.startsWith('/') ? route : `/${route}`
  if (normalized.startsWith('//')) throw new Error('Route must stay on the candidate origin.')
  return normalized
}

export function parsePreviewAdminQaArgs(argv = process.argv.slice(2), cwd = process.cwd()): PreviewAdminQaOptions {
  const baseUrl = readArg(argv, '--base-url')
  if (!baseUrl) {
    throw new Error('Missing required --base-url.\n\n' + usage())
  }

  try {
    const candidate = new URL(baseUrl)
    if (candidate.protocol !== 'https:' || getVercelEnvTargetForBaseUrl(baseUrl) !== 'preview' ||
        candidate.username || candidate.password || candidate.search || candidate.hash) {
      throw new Error('Preview QA requires an HTTPS Vercel Preview origin.')
    }
  } catch {
    throw new Error(`Invalid --base-url: ${baseUrl}`)
  }

  const route = normalizeRoute(readArg(argv, '--route') || '/admin')
  const authStatePath = readArg(argv, '--auth-state') || readArg(argv, '--out') || defaultAuthStatePath(baseUrl, cwd)

  return {
    baseUrl,
    route,
    authStatePath,
    createAuthState: !argv.includes('--no-create-auth'),
    headless: !argv.includes('--headed'),
  }
}

export function buildRouteUrl(baseUrl: string, route: string) {
  const candidate = new URL(baseUrl)
  const target = new URL(normalizeRoute(route), candidate.origin)
  if (target.origin !== candidate.origin) throw new Error('Route must stay on the candidate origin.')
  return target.toString()
}

function verifiedQaSupabaseOrigin(baseUrl: string) {
  const project = resolveVercelProjectForBaseUrl(baseUrl)
  if (getVercelEnvTargetForBaseUrl(baseUrl) !== 'preview' ||
      project?.target !== 'preview' || !project.deploymentVerified) {
    throw new Error('Protected admin QA requires a Vercel Preview candidate.')
  }
  const previewUrl = getVercelProjectEnvValuesForBaseUrl(['NEXT_PUBLIC_SUPABASE_URL'], baseUrl).NEXT_PUBLIC_SUPABASE_URL
  const productionUrl = getVercelProjectEnvValues(
    ['NEXT_PUBLIC_SUPABASE_URL'], 'production', process.cwd(), project,
  ).NEXT_PUBLIC_SUPABASE_URL
  if (!previewUrl || !productionUrl) throw new Error('Cannot verify both Preview and production Supabase bindings.')
  const preview = new URL(previewUrl)
  const production = new URL(productionUrl)
  if (preview.protocol !== 'https:' || !preview.hostname.endsWith('.supabase.co') ||
      preview.origin === production.origin) {
    throw new Error('Preview Supabase Auth endpoint is not verified as non-production.')
  }
  return preview.origin
}

function assertAuthStateOrigin(authStatePath: string, baseUrl: string, supabaseOrigin: string) {
  const state = JSON.parse(fs.readFileSync(authStatePath, 'utf8')) as {
    origins?: Array<{ origin?: string; localStorage?: Array<{ name?: string }> }>
  }
  const candidateOrigin = new URL(baseUrl).origin
  const expectedKey = `sb-${new URL(supabaseOrigin).hostname.split('.')[0]}-auth-token`
  if (!state.origins?.some((entry) => entry.origin === candidateOrigin &&
      entry.localStorage?.some((item) => item.name === expectedKey))) {
    throw new Error('Persisted Supabase QA session is missing from the exact candidate origin.')
  }
}

function ensureAuthState(options: PreviewAdminQaOptions) {
  if (fs.existsSync(options.authStatePath)) return 'existing'
  if (!options.createAuthState) {
    throw new Error(`Auth state not found at ${options.authStatePath}. Remove --no-create-auth or run admin:auth:save first.`)
  }

  fs.mkdirSync(path.dirname(options.authStatePath), { recursive: true })
  execFileSync('npm', [
    'run',
    'admin:auth:save',
    '--',
    '--base-url',
    options.baseUrl,
    '--out',
    options.authStatePath,
  ], {
    cwd: process.cwd(),
    stdio: 'inherit',
  })

  if (!fs.existsSync(options.authStatePath)) {
    throw new Error(`admin:auth:save completed but did not create ${options.authStatePath}.`)
  }

  return 'created'
}

function vercelBypassHeaders(baseUrl: string) {
  const secret = getVercelAutomationBypassSecretForBaseUrl(baseUrl)
  return secret
    ? {
      'x-vercel-protection-bypass': secret,
      'x-vercel-set-bypass-cookie': 'true',
    }
    : undefined
}

function isVercelLoginUrl(value: string) {
  try {
    const url = new URL(value)
    return url.hostname === 'vercel.com' || url.hostname.endsWith('.vercel.com')
  } catch {
    return false
  }
}

async function assertPortfolioRouteReached(baseUrl: string, routeUrl: string, finalUrl: string, bodyText: string, status?: number | null) {
  const expectedHost = new URL(baseUrl).hostname
  const finalHost = new URL(finalUrl).hostname

  if (isVercelLoginUrl(finalUrl)) {
    throw new Error(`Preview QA reached Vercel login/protection instead of Portfolio: ${finalUrl}`)
  }

  if (finalHost !== expectedHost) {
    throw new Error(`Preview QA left expected Portfolio host ${expectedHost} and landed on ${finalHost}.`)
  }

  if (status && status >= 400) {
    throw new Error(`Preview QA route returned HTTP ${status}: ${routeUrl}`)
  }

  if (/vercel\s+(log\s*in|login|deployment protection)/i.test(bodyText)) {
    throw new Error('Preview QA page content still appears to be Vercel login/protection.')
  }
}

export async function runPreviewAdminQa(options: PreviewAdminQaOptions) {
  const routeUrl = buildRouteUrl(options.baseUrl, options.route)
  const candidateOrigin = new URL(options.baseUrl).origin
  const supabaseOrigin = verifiedQaSupabaseOrigin(options.baseUrl)
  const authStateStatus = ensureAuthState(options)
  assertAuthStateOrigin(options.authStatePath, options.baseUrl, supabaseOrigin)
  const headers = vercelBypassHeaders(options.baseUrl)

  console.log(`Preview admin QA base URL: ${options.baseUrl}`)
  console.log(`Preview admin QA route: ${options.route}`)
  console.log(`Preview admin QA auth state: ${options.authStatePath} (${authStateStatus})`)
  console.log(`Vercel protection bypass header configured: ${headers ? 'yes' : 'no'}`)

  const browser = await chromium.launch({ headless: options.headless })
  try {
    const context = await browser.newContext({
      storageState: options.authStatePath,
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    const forbiddenRequests: string[] = []
    let blockedVercelLiveRequests = 0
    const cohortRequests: string[] = []
    await page.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.hostname === 'vercel.live' || url.hostname.endsWith('.vercel.live')) {
        blockedVercelLiveRequests += 1
        await route.abort()
        return
      }
      if (url.origin === candidateOrigin) {
        if (url.pathname === '/api/admin/outreach/warm-aca-cohort') cohortRequests.push(url.pathname)
        await route.continue({ headers: { ...request.headers(), ...headers } })
        return
      }
      if (url.origin === supabaseOrigin && url.pathname.startsWith('/auth/v1/')) {
        await route.continue()
        return
      }
      forbiddenRequests.push(url.origin)
      await route.abort()
    })
    const isOutreach = new URL(routeUrl).pathname === '/admin/outreach'
    const isDirectPlanning = isOutreach && new URL(routeUrl).searchParams.get('view') === 'planning'
    const waitForCohort = () => page.waitForResponse(
      (response) => new URL(response.url()).origin === candidateOrigin &&
        new URL(response.url()).pathname === '/api/admin/outreach/warm-aca-cohort',
      { timeout: 20_000 },
    )
    const directCohortResponse = isDirectPlanning ? waitForCohort() : null
    const response = await page.goto(routeUrl, { waitUntil: 'domcontentloaded' })
    if (isOutreach) {
      await page.getByRole('button', { name: 'Show warm planning backlog view' }).waitFor({ timeout: 20_000 })
      let cohortResponse: Awaited<ReturnType<typeof waitForCohort>>
      if (isDirectPlanning) {
        cohortResponse = await directCohortResponse!
      } else {
        if (cohortRequests.length !== 0) throw new Error('ACA cohort was requested before Planning activation.')
        const controlCohortResponse = waitForCohort()
        await page.getByRole('button', { name: 'Show warm planning backlog view' }).click()
        cohortResponse = await controlCohortResponse
      }
      if (cohortRequests.length !== 1 || !cohortResponse.ok()) throw new Error('Authenticated Planning did not load exactly one successful ACA cohort request.')
      const cohort = await cohortResponse.json() as { complete?: boolean; review?: { rows?: unknown[] } }
      if (!cohort.complete || !Array.isArray(cohort.review?.rows)) throw new Error('ACA cohort response is incomplete.')
      await page.getByLabel('Warm outreach 100 ACA review').waitFor({ timeout: 20_000 })
    }
    if (forbiddenRequests.length) throw new Error(`QA blocked ${forbiddenRequests.length} unrelated or prohibited network request(s).`)
    if (blockedVercelLiveRequests) console.log(`Blocked ${blockedVercelLiveRequests} vercel.live request(s) locally.`)
    const finalUrl = page.url()
    const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '')

    await assertPortfolioRouteReached(options.baseUrl, routeUrl, finalUrl, bodyText, response?.status())
    console.log(`Preview admin QA reached Portfolio route: ${finalUrl}`)
  } finally {
    await browser.close()
  }
}

async function main() {
  const options = parsePreviewAdminQaArgs()
  await runPreviewAdminQa(options)
}

if (process.argv[1]?.endsWith('vercel-preview-admin-qa.ts')) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
