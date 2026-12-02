import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  chromiumLaunch: vi.fn(),
  getBypass: vi.fn(),
  getEnvTarget: vi.fn(),
  getPreviewEnv: vi.fn(),
  getProductionEnv: vi.fn(),
  resolveProject: vi.fn(),
}))

vi.mock('playwright', () => ({
  chromium: {
    launch: mocks.chromiumLaunch,
  },
}))

vi.mock('./vercel-validation-env', () => ({
  getVercelAutomationBypassSecretForBaseUrl: mocks.getBypass,
  getVercelEnvTargetForBaseUrl: mocks.getEnvTarget,
  getVercelProjectEnvValuesForBaseUrl: mocks.getPreviewEnv,
  getVercelProjectEnvValues: mocks.getProductionEnv,
  resolveVercelProjectForBaseUrl: mocks.resolveProject,
}))

import {
  buildRouteUrl,
  defaultAuthStatePath,
  parsePreviewAdminQaArgs,
  runPreviewAdminQa,
  sanitizeAuthStateName,
} from './vercel-preview-admin-qa'

describe('vercel preview admin QA helper', () => {
  let tempRoot: string

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-preview-qa-'))
    mocks.chromiumLaunch.mockReset()
    mocks.getBypass.mockReset()
    mocks.getEnvTarget.mockReturnValue('preview')
    mocks.getPreviewEnv.mockReturnValue({ NEXT_PUBLIC_SUPABASE_URL: 'https://qa.supabase.co' })
    mocks.getProductionEnv.mockReturnValue({ NEXT_PUBLIC_SUPABASE_URL: 'https://prod.supabase.co' })
    mocks.resolveProject.mockReturnValue({ orgId: 'team_qa', projectId: 'project_qa', target: 'preview', deploymentVerified: true })
  })

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('parses a preview route and derives a gitignored auth-state path', () => {
    const options = parsePreviewAdminQaArgs([
      '--base-url',
      'https://portfolio-git-example-vsillahs-projects.vercel.app',
      '--route',
      'admin/agents/content-intelligence',
    ], tempRoot)

    expect(options).toEqual({
      baseUrl: 'https://portfolio-git-example-vsillahs-projects.vercel.app',
      route: '/admin/agents/content-intelligence',
      authStatePath: path.join(tempRoot, '.auth', 'portfolio-git-example-vsillahs-projects.vercel.app-admin-storage-state.json'),
      createAuthState: true,
      headless: true,
    })
    expect(sanitizeAuthStateName('https://Portfolio.Example.vercel.app')).toBe('portfolio.example.vercel.app')
    expect(defaultAuthStatePath('https://portfolio.example.vercel.app', tempRoot)).toContain(`${path.sep}.auth${path.sep}`)
  })

  it('requires a base URL and preserves explicit auth-state and headed flags', () => {
    expect(() => parsePreviewAdminQaArgs(['--route', '/admin'], tempRoot)).toThrow('Missing required --base-url')
    expect(() => parsePreviewAdminQaArgs([
      '--base-url',
      'https://portfolio.example.vercel.app',
      '--route',
      '--headed',
    ], tempRoot)).toThrow('--route requires a value.')
    expect(() => parsePreviewAdminQaArgs([
      '--base-url',
      'https://portfolio.example.vercel.app',
      '--auth-state',
      '--no-create-auth',
    ], tempRoot)).toThrow('--auth-state requires a value.')

    const options = parsePreviewAdminQaArgs([
      '--base-url',
      'https://portfolio.example.vercel.app',
      '--route',
      '/admin',
      '--auth-state',
      '.auth/custom.json',
      '--no-create-auth',
      '--headed',
    ], tempRoot)

    expect(options.authStatePath).toBe('.auth/custom.json')
    expect(options.createAuthState).toBe(false)
    expect(options.headless).toBe(false)
  })

  it('verifies a Portfolio route without printing bypass secrets', async () => {
    const authStatePath = path.join(tempRoot, '.auth', 'preview-admin.json')
    fs.mkdirSync(path.dirname(authStatePath), { recursive: true })
    fs.writeFileSync(authStatePath, JSON.stringify({ cookies: [], origins: [{ origin: 'https://portfolio.example.vercel.app', localStorage: [{ name: 'sb-qa-auth-token', value: '{}' }] }] }))

    const innerText = vi.fn(async () => 'Research and Shaka insight queue')
    const page = {
      route: vi.fn(async (_pattern: string, _handler: (route: any) => Promise<void>) => undefined),
      goto: vi.fn(async () => ({ status: () => 200 })),
      waitForLoadState: vi.fn(async () => undefined),
      url: vi.fn(() => 'https://portfolio.example.vercel.app/admin/agents/content-intelligence'),
      locator: vi.fn(() => ({ innerText })),
    }
    const context = { newPage: vi.fn(async () => page) }
    const browser = {
      newContext: vi.fn(async (_options: unknown) => context),
      close: vi.fn(async () => undefined),
    }
    mocks.chromiumLaunch.mockResolvedValue(browser)
    mocks.getBypass.mockReturnValue('secret-bypass-value')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    await runPreviewAdminQa({
      baseUrl: 'https://portfolio.example.vercel.app',
      route: '/admin/agents/content-intelligence',
      authStatePath,
      createAuthState: false,
      headless: true,
    })

    expect(buildRouteUrl('https://portfolio.example.vercel.app', '/admin/agents/content-intelligence')).toBe(
      'https://portfolio.example.vercel.app/admin/agents/content-intelligence',
    )
    expect(browser.newContext).toHaveBeenCalledWith(expect.objectContaining({
      storageState: authStatePath,
      serviceWorkers: 'block',
    }))
    expect(browser.newContext.mock.calls[0][0]).not.toHaveProperty('extraHTTPHeaders')
    const handler = page.route.mock.calls[0][1]
    const candidate = {
      request: () => ({ url: () => 'https://portfolio.example.vercel.app/admin', headers: () => ({ accept: 'text/html' }) }),
      continue: vi.fn(async () => undefined),
    }
    await handler(candidate)
    expect(candidate.continue).toHaveBeenCalledWith({ headers: {
      accept: 'text/html',
      'x-vercel-protection-bypass': 'secret-bypass-value',
      'x-vercel-set-bypass-cookie': 'true',
    } })
    const supabase = {
      request: () => ({ url: () => 'https://qa.supabase.co/auth/v1/user', headers: () => ({ accept: 'application/json' }) }),
      continue: vi.fn(async () => undefined),
    }
    await handler(supabase)
    expect(supabase.continue).toHaveBeenCalledWith()
    expect(logSpy.mock.calls.flat().join('\n')).not.toContain('secret-bypass-value')
  })

  it.each([
    ['https://toolbar.vercel.live/ping', false],
    ['https://unrelated.example/track', true],
  ])('blocks %s locally, failing QA only for unrelated origins', async (requestUrl, fatal) => {
    const authStatePath = path.join(tempRoot, 'state.json')
    fs.writeFileSync(authStatePath, JSON.stringify({ cookies: [], origins: [{
      origin: 'https://portfolio.example.vercel.app',
      localStorage: [{ name: 'sb-qa-auth-token', value: '{}' }],
    }] }))
    let handler: ((route: any) => Promise<void>) | undefined
    const abort = vi.fn(async () => undefined)
    const page = {
      route: vi.fn(async (_pattern: string, callback: (route: any) => Promise<void>) => { handler = callback }),
      goto: vi.fn(async () => {
        await handler?.({ request: () => ({ url: () => requestUrl }), abort })
        return { status: () => 200 }
      }),
      url: vi.fn(() => 'https://portfolio.example.vercel.app/admin'),
      locator: vi.fn(() => ({ innerText: async () => 'Admin' })),
    }
    mocks.chromiumLaunch.mockResolvedValue({
      newContext: async () => ({ newPage: async () => page }),
      close: async () => undefined,
    })

    const qa = runPreviewAdminQa({
      baseUrl: 'https://portfolio.example.vercel.app', route: '/admin', authStatePath,
      createAuthState: false, headless: true,
    })
    if (fatal) await expect(qa).rejects.toThrow('blocked 1 unrelated or prohibited network request')
    else await expect(qa).resolves.toBeUndefined()
    expect(abort).toHaveBeenCalledOnce()
  })

  it('rejects production-bound Preview auth before opening a browser', async () => {
    mocks.getPreviewEnv.mockReturnValue({ NEXT_PUBLIC_SUPABASE_URL: 'https://prod.supabase.co' })
    await expect(runPreviewAdminQa({
      baseUrl: 'https://portfolio.example.vercel.app', route: '/admin',
      authStatePath: path.join(tempRoot, 'missing.json'), createAuthState: false, headless: true,
    })).rejects.toThrow('not verified as non-production')
    expect(mocks.chromiumLaunch).not.toHaveBeenCalled()
  })

  it('rejects a production deployment alias before reading auth state', async () => {
    mocks.resolveProject.mockReturnValue({ orgId: 'team_qa', projectId: 'project_qa', target: 'production', deploymentVerified: true })
    await expect(runPreviewAdminQa({
      baseUrl: 'https://portfolio.example.vercel.app', route: '/admin',
      authStatePath: path.join(tempRoot, 'missing.json'), createAuthState: false, headless: true,
    })).rejects.toThrow('requires a Vercel Preview candidate')
    expect(mocks.chromiumLaunch).not.toHaveBeenCalled()
  })

  it.each([false, true])('loads ACA only after %s Planning activation with one scoped request', async (direct) => {
    const authStatePath = path.join(tempRoot, 'state.json')
    fs.writeFileSync(authStatePath, JSON.stringify({ cookies: [], origins: [{
      origin: 'https://portfolio.example.vercel.app',
      localStorage: [{ name: 'sb-qa-auth-token', value: '{}' }],
    }] }))
    let handler: ((route: any) => Promise<void>) | undefined
    const continueRequest = vi.fn(async () => undefined)
    const requestCohort = async () => handler?.({
      request: () => ({
        url: () => 'https://portfolio.example.vercel.app/api/admin/outreach/warm-aca-cohort',
        headers: () => ({}),
      }),
      continue: continueRequest,
    })
    const click = vi.fn(async () => { await requestCohort() })
    const page = {
      route: vi.fn(async (_pattern: string, callback: (route: any) => Promise<void>) => { handler = callback }),
      waitForResponse: vi.fn(async () => ({
        url: () => 'https://portfolio.example.vercel.app/api/admin/outreach/warm-aca-cohort',
        ok: () => true,
        json: async () => ({ complete: true, review: { rows: [] } }),
      })),
      goto: vi.fn(async () => {
        if (direct) await requestCohort()
        return { status: () => 200 }
      }),
      getByRole: vi.fn(() => ({ waitFor: async () => undefined, click })),
      getByLabel: vi.fn(() => ({ waitFor: async () => undefined })),
      url: vi.fn(() => `https://portfolio.example.vercel.app/admin/outreach?tab=leads${direct ? '&view=planning' : ''}`),
      locator: vi.fn(() => ({ innerText: async () => 'Lead list Planning Warm outreach 100 ACA review' })),
    }
    mocks.chromiumLaunch.mockResolvedValue({
      newContext: async () => ({ newPage: async () => page }),
      close: async () => undefined,
    })

    await runPreviewAdminQa({
      baseUrl: 'https://portfolio.example.vercel.app',
      route: `/admin/outreach?tab=leads${direct ? '&view=planning' : ''}`,
      authStatePath, createAuthState: false, headless: true,
    })
    expect(continueRequest).toHaveBeenCalledOnce()
    expect(click).toHaveBeenCalledTimes(direct ? 0 : 1)
    expect(page.getByLabel).toHaveBeenCalledWith('Warm outreach 100 ACA review')
  })
})
