import { describe, expect, it } from 'vitest'
import { isInstagramCarouselCaptureLocked, projectInstagramCarouselPreflight } from './instagram-carousel-preflight'

const commit = 'a'.repeat(40)
const hash = `sha256:${'b'.repeat(64)}`
const logoHash = `sha256:${'d'.repeat(64)}`
const logoSource = '/amadutown-logo-upscaled.png'
const editableSource = '/review-assets/social-content/synthetic-source.svg'
const editableHash = `sha256:${'f'.repeat(64)}`
const route = '/admin/social-content/synthetic-item'
const claim = 'An agent handoff should show the next owner.'
const binding = {
  route, public_claim: claim, source_commit: commit,
  privacy_fixture: 'synthetic', privacy_receipt: 'synthetic-fixture-v1',
  rights_status: 'cleared', capture_version: 'capture-v1', asset_sha256: hash,
  logo_source: logoSource, logo_source_sha256: logoHash,
  editable_source: editableSource, editable_source_sha256: editableHash,
  instagram_format: 'portrait_4_5', alt_text: 'Synthetic review dashboard with a handoff row.',
  rollback: 'Discard the candidate and restore the previous asset version.',
  expires_at: '2026-12-31T00:00:00.000Z', approved: true,
}
const input = { routes: [{ route, label: 'Synthetic review' }], bindings: [binding], postText: claim, sourceCommit: commit, captureVersion: 'capture-v1', expectedAssetSha256: hash, expectedEditableSource: editableSource, expectedEditableSourceSha256: editableHash, expectedLogoSource: logoSource, expectedLogoSha256: logoHash, now: '2026-11-29T00:00:00.000Z' }

describe('Instagram carousel review-only preflight', () => {
  it.each([
    ['primary Instagram', { platform: 'instagram', target_platforms: ['instagram'] }, true],
    ['secondary Instagram', { platform: 'linkedin', target_platforms: ['linkedin', 'instagram'] }, true],
    ['non-Instagram', { platform: 'linkedin', target_platforms: ['linkedin'] }, false],
  ])('uses the shared capture lock for %s records', (_, item, locked) => {
    expect(isInstagramCarouselCaptureLocked(item)).toBe(locked)
  })

  it('projects a complete synthetic evidence binding without enabling capture', () => {
    expect(projectInstagramCarouselPreflight(input)).toMatchObject({ status: 'ready_for_review', captureEnabled: false, blockers: [] })
  })

  it.each([
    ['wrong route', { routes: [{ route: '/admin/agents/swarm-board', label: 'Wrong' }] }],
    ['private route', { routes: [{ route: '/admin/private/account', label: 'Private' }], bindings: [{ ...binding, route: '/admin/private/account' }] }],
    ['missing binding', { bindings: [] }],
    ['ambiguous binding', { bindings: [binding, binding] }],
    ['mismatched claim', { postText: 'A different claim.' }],
    ['source drift', { sourceCommit: 'c'.repeat(40) }],
    ['hash drift', { bindings: [{ ...binding, asset_sha256: 'sha256:old' }] }],
    ['valid but mismatched hash', { bindings: [{ ...binding, asset_sha256: `sha256:${'c'.repeat(64)}` }] }],
    ['missing editable source', { bindings: [{ ...binding, editable_source: '' }] }],
    ['editable source hash drift', { bindings: [{ ...binding, editable_source_sha256: `sha256:${'e'.repeat(64)}` }] }],
    ['missing logo source', { bindings: [{ ...binding, logo_source: '' }] }],
    ['wrong logo source', { bindings: [{ ...binding, logo_source: '/other.png' }] }],
    ['missing logo hash', { bindings: [{ ...binding, logo_source_sha256: '' }] }],
    ['logo hash drift', { bindings: [{ ...binding, logo_source_sha256: `sha256:${'e'.repeat(64)}` }] }],
    ['version drift', { captureVersion: 'capture-v2' }],
    ['private fixture', { bindings: [{ ...binding, privacy_fixture: 'production' }] }],
    ['missing privacy receipt', { bindings: [{ ...binding, privacy_receipt: '' }] }],
    ['uncleared rights', { bindings: [{ ...binding, rights_status: 'pending' }] }],
    ['missing alt text', { bindings: [{ ...binding, alt_text: '' }] }],
    ['missing rollback', { bindings: [{ ...binding, rollback: '' }] }],
    ['stale binding', { now: '2027-01-01T00:00:00.000Z' }],
    ['unapproved binding', { bindings: [{ ...binding, approved: false }] }],
  ])('fails closed on %s', (_, override) => {
    const result = projectInstagramCarouselPreflight({ ...input, ...override })
    expect(result.status).toBe('blocked')
    expect(result.captureEnabled).toBe(false)
    expect(result.blockers.length).toBeGreaterThan(0)
  })
})
