// @vitest-environment node
import { chmodSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { dispatchCalendarRole, readRoleFrame, roleSocket } from './social-calendar-role-transport'
import { readRoleSigner } from '../scripts/social-calendar-signer'
import { completeRole } from '../scripts/social-calendar-role-model'
import { generateJsonCompletion } from './llm-dispatch'

vi.mock('@/lib/cost-calculator', () => ({ recordAnthropicCost: vi.fn(), recordOpenAICost: vi.fn() }))
const ref = { coordination_id: randomUUID(), run_ids: [], seed_updated_at: new Date().toISOString(),
  receipt_id: 'coverage:' + 'a'.repeat(32), seed_sha256: 'b'.repeat(64), chain_sha256: 'c'.repeat(64) }
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

it('checks signer and socket paths, owners, link counts and permissions', () => {
  const root = mkdtempSync(join(realpathSync('/tmp'), 'roles-'))
  try {
    const dir = join(root, 'isolation')
    mkdirSync(dir, { mode: 0o700 })
    const key = join(dir, 'key')
    writeFileSync(key, 'synthetic', { mode: 0o600 })
    vi.stubEnv('SOCIAL_CALENDAR_SOCKET_ROOT', dir)
    expect(readRoleSigner(key)).toBe('synthetic')
    const path = roleSocket('chief-of-staff')
    symlinkSync(key, path)
    expect(() => dispatchCalendarRole('chief-of-staff', ref)).toThrow()
    expect(() => readRoleSigner(path)).toThrow()
    chmodSync(key, 0o644)
    expect(() => readRoleSigner(key)).toThrow()
    chmodSync(key, 0o600)
    const uid = process.getuid!()
    vi.spyOn(process, 'getuid').mockReturnValue(uid + 1)
    expect(() => readRoleSigner(key)).toThrow()
    expect(() => roleSocket('chief-of-staff')).toThrow()
    vi.restoreAllMocks()
    chmodSync(root, 0o777)
    expect(() => roleSocket('chief-of-staff')).toThrow()
    expect(() => readRoleSigner(key)).toThrow()
    chmodSync(root, 0o700)
    linkSync(key, join(dir, 'copy'))
    expect(() => readRoleSigner(key)).toThrow()
    const alias = join(root, 'alias')
    symlinkSync(dir, alias)
    vi.stubEnv('SOCIAL_CALENDAR_SOCKET_ROOT', alias)
    expect(() => roleSocket('chief-of-staff')).toThrow()
  } finally { rmSync(root, { recursive: true, force: true }) }
})

it('accepts one finite frame and rejects oversized, duplicate, truncated and slow streams', async () => {
  const stream = () => new PassThrough() as unknown as Socket
  const good = stream()
  const result = readRoleFrame(good, 1000)
  const text = JSON.stringify(ref)
  good.write(text.slice(0,20))
  good.end(text.slice(20))
  await expect(result).resolves.toEqual(ref)
  for (const value of [text + text, text.slice(0,-1), ' '.repeat(4097) + text, '']) {
    const bad = stream()
    const pending = readRoleFrame(bad, 1000)
    bad.end(value)
    await expect(pending).rejects.toThrow()
  }
  vi.useFakeTimers()
  const slow = stream()
  const pending = readRoleFrame(slow, 100)
  vi.advanceTimersByTime(80)
  slow.write(text.slice(0,10))
  vi.advanceTimersByTime(21)
  await expect(pending).rejects.toThrow()
  expect(slow.destroyed).toBe(true)
})

it('blocks real dispatch in staging test mode and prevents retries and raw provider logs on a single attempt', async () => {
  const request = { model: 'gpt-4o-mini', systemPrompt: 'test', userPrompt: 'test' }
  const transport = vi.fn(async () => new Response('private detail', { status: 503 }))
  vi.stubGlobal('fetch', transport)
  vi.stubEnv('SOCIAL_CALENDAR_TEST_MODE','1')
  vi.stubEnv('SOCIAL_CALENDAR_ALLOW_MODEL','staging')
  vi.stubEnv('OPENAI_API_KEY','synthetic')
  vi.stubEnv('ANTHROPIC_API_KEY','synthetic')
  const log = vi.spyOn(console, 'error')
  const warn = vi.spyOn(console, 'warn')
  expect(() => completeRole(request,true)).toThrow(/disabled/)
  expect(transport).not.toHaveBeenCalled()
  for (const model of ['gpt-4o-mini','claude-3-5-sonnet-20241022']) {
    await expect(generateJsonCompletion({ ...request, model, singleAttempt: true })).rejects.toThrow(/Reconcile/)
  }
  expect(transport).toHaveBeenCalledTimes(2)
  expect(log).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
})
