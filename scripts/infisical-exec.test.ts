import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as path from 'node:path'
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { buildInfisicalCliEnv, planInfisicalExec } from './infisical-exec'

const inventory = {
  providers: { infisical: {
    projectId: 'b2634763-ea1d-448c-bf80-fccf6bb8e4a7', projectSlug: 'portfolio-wv8u', secretPath: '/portfolio',
    envMap: { dev: 'dev', staging: 'staging', prod: 'prod' },
  } },
  secrets: [
    { envVar: 'ANTHROPIC_API_KEY', sourceOfTruth: 'infisical', environments: ['dev', 'staging', 'prod'] },
    { envVar: 'OPENAI_API_KEY', sourceOfTruth: 'infisical', environments: ['dev', 'staging', 'prod'] },
  ],
}

const argv = ['--env', 'staging', '--require', 'ANTHROPIC_API_KEY', '--', 'node', 'safe-script.js']

describe('Infisical command plan', () => {
  it('binds the exact project, path, and environment with no local or CI drift', () => {
    const local = planInfisicalExec(argv, inventory as never, { ANTHROPIC_API_KEY: 'sentinel', OP_SESSION: 'sentinel' })
    const ci = planInfisicalExec(argv, inventory as never, { CI: 'true', ANTHROPIC_API_KEY: 'sentinel' })
    expect(local.reads[0].args).toContain('staging')
    expect(local.reads[0].args).toContain('/portfolio')
    expect(local.reads[0].args).toContain('b2634763-ea1d-448c-bf80-fccf6bb8e4a7')
    expect(local.reads[0].args).toContain('--include-imports=false')
    expect(local.commandEnv.ANTHROPIC_API_KEY).toBeUndefined()
    expect(local.commandEnv.OP_SESSION).toBeUndefined()
    expect(ci.commandEnv.ANTHROPIC_API_KEY).toBeUndefined()
    expect(ci.reads).toEqual(local.reads)
  })

  it('requires explicit environment and an inventory-owned reference', () => {
    expect(() => planInfisicalExec(argv.slice(2), inventory as never, {})).toThrow()
    expect(() => planInfisicalExec(['--env', 'production', ...argv.slice(2)], inventory as never, {})).toThrow()
    expect(() => planInfisicalExec(['--env', 'staging', '--require', 'UNKNOWN', '--', 'node'], inventory as never, {})).toThrow()
    expect(() => planInfisicalExec(['--env', 'staging', '--require', 'ANTHROPIC_API_KEY,ANTHROPIC_API_KEY', '--', 'node'], inventory as never, {})).toThrow()
  })

  it('fails closed on environment, alias, path, and source drift', () => {
    expect(() => planInfisicalExec(argv, inventory as never, { INFISICAL_ENV: 'prod' })).toThrow()
    expect(() => planInfisicalExec(argv, inventory as never, { INFISICAL_SECRET_PATH: '/other' })).toThrow()
    expect(() => planInfisicalExec(argv, { ...inventory, providers: { infisical: { ...inventory.providers.infisical, secretPath: '/other' } } } as never, {})).toThrow()
    expect(() => planInfisicalExec(argv, { ...inventory, providers: { infisical: { ...inventory.providers.infisical, projectId: 'other' } } } as never, {})).toThrow()
    expect(() => planInfisicalExec(argv, { ...inventory, providers: { infisical: { ...inventory.providers.infisical, projectSlug: 'portfolio' } } } as never, {})).toThrow()
    expect(() => planInfisicalExec(argv, { ...inventory, secrets: [{ ...inventory.secrets[0], sourceOfTruth: '1password' }] } as never, {})).toThrow()
  })

  it('never invokes 1Password or persists secret material in the plan', () => {
    const plan = planInfisicalExec(argv, inventory as never, {
      ANTHROPIC_API_KEY: 'synthetic-secret',
      OPENAI_API_KEY: 'unrelated-secret',
      INFISICAL_TOKEN: 'infisical-auth-sentinel',
      OP_SESSION: 'onepassword-sentinel',
    })
    const serialized = JSON.stringify(plan)
    expect(serialized).not.toContain('synthetic-secret')
    expect(serialized).not.toContain('unrelated-secret')
    expect(serialized).not.toContain('infisical-auth-sentinel')
    expect(serialized).not.toContain('onepassword-sentinel')
    expect(plan.commandEnv.OPENAI_API_KEY).toBeUndefined()
    expect(plan.commandEnv.INFISICAL_TOKEN).toBeUndefined()
    expect(serialized).not.toContain('op read')
    expect(serialized).not.toContain('op item')
    expect(plan.reads[0].args.slice(0, 3)).toEqual(['secrets', 'get', 'ANTHROPIC_API_KEY'])
  })

  it('gives only Infisical authentication and safe process variables to the CLI', () => {
    const cliEnv = buildInfisicalCliEnv({
      PATH: '/usr/bin', INFISICAL_TOKEN: 'auth-sentinel',
      OPENAI_API_KEY: 'unrelated-secret', OP_SESSION: 'onepassword-sentinel',
    })
    expect(cliEnv.PATH).toBe('/usr/bin')
    expect(cliEnv.INFISICAL_TOKEN).toBe('auth-sentinel')
    expect(cliEnv.OPENAI_API_KEY).toBeUndefined()
    expect(cliEnv.OP_SESSION).toBeUndefined()
  })

  it('rejects a missing provider value with a redacted error before starting the command', () => {
    const script = path.join(__dirname, 'infisical-exec.ts')
    const binDir = mkdtempSync(path.join(tmpdir(), 'infisical-exec-test-'))
    const fakeCli = path.join(binDir, 'infisical')
    writeFileSync(fakeCli, '#!/bin/sh\nexit 1\n')
    chmodSync(fakeCli, 0o755)
    try {
    const result = spawnSync(process.execPath, [
      '--import', 'tsx', script, '--env', 'staging', '--require', 'ANTHROPIC_API_KEY', '--', process.execPath, '-e', 'process.exit(99)',
    ], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}`, ANTHROPIC_API_KEY: 'synthetic-secret' },
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Infisical reference ANTHROPIC_API_KEY is unavailable')
    expect(result.stderr).not.toContain('synthetic-secret')
    } finally { rmSync(binDir, { recursive: true, force: true }) }
  })
})
