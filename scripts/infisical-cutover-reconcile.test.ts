import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import {
  classify, compareSyntheticValues, extractRepositoryReferenceNames, qualifySyntheticOidc, reconcile, validateFixture,
  type Fixture, type ManifestEntry, type Observation,
} from './infisical-cutover-reconcile'

const now = Date.parse('2026-11-29T12:00:00Z')
const oidc = {
  synthetic: true as const,
  issuer: 'https://token.actions.githubusercontent.com',
  audience: 'infisical-portfolio',
  subject: 'repo:vsillah/Portfolio:ref:refs/heads/main',
  allowedSubject: 'repo:vsillah/Portfolio:ref:refs/heads/main',
  now,
  expiresAt: now + 300_000,
}
const runtime: Observation = {
  source: 'repository', environment: 'dev', name: 'EXAMPLE_API_KEY',
  owner: 'portfolio', kind: 'secret', active: true,
}
const destination: Observation = { ...runtime, source: 'infisical', path: '/portfolio' }
const restricted: Observation = {
  source: '1password', environment: 'dev', name: 'LINKEDIN_COOKIE',
  owner: 'portfolio', kind: 'restricted', active: true,
}
const restrictedDestination: Observation = { ...restricted, source: 'infisical', path: '/portfolio/restricted-human-runtime' }
const entry: ManifestEntry = {
  name: 'EXAMPLE_API_KEY', environment: 'dev', owner: 'portfolio',
  category: 'active-runtime-secret', authoritativeSource: '1password',
  destinationPath: '/portfolio', readers: [{ id: 'portfolio-local-qa', kind: 'runtime' }],
  equivalence: 'match', sinks: [{ name: 'local-qa', verified: true }],
  rollback: 'restore-previous-sink-binding', onePasswordDisposition: 'retain',
  sourceObservedAt: '2026-11-29T11:00:00Z', ownershipApproved: true,
}
const humanEntry: ManifestEntry = {
  ...entry, name: 'LINKEDIN_COOKIE', category: 'restricted-human-runtime',
  destinationPath: '/portfolio/restricted-human-runtime',
  readers: [{ id: 'portfolio-human-operator', kind: 'human' }],
  effectiveReaders: [{ id: 'portfolio-human-operator', kind: 'human' }],
}

function fixture(overrides: Partial<Fixture> = {}): Fixture {
  return {
    synthetic: true, asOf: '2026-11-29T12:00:00Z',
    observations: [runtime, destination, restricted, restrictedDestination],
    manifest: [entry, humanEntry], oidc, ...overrides,
  }
}

describe('synthetic Infisical cutover reconciliation', () => {
  it('classifies active, restricted, public, rotation, cross-project, and unresolved records', () => {
    expect(classify(runtime)).toBe('active-runtime-secret')
    expect(classify(restricted)).toBe('restricted-human-runtime')
    expect(classify({ ...runtime, name: 'NEXT_PUBLIC_APP_URL', kind: 'public' })).toBe('public-configuration')
    expect(classify({ ...runtime, name: 'CALENDLY_WEBHOOK_SIGNING_KEY', kind: 'public' })).toBe('unresolved')
    expect(classify({ ...runtime, name: 'EXAMPLE_API_KEY_NEXT' })).toBe('rotation-candidate')
    expect(classify({ ...runtime, owner: 'trumpet-trainer' })).toBe('cross-project')
    expect(classify({ ...runtime, owner: 'unknown' })).toBe('unresolved')
    expect(classify({ ...runtime, source: 'ci', approvedSurface: false })).toBe('unresolved')
  })

  it('extracts reference names from repository, GitHub, and n8n syntax without values', () => {
    expect(extractRepositoryReferenceNames('process.env.EXAMPLE_API_KEY; ${{ secrets.CI_TOKEN }}; $env.N8N_WEBHOOK_URL; raw=synthetic-private-sentinel')).toEqual([
      'CI_TOKEN', 'EXAMPLE_API_KEY', 'N8N_WEBHOOK_URL',
    ])
  })

  it('returns only equality status, never values or hashes', () => {
    expect(compareSyntheticValues('synthetic-a', 'synthetic-a')).toBe('match')
    expect(compareSyntheticValues('synthetic-a', 'synthetic-b')).toBe('mismatch')
    expect(compareSyntheticValues('synthetic-a')).toBe('unreadable')
    const result = JSON.stringify(reconcile(fixture()))
    expect(result).not.toContain('synthetic-a')
    expect(result).not.toContain('EXAMPLE_API_KEY')
    expect(result).not.toMatch(/[a-f0-9]{64}/)
  })

  it('requires every active credential and exact Infisical destination', () => {
    expect(reconcile(fixture()).syntheticGatePass).toBe(true)
    expect(reconcile(fixture({ manifest: [entry] })).blockers['missing-active-secret']).toBe(1)
    expect(reconcile(fixture({ observations: [runtime, restricted, restrictedDestination] })).blockers['missing-destination-secret']).toBe(1)
    expect(reconcile(fixture({ observations: [runtime, { ...destination, path: '/wrong' }, restricted, restrictedDestination] })).blockers['missing-destination-secret']).toBe(1)
  })

  it('blocks mismatches without rotation receipt and unreadable parity', () => {
    expect(reconcile(fixture({ manifest: [{ ...entry, equivalence: 'mismatch' }, humanEntry] })).blockers['unproven-value-parity']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, equivalence: 'mismatch', rotationReceipt: 'ROTATION-123' }, humanEntry] })).syntheticGatePass).toBe(false)
    expect(reconcile(fixture({ manifest: [{ ...entry, equivalence: 'mismatch', rotationReceipt: 'ROTATION-123', rotationApproved: true }, humanEntry] })).syntheticGatePass).toBe(true)
    expect(reconcile(fixture({ manifest: [{ ...entry, equivalence: 'unreadable' }, humanEntry] })).syntheticGatePass).toBe(false)
  })

  it('rejects overprivileged restricted readers and ambiguous authority', () => {
    const unsafe = { ...humanEntry, readers: [{ id: 'portfolio-automation-readonly', kind: 'agent' as const }] }
    expect(reconcile(fixture({ manifest: [entry, unsafe] })).blockers['overprivileged-reader']).toBe(1)
    expect(reconcile(fixture({ manifest: [entry, { ...humanEntry, category: 'active-runtime-secret', destinationPath: '/portfolio' }] })).blockers['category-downgrade']).toBe(1)
    expect(reconcile(fixture({ manifest: [entry, { ...humanEntry, effectiveReaders: undefined }] })).blockers['unverified-effective-policy']).toBe(1)
    expect(reconcile(fixture({ manifest: [entry, { ...humanEntry, effectiveReaders: [{ id: 'github-ci', kind: 'ci' }] }] })).blockers['overprivileged-reader']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, ownershipApproved: false }, humanEntry] })).blockers['ambiguous-owner']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, authoritativeSource: 'unresolved' }, humanEntry] })).syntheticGatePass).toBe(false)
  })

  it('blocks stale source, unverified sinks, and undecided rollback or retention', () => {
    expect(reconcile(fixture({ manifest: [{ ...entry, sourceObservedAt: '2026-09-01T00:00:00Z' }, humanEntry] })).blockers['stale-source']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, sinks: [{ name: 'Vercel', verified: false }] }, humanEntry] })).blockers['unverified-sink']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, rollback: '', onePasswordDisposition: 'undecided' }, humanEntry] })).blockers['rollback-or-retention-undecided']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, equivalence: undefined }, humanEntry] } as unknown as Fixture)).blockers['unproven-value-parity']).toBe(1)
    expect(reconcile(fixture({ manifest: [{ ...entry, onePasswordDisposition: undefined }, humanEntry] } as unknown as Fixture)).blockers['rollback-or-retention-undecided']).toBe(1)
    const observedVercel: Observation = { ...runtime, source: 'vercel-preview' }
    expect(reconcile(fixture({ observations: [...fixture().observations, observedVercel] })).blockers['unverified-sink']).toBe(1)
  })

  it('excludes unrelated project records and rotation candidates from transfer readiness', () => {
    const unrelated: Observation = { ...runtime, name: 'TOASTMASTERS_API_KEY', owner: 'toastmasters' }
    const rotation: Observation = { ...runtime, name: 'EXAMPLE_API_KEY_NEXT' }
    const result = reconcile(fixture({ observations: [...fixture().observations, unrelated, rotation] }))
    expect(result.categoryCounts['cross-project']).toBe(1)
    expect(result.categoryCounts['rotation-candidate']).toBe(1)
    expect(result.syntheticGatePass).toBe(true)
  })

  it('qualifies only exact, short-lived synthetic GitHub OIDC claims', () => {
    expect(qualifySyntheticOidc(oidc)).toBe('qualified')
    expect(qualifySyntheticOidc({ ...oidc, allowedSubject: 'repo:vsillah/Portfolio:*' })).toBe('rejected')
    expect(qualifySyntheticOidc({ ...oidc, audience: 'other' })).toBe('rejected')
    expect(qualifySyntheticOidc({ ...oidc, expiresAt: now - 1 })).toBe('rejected')
  })

  it('rejects value-bearing input fields and never echoes their contents', () => {
    const bad = { ...fixture(), observations: [{ ...runtime, value: 'synthetic-secret' }] } as unknown as Fixture
    expect(() => validateFixture(bad)).toThrow('Unsupported reconciliation field.')
    expect(() => reconcile(bad)).toThrow('Unsupported reconciliation field.')
  })

  it('redacts rejected CLI input and emits aggregate synthetic output only', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'infisical-reconcile-test-'))
    const input = path.join(dir, 'fixture.json')
    const script = path.join(__dirname, 'infisical-cutover-reconcile.ts')
    try {
      writeFileSync(input, JSON.stringify({ ...fixture(), observations: [{ ...runtime, value: 'synthetic-private-sentinel' }] }))
      const rejected = spawnSync(process.execPath, ['--import', 'tsx', script, '--synthetic-fixture', input], {
        cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
      })
      expect(rejected.status).toBe(1)
      expect(rejected.stdout).toBe('')
      expect(rejected.stderr).not.toContain('synthetic-private-sentinel')
      writeFileSync(input, JSON.stringify(fixture()))
      const accepted = spawnSync(process.execPath, ['--import', 'tsx', script, '--synthetic-fixture', input], {
        cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
      })
      expect(accepted.status).toBe(0)
      expect(accepted.stdout).not.toContain('EXAMPLE_API_KEY')
      expect(accepted.stdout).not.toContain('LINKEDIN_COOKIE')
      expect(JSON.parse(accepted.stdout).syntheticGatePass).toBe(true)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
