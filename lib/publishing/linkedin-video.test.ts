import { describe, expect, it, vi } from 'vitest'
const from = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from } }))
import { publishToLinkedIn } from './linkedin'
import {
  LINKEDIN_VIDEOS_ADAPTER_VERSION,
  LINKEDIN_VIDEOS_API_VERSION,
  buildFinalizeVideoUploadRequest,
  buildInitializeVideoUploadRequest,
  inspectEligibleLinkedInVideo,
  inspectLinkedInVideoCapability,
} from './linkedin-video'

it('fails closed before database or network calls for a video payload', async () => {
  const network = vi.spyOn(globalThis, 'fetch')
  expect(await publishToLinkedIn({ contentId: 'id', postText: 'copy', videoUrl: 'https://example.invalid/video.mp4', releaseClaimId: 'claim' })).toMatchObject({ success: false, error: expect.stringContaining('Videos API') })
  expect(from).not.toHaveBeenCalled(); expect(network).not.toHaveBeenCalled(); network.mockRestore()
})

it('does not publish text if the caller omits the attached canonical video', async () => {
  const q: any = { select: () => q, eq: () => q, single: async () => ({ data: { video_url: 'video.mp4' } }) }
  from.mockReturnValue(q)
  const network = vi.spyOn(globalThis, 'fetch')
  expect(await publishToLinkedIn({ contentId: 'id', postText: 'copy', releaseClaimId: 'claim' })).toMatchObject({ success: false, error: expect.stringContaining('do not fall back') })
  expect(network).not.toHaveBeenCalled(); network.mockRestore()
})

describe('LinkedIn Videos API capability contract', () => {
  it('keeps the capability blocked until adapter and permission evidence are verified', () => {
    const readiness = inspectLinkedInVideoCapability({
      ownerType: 'member',
      ownerUrn: 'urn:li:person:123',
      enabled: false,
      executionEnabled: false,
      grantedPermissions: [],
      permissionReceiptStatus: 'missing',
    })

    expect(readiness.qualified).toBe(false)
    expect(readiness.executionEnabled).toBe(false)
    expect(readiness.blockers).toEqual(expect.arrayContaining([
      'Videos API adapter version is not qualified.',
      'Videos API adapter is disabled.',
      'Required LinkedIn permission w_member_social is not present.',
      'LinkedIn video-post permission receipt is not verified.',
    ]))
  })

  it('recognizes qualified metadata without enabling execution', () => {
    const readiness = inspectLinkedInVideoCapability({
      adapterVersion: LINKEDIN_VIDEOS_ADAPTER_VERSION,
      ownerType: 'member',
      ownerUrn: 'urn:li:person:123',
      verifiedOwnerUrn: 'urn:li:person:123',
      enabled: true,
      executionEnabled: false,
      grantedPermissions: ['w_member_social'],
      permissionReceiptStatus: 'verified',
    })

    expect(readiness).toEqual({ qualified: true, executionEnabled: false, blockers: [] })
  })

  it('builds the initialize request without accepting or exposing a token', () => {
    const request = buildInitializeVideoUploadRequest({
      ownerUrn: 'urn:li:person:123',
      fileSizeBytes: 1_000_000,
      uploadCaptions: true,
      uploadThumbnail: true,
    })

    expect(request).toMatchObject({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/videos?action=initializeUpload',
      headers: {
        'Linkedin-Version': LINKEDIN_VIDEOS_API_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: { initializeUploadRequest: {
        owner: 'urn:li:person:123', fileSizeBytes: 1_000_000,
        uploadCaptions: true, uploadThumbnail: true,
      } },
    })
    expect(JSON.stringify(request)).not.toContain('token')
  })

  it('builds finalize requests in the exact uploaded-part order', () => {
    const request = buildFinalizeVideoUploadRequest({
      videoUrn: 'urn:li:video:abc',
      uploadToken: 'synthetic-upload-token',
      uploadedPartIds: ['etag-1', 'etag-2'],
    })

    expect(request.body).toEqual({ finalizeUploadRequest: {
      video: 'urn:li:video:abc',
      uploadToken: 'synthetic-upload-token',
      uploadedPartIds: ['etag-1', 'etag-2'],
    } })
    expect(request.headers['X-Restli-Protocol-Version']).toBe('2.0.0')
  })

  it('qualifies one exact archived MP4 without downloading or uploading it', () => {
    const result = inspectEligibleLinkedInVideo({
      contentId: '0085c317-2902-42e6-81cc-c9dc8d23028f',
      archiveReference: 'portfolio-video:123e4567-e89b-12d3-a456-426614174000',
      fileType: 'video/mp4',
      fileSizeBytes: 1_000_000,
      durationMs: 30_000,
      sha256: 'a'.repeat(64),
      mediaReviewApproved: true,
    })

    expect(result).toEqual({ eligible: true, blockers: [] })
  })

  it('rejects an unarchived or unreviewed video before an execution boundary', () => {
    const result = inspectEligibleLinkedInVideo({
      contentId: '0085c317-2902-42e6-81cc-c9dc8d23028f',
      archiveReference: 'https://video.example.invalid/a.mp4',
      fileType: 'video/mp4',
      fileSizeBytes: 1_000_000,
      durationMs: 30_000,
      sha256: 'not-a-hash',
      mediaReviewApproved: false,
    })

    expect(result.eligible).toBe(false)
    expect(result.blockers).toEqual(expect.arrayContaining([
      'Video must use a private Portfolio archive reference.',
      'Video SHA-256 is missing or malformed.',
      'Video media review is not approved for this exact asset.',
    ]))
  })

  it('rejects unsafe request inputs before any execution boundary', () => {
    expect(() => buildInitializeVideoUploadRequest({ ownerUrn: 'urn:li:person:123', fileSizeBytes: 74_999 })).toThrow(/size/)
    expect(() => buildFinalizeVideoUploadRequest({ videoUrn: 'not-a-video-urn', uploadToken: 'token', uploadedPartIds: ['etag'] })).toThrow(/URN/)
    expect(() => buildFinalizeVideoUploadRequest({ videoUrn: 'urn:li:video:abc', uploadToken: 'token', uploadedPartIds: [] })).toThrow(/part identifiers/)
  })
})
