/**
 * Non-executing LinkedIn Videos API adapter contract.
 *
 * This module only validates capability metadata and prepares the two request
 * shapes required by LinkedIn's Videos API. It deliberately does not accept a
 * token, read configuration, or call fetch. A later, separately authorized
 * execution lane must own those side effects.
 */

export const LINKEDIN_VIDEOS_API_ORIGIN = 'https://api.linkedin.com'
export const LINKEDIN_VIDEOS_API_VERSION = '202610'
export const LINKEDIN_VIDEOS_PROTOCOL_VERSION = '2.0.0'
export const LINKEDIN_VIDEOS_ADAPTER_VERSION = 'videos-api-v1'
export const LINKEDIN_MEMBER_VIDEO_PERMISSION = 'w_member_social'
export const LINKEDIN_ORGANIZATION_VIDEO_PERMISSION = 'w_organization_social'

const MIN_VIDEO_BYTES = 75_000
const MAX_VIDEO_BYTES = 500_000_000

export type LinkedInVideoOwnerType = 'member' | 'organization'

export type LinkedInVideoCapability = {
  adapterVersion?: string | null
  enabled?: boolean
  executionEnabled?: boolean
  ownerType: LinkedInVideoOwnerType
  ownerUrn?: string | null
  verifiedOwnerUrn?: string | null
  grantedPermissions?: readonly string[]
  permissionReceiptStatus?: 'verified' | 'unverified' | 'missing'
}

export type LinkedInVideoReadiness = {
  qualified: boolean
  executionEnabled: boolean
  blockers: string[]
}

export type EligibleLinkedInVideo = {
  contentId: string
  archiveReference: string
  fileType: string
  fileSizeBytes: number
  durationMs: number
  sha256: string
  mediaReviewApproved: boolean
}

export type LinkedInVideoEligibility = {
  eligible: boolean
  blockers: string[]
}

export type LinkedInVideoRequest = {
  method: 'POST'
  url: string
  headers: {
    'Content-Type': 'application/json'
    'Linkedin-Version': string
    'X-Restli-Protocol-Version': string
  }
  body: Record<string, unknown>
}

function validOwnerUrn(value: string | null | undefined, ownerType: LinkedInVideoOwnerType): boolean {
  if (!value) return false
  const prefix = ownerType === 'member' ? 'urn:li:person:' : 'urn:li:organization:'
  return value.startsWith(prefix) && value.length > prefix.length
}

function validApiVersion(value: string): boolean {
  return /^\d{6}$/.test(value)
}

function requestHeaders(apiVersion: string): LinkedInVideoRequest['headers'] {
  if (!validApiVersion(apiVersion)) throw new Error('LinkedIn Videos API version must use YYYYMM format.')
  return {
    'Content-Type': 'application/json',
    'Linkedin-Version': apiVersion,
    'X-Restli-Protocol-Version': LINKEDIN_VIDEOS_PROTOCOL_VERSION,
  }
}

/**
 * Evaluates stored capability evidence without contacting LinkedIn.
 * `qualified` means the adapter and permission evidence are complete; it does
 * not authorize execution. Runtime execution remains disabled by default.
 */
export function inspectLinkedInVideoCapability(
  capability: LinkedInVideoCapability,
): LinkedInVideoReadiness {
  const blockers: string[] = []
  const permissions = new Set(capability.grantedPermissions || [])
  const requiredPermission = capability.ownerType === 'member'
    ? LINKEDIN_MEMBER_VIDEO_PERMISSION
    : LINKEDIN_ORGANIZATION_VIDEO_PERMISSION

  if (capability.adapterVersion !== LINKEDIN_VIDEOS_ADAPTER_VERSION) {
    blockers.push('Videos API adapter version is not qualified.')
  }
  if (capability.enabled !== true) blockers.push('Videos API adapter is disabled.')
  if (!validOwnerUrn(capability.ownerUrn, capability.ownerType)) {
    blockers.push('LinkedIn video owner URN is missing or invalid for the configured owner type.')
  }
  if (capability.verifiedOwnerUrn !== capability.ownerUrn) {
    blockers.push('LinkedIn video owner identity has not been verified.')
  }
  if (!permissions.has(requiredPermission)) {
    blockers.push(`Required LinkedIn permission ${requiredPermission} is not present.`)
  }
  if (capability.permissionReceiptStatus !== 'verified') {
    blockers.push('LinkedIn video-post permission receipt is not verified.')
  }

  return {
    qualified: blockers.length === 0,
    executionEnabled: capability.executionEnabled === true,
    blockers,
  }
}

/**
 * Validates one already-produced, privately archived MP4. This is intentionally
 * an identity/metadata check only; it never downloads, uploads, or generates a
 * video.
 */
export function inspectEligibleLinkedInVideo(video: EligibleLinkedInVideo): LinkedInVideoEligibility {
  const blockers: string[] = []
  if (!video.contentId) blockers.push('Video content identity is missing.')
  if (!/^portfolio-video:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(video.archiveReference)) {
    blockers.push('Video must use a private Portfolio archive reference.')
  }
  if (video.fileType.toLowerCase() !== 'video/mp4' && video.fileType.toLowerCase() !== 'mp4') {
    blockers.push('LinkedIn video must be an MP4 asset.')
  }
  if (!Number.isInteger(video.fileSizeBytes) || video.fileSizeBytes < MIN_VIDEO_BYTES || video.fileSizeBytes > MAX_VIDEO_BYTES) {
    blockers.push(`LinkedIn video size must be between ${MIN_VIDEO_BYTES} and ${MAX_VIDEO_BYTES} bytes.`)
  }
  if (!Number.isInteger(video.durationMs) || video.durationMs < 3_000 || video.durationMs > 1_800_000) {
    blockers.push('LinkedIn video duration must be between 3 seconds and 30 minutes.')
  }
  if (!/^[a-f0-9]{64}$/i.test(video.sha256)) blockers.push('Video SHA-256 is missing or malformed.')
  if (video.mediaReviewApproved !== true) blockers.push('Video media review is not approved for this exact asset.')
  return { eligible: blockers.length === 0, blockers }
}

export type InitializeVideoUploadInput = {
  ownerUrn: string
  fileSizeBytes: number
  uploadCaptions?: boolean
  uploadThumbnail?: boolean
}

export function buildInitializeVideoUploadRequest(
  input: InitializeVideoUploadInput,
  apiVersion = LINKEDIN_VIDEOS_API_VERSION,
): LinkedInVideoRequest {
  if (!validOwnerUrn(input.ownerUrn, input.ownerUrn.startsWith('urn:li:person:') ? 'member' : 'organization')) {
    throw new Error('LinkedIn video owner URN is invalid.')
  }
  if (!Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes < MIN_VIDEO_BYTES || input.fileSizeBytes > MAX_VIDEO_BYTES) {
    throw new Error(`LinkedIn video size must be between ${MIN_VIDEO_BYTES} and ${MAX_VIDEO_BYTES} bytes.`)
  }

  return {
    method: 'POST',
    url: `${LINKEDIN_VIDEOS_API_ORIGIN}/rest/videos?action=initializeUpload`,
    headers: requestHeaders(apiVersion),
    body: {
      initializeUploadRequest: {
        owner: input.ownerUrn,
        fileSizeBytes: input.fileSizeBytes,
        uploadCaptions: input.uploadCaptions === true,
        uploadThumbnail: input.uploadThumbnail === true,
      },
    },
  }
}

export type FinalizeVideoUploadInput = {
  videoUrn: string
  uploadToken: string
  uploadedPartIds: readonly string[]
}

export function buildFinalizeVideoUploadRequest(
  input: FinalizeVideoUploadInput,
  apiVersion = LINKEDIN_VIDEOS_API_VERSION,
): LinkedInVideoRequest {
  if (!/^urn:li:video:[^\s]+$/.test(input.videoUrn)) throw new Error('LinkedIn video URN is invalid.')
  if (!input.uploadToken) throw new Error('LinkedIn video upload token is required.')
  if (!input.uploadedPartIds.length || input.uploadedPartIds.some((part) => !part || /\s/.test(part))) {
    throw new Error('LinkedIn video upload part identifiers are required in upload order.')
  }

  return {
    method: 'POST',
    url: `${LINKEDIN_VIDEOS_API_ORIGIN}/rest/videos?action=finalizeUpload`,
    headers: requestHeaders(apiVersion),
    body: {
      finalizeUploadRequest: {
        video: input.videoUrn,
        uploadToken: input.uploadToken,
        uploadedPartIds: [...input.uploadedPartIds],
      },
    },
  }
}
