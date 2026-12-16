#!/usr/bin/env tsx
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'

type Env = 'dev' | 'staging' | 'prod'
type Inventory = {
  providers: { infisical: { projectId?: string; projectSlug: string; secretPath: string; envMap: Record<Env, string> } }
  secrets: Array<{ envVar: string; sourceOfTruth: string; environments: Env[] }>
}

const ROOT = path.resolve(__dirname, '..')
const INVENTORY = path.join(ROOT, 'docs', 'credential-inventory.json')
const EXPECTED_PROJECT_ID = 'b2634763-ea1d-448c-bf80-fccf6bb8e4a7'
const PROCESS_KEYS = ['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ', 'CI', 'NODE_ENV']
const INFISICAL_AUTH_KEYS = [
  'INFISICAL_TOKEN', 'INFISICAL_API_URL',
  'INFISICAL_UNIVERSAL_AUTH_CLIENT_ID', 'INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET',
]

function selectEnv(source: Record<string, string | undefined>, keys: string[]) {
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]])) as Record<string, string>
}

export function buildInfisicalCliEnv(inherited: Record<string, string | undefined>) {
  return selectEnv(inherited, [...PROCESS_KEYS, ...INFISICAL_AUTH_KEYS])
}

export function planInfisicalExec(argv: string[], inventory: Inventory, inherited: Record<string, string | undefined>) {
  const delimiter = argv.indexOf('--')
  const flags = argv.slice(0, delimiter)
  const command = argv.slice(delimiter + 1)
  if (delimiter < 0 || command.length === 0 || flags.length !== 4 ||
      flags[0] !== '--env' || flags[2] !== '--require') {
    throw new Error('Use --env <dev|staging|prod> --require <inventory-name[,..]> -- <command>.')
  }

  const env = flags[1] as Env
  if (!['dev', 'staging', 'prod'].includes(env)) throw new Error('Invalid Infisical environment.')
  const provider = inventory.providers.infisical
  const projectId = provider.projectId
  if (projectId !== EXPECTED_PROJECT_ID || provider.projectSlug !== 'portfolio-wv8u' ||
      provider.secretPath !== '/portfolio' || provider.envMap[env] !== env) {
    throw new Error('Infisical project, path, or environment binding is missing or ambiguous.')
  }
  if ((inherited.INFISICAL_ENV && inherited.INFISICAL_ENV !== env) ||
      (inherited.INFISICAL_PROJECT_ID && inherited.INFISICAL_PROJECT_ID !== projectId) ||
      (inherited.INFISICAL_SECRET_PATH && inherited.INFISICAL_SECRET_PATH !== provider.secretPath)) {
    throw new Error('Infisical environment, project, or path conflicts with the requested binding.')
  }

  const required = flags[3].split(',')
  if (required.length === 0 || required.some((key) => !/^[A-Z][A-Z0-9_]*$/.test(key)) ||
      new Set(required).size !== required.length) {
    throw new Error('Required secret references are invalid or duplicated.')
  }
  for (const key of required) {
    const matches = inventory.secrets.filter((secret) => secret.envVar === key)
    if (matches.length !== 1 || matches[0].sourceOfTruth !== 'infisical' ||
        !matches[0].environments.includes(env)) {
      throw new Error(`Secret reference ${key} is not uniquely mapped to Infisical for ${env}.`)
    }
  }

  const commandEnv = selectEnv(inherited, PROCESS_KEYS)

  return {
    commandEnv,
    reads: required.map((key) => ({ key, args: [
      'secrets', 'get', key, '--silent', '--env', env, '--path', provider.secretPath,
      '--projectId', projectId, '--plain', '--include-imports=false',
    ] })),
    command,
  }
}

function main() {
  const inventory = JSON.parse(readFileSync(INVENTORY, 'utf8')) as Inventory
  const plan = planInfisicalExec(process.argv.slice(2), inventory, process.env)
  const cliEnv = buildInfisicalCliEnv(process.env)
  for (const read of plan.reads) {
    const result = spawnSync('infisical', read.args, {
      cwd: ROOT, env: cliEnv as NodeJS.ProcessEnv,
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
    })
    const value = result.stdout.trim()
    if (result.error || result.status !== 0 || !value || /[\r\n]/.test(value)) {
      throw new Error(`Infisical reference ${read.key} is unavailable for the selected binding.`)
    }
    plan.commandEnv[read.key] = value
  }
  const result = spawnSync(plan.command[0], plan.command.slice(1), {
    cwd: ROOT, env: plan.commandEnv as NodeJS.ProcessEnv, stdio: ['inherit', 'inherit', 'pipe'],
  })
  if (result.error || result.status !== 0) throw new Error('Infisical-backed command failed.')
}

if (process.argv[1]?.endsWith('infisical-exec.ts')) {
  try { main() } catch (error) {
    console.error(error instanceof Error ? error.message : 'Infisical execution failed.')
    process.exitCode = 1
  }
}
