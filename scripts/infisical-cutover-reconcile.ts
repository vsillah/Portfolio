#!/usr/bin/env tsx
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'

export type Environment = 'dev' | 'staging' | 'prod'
export type Source = '1password' | 'infisical' | 'vercel-production' | 'vercel-preview' | 'repository' | 'ci' | 'runtime'
export type Category = 'active-runtime-secret' | 'restricted-human-runtime' | 'public-configuration' |
  'rotation-candidate' | 'cross-project' | 'unresolved'
export type Equality = 'match' | 'mismatch' | 'unreadable'
export type Observation = {
  source: Source
  environment: Environment
  name: string
  owner: string
  kind: 'secret' | 'restricted' | 'public' | 'rotation' | 'unknown'
  active: boolean
  approvedSurface?: boolean
  observedAt?: string
  path?: string
}
export type Principal = { id: string; kind: 'human' | 'runtime' | 'automation' | 'ci' | 'agent' }
export type ManifestEntry = {
  name: string
  environment: Environment
  owner: string
  category: Category
  authoritativeSource: Source | 'unresolved'
  destinationPath: string
  readers: Principal[]
  effectiveReaders?: Principal[]
  equivalence: Equality
  rotationReceipt?: string
  rotationApproved?: boolean
  sinks: Array<{ name: string; verified: boolean }>
  rollback: string
  onePasswordDisposition: 'retain' | 'delete-after-parity' | 'undecided'
  sourceObservedAt?: string
  ownershipApproved: boolean
}
export type Fixture = { synthetic: true; asOf: string; observations: Observation[]; manifest: ManifestEntry[]; oidc?: SyntheticOidc }
export type SyntheticOidc = {
  synthetic: true
  issuer: string
  audience: string
  subject: string
  expiresAt: number
  now: number
  allowedSubject: string
}

const SOURCES: Source[] = ['1password', 'infisical', 'vercel-production', 'vercel-preview', 'repository', 'ci', 'runtime']
const ENVS: Environment[] = ['dev', 'staging', 'prod']
const RESTRICTED = new Set(['LINKEDIN_COOKIE', 'GMAIL_APP_PASSWORD', 'ADMIN_E2E_EMAIL', 'ADMIN_E2E_PASSWORD'])
const PROJECT = 'portfolio'
const RESTRICTED_PATH = '/portfolio/restricted-human-runtime'
const REGULAR_PATH = '/portfolio'
const MAX_SOURCE_AGE_DAYS = 30
const SINK_SOURCES: Source[] = ['vercel-production', 'vercel-preview', 'ci', 'runtime']

export function extractRepositoryReferenceNames(sourceText: string): string[] {
  const names = new Set<string>()
  for (const pattern of [
    /\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g,
    /\$\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g,
    /\$env\.([A-Z][A-Z0-9_]*)\b/g,
  ]) for (const match of sourceText.matchAll(pattern)) names.add(match[1])
  return [...names].sort()
}

function exactKeys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error('Unsupported reconciliation field.')
}

function reference(name: string) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error('Invalid reference name.')
}

export function compareSyntheticValues(left?: string, right?: string): Equality {
  if (!left || !right) return 'unreadable'
  const first = createHash('sha256').update(left).digest()
  const second = createHash('sha256').update(right).digest()
  try { return timingSafeEqual(first, second) ? 'match' : 'mismatch' }
  finally { first.fill(0); second.fill(0) }
}

export function classify(observation: Observation): Category {
  reference(observation.name)
  if (observation.owner !== PROJECT) return observation.owner === 'unknown' ? 'unresolved' : 'cross-project'
  if ((observation.source === 'ci' || observation.source === 'runtime') && observation.approvedSurface !== true) return 'unresolved'
  if (observation.kind === 'rotation' || /_NEXT$/.test(observation.name)) return 'rotation-candidate'
  if (RESTRICTED.has(observation.name) || observation.kind === 'restricted') return 'restricted-human-runtime'
  if (observation.kind === 'public') {
    if (!observation.name.startsWith('NEXT_PUBLIC_') &&
        /(API_KEY|SECRET|PASSWORD|COOKIE|TOKEN|SIGNING_KEY|WEBHOOK_URL|OAUTH)/.test(observation.name)) return 'unresolved'
    return 'public-configuration'
  }
  if (observation.kind === 'secret' && observation.active) return 'active-runtime-secret'
  return 'unresolved'
}

export function qualifySyntheticOidc(input: SyntheticOidc): 'qualified' | 'rejected' {
  if (input.synthetic !== true || input.issuer !== 'https://token.actions.githubusercontent.com' ||
      input.audience !== 'infisical-portfolio' || !input.allowedSubject ||
      input.allowedSubject.includes('*') || input.subject !== input.allowedSubject ||
      !/^repo:vsillah\/Portfolio:ref:refs\/heads\/[A-Za-z0-9_/-]+$/.test(input.subject) ||
      input.expiresAt <= input.now || input.expiresAt - input.now > 600_000) return 'rejected'
  return 'qualified'
}

export function reconcile(fixture: Fixture) {
  validateFixture(fixture)
  const classified = fixture.observations.map((row) => ({ ...row, category: classify(row) }))
  const counts = Object.fromEntries(SOURCES.map((source) => [source, classified.filter((row) => row.source === source).length]))
  const categories = Object.fromEntries(([
    'active-runtime-secret', 'restricted-human-runtime', 'public-configuration',
    'rotation-candidate', 'cross-project', 'unresolved',
  ] as Category[]).map((category) => [category, classified.filter((row) => row.category === category).length]))
  const blockers: Record<string, number> = {}
  const add = (reason: string) => { blockers[reason] = (blockers[reason] || 0) + 1 }
  const required = new Set(classified.filter((row) =>
    row.category === 'active-runtime-secret' || row.category === 'restricted-human-runtime',
  ).map((row) => `${row.environment}:${row.name}`))
  const manifestKeys = new Set<string>()
  let ready = 0
  const asOf = Date.parse(fixture.asOf)

  for (const row of fixture.manifest) {
    const id = `${row.environment}:${row.name}`
    if (manifestKeys.has(id)) { add('duplicate-manifest-entry'); continue }
    manifestKeys.add(id)
    const reasons = new Set<string>()
    if (!required.has(id)) reasons.add('unmatched-or-ineligible-entry')
    if (classified.some((item) => item.environment === row.environment && item.name === row.name &&
        item.category === 'restricted-human-runtime') && row.category !== 'restricted-human-runtime') reasons.add('category-downgrade')
    if (!classified.some((item) => item.source === 'infisical' && item.environment === row.environment &&
        item.name === row.name && item.path === row.destinationPath)) reasons.add('missing-destination-secret')
    if (row.owner !== PROJECT || !row.ownershipApproved || !SOURCES.includes(row.authoritativeSource as Source)) reasons.add('ambiguous-owner')
    if (row.category !== 'active-runtime-secret' && row.category !== 'restricted-human-runtime') reasons.add('ineligible-category')
    const expected = row.category === 'restricted-human-runtime' ? RESTRICTED_PATH : REGULAR_PATH
    if (row.destinationPath !== expected) reasons.add('destination-mismatch')
    if (row.readers.length === 0 || (row.category === 'restricted-human-runtime' &&
        (!row.effectiveReaders || row.effectiveReaders.length === 0))) reasons.add('unverified-effective-policy')
    for (const reader of [...row.readers, ...(row.effectiveReaders || [])]) {
      if (!reader.id || reader.id.includes('*') || reader.id === 'portfolio-automation-readonly' ||
          (row.category === 'restricted-human-runtime' && reader.kind !== 'human' && reader.kind !== 'runtime')) reasons.add('overprivileged-reader')
    }
    if (!['match', 'mismatch'].includes(row.equivalence) ||
        (row.equivalence === 'mismatch' && (!row.rotationReceipt || row.rotationApproved !== true))) reasons.add('unproven-value-parity')
    if (row.sinks.length === 0 || row.sinks.some((sink) => !sink.name || !sink.verified)) reasons.add('unverified-sink')
    const observedSinks = classified.filter((item) => item.environment === row.environment &&
      item.name === row.name && SINK_SOURCES.includes(item.source)).map((item) => item.source)
    if (observedSinks.some((source) => !row.sinks.some((sink) => sink.name === source && sink.verified))) reasons.add('unverified-sink')
    if (typeof row.rollback !== 'string' || !row.rollback.trim() ||
        !['retain', 'delete-after-parity'].includes(row.onePasswordDisposition)) reasons.add('rollback-or-retention-undecided')
    if (!row.sourceObservedAt || asOf - Date.parse(row.sourceObservedAt) > MAX_SOURCE_AGE_DAYS * 86400_000 ||
        Date.parse(row.sourceObservedAt) > asOf || Number.isNaN(Date.parse(row.sourceObservedAt))) reasons.add('stale-source')
    if (reasons.size === 0) ready += 1
    else for (const reason of reasons) add(reason)
  }
  for (const key of required) if (!manifestKeys.has(key)) add('missing-active-secret')
  if (classified.some((row) => row.category === 'unresolved')) add('unresolved-observation')
  const oidc = fixture.oidc ? qualifySyntheticOidc(fixture.oidc) : 'not-qualified'
  if (oidc !== 'qualified') add('oidc-not-qualified')

  return {
    synthetic: true as const,
    sourceCounts: counts,
    categoryCounts: categories,
    manifest: { total: fixture.manifest.length, ready, blocked: fixture.manifest.length - ready },
    blockers,
    oidc,
    syntheticGatePass: Object.keys(blockers).length === 0 && required.size > 0,
  }
}

export function validateFixture(input: Fixture) {
  if (input.synthetic !== true || !Array.isArray(input.observations) || !Array.isArray(input.manifest) ||
      Number.isNaN(Date.parse(input.asOf))) throw new Error('Synthetic metadata fixture required.')
  exactKeys(input as unknown as Record<string, unknown>, ['synthetic', 'asOf', 'observations', 'manifest', 'oidc'])
  for (const row of input.observations) {
    exactKeys(row as unknown as Record<string, unknown>, ['source', 'environment', 'name', 'owner', 'kind', 'active', 'approvedSurface', 'observedAt', 'path'])
    if (!SOURCES.includes(row.source) || !ENVS.includes(row.environment) || typeof row.active !== 'boolean') throw new Error('Invalid observation metadata.')
    reference(row.name)
  }
  for (const row of input.manifest) {
    exactKeys(row as unknown as Record<string, unknown>, ['name', 'environment', 'owner', 'category', 'authoritativeSource', 'destinationPath', 'readers', 'effectiveReaders', 'equivalence', 'rotationReceipt', 'rotationApproved', 'sinks', 'rollback', 'onePasswordDisposition', 'sourceObservedAt', 'ownershipApproved'])
    reference(row.name)
    if (!ENVS.includes(row.environment) || !Array.isArray(row.readers) || !Array.isArray(row.sinks)) throw new Error('Invalid manifest metadata.')
    for (const reader of row.readers) exactKeys(reader as unknown as Record<string, unknown>, ['id', 'kind'])
    if (row.effectiveReaders) for (const reader of row.effectiveReaders) exactKeys(reader as unknown as Record<string, unknown>, ['id', 'kind'])
    for (const sink of row.sinks) exactKeys(sink as unknown as Record<string, unknown>, ['name', 'verified'])
  }
  if (input.oidc) exactKeys(input.oidc as unknown as Record<string, unknown>, ['synthetic', 'issuer', 'audience', 'subject', 'expiresAt', 'now', 'allowedSubject'])
}

if (process.argv[1]?.endsWith('infisical-cutover-reconcile.ts')) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== '--synthetic-fixture') throw new Error('Only --synthetic-fixture <path> is supported.')
    const fixture = JSON.parse(readFileSync(process.argv[3], 'utf8')) as Fixture
    console.log(JSON.stringify(reconcile(fixture), null, 2))
  } catch {
    console.error('Synthetic reconciliation failed; no input content was emitted.')
    process.exitCode = 1
  }
}
