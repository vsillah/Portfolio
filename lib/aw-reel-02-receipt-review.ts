import { createHash } from 'node:crypto'

export const AW_REEL_02_ID = '1a0d1218-a8de-4ee1-9587-bbd66917d389'
export const AW_REEL_02_CANDIDATE_ID = 'AW-REEL-02'
export const AW_REEL_02_SOURCE_COMMIT = 'f58a9fd41745c83681acb60fe74caa2eed66cba5'
export const AW_REEL_02_PACKAGE_RECEIPT_SHA256 = '02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34'
export const AW_REEL_02_MP4_SHA256 = '9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7'
export const AW_REEL_02_THUMBNAIL_SHA256 = '6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95'
export const AW_REEL_02_CLAIM = 'The public Agentified workshop makes missing evidence and an explicit human disposition visible in its L16 audit lesson.'
export const AW_REEL_02_CLAIM_BOUNDARIES = [
  'No real stale-source incident claim',
  'No learner or customer outcome claim',
  'No live-provider behavior claim',
  'No autonomous-agent execution claim',
] as const
export const AW_REEL_02_CONTENT_VERSION = `aw-reel-02:sha256:${AW_REEL_02_PACKAGE_RECEIPT_SHA256}`
export const AW_REEL_02_THUMBNAIL_DIRECTION = 'A'
export const AW_REEL_02_DECISION_IDEMPOTENCY_KEY = `aw-reel-02:${AW_REEL_02_PACKAGE_RECEIPT_SHA256}:privacy`
export const AW_REEL_02_PLATFORM_IDEMPOTENCY_KEY = `aw-reel-02:${AW_REEL_02_PACKAGE_RECEIPT_SHA256}:platform-submission`

export const AW_REEL_02_RECEIPT_KINDS = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'] as const
export type AwReel02ReceiptKind = (typeof AW_REEL_02_RECEIPT_KINDS)[number]

const FINGERPRINTS: Record<AwReel02ReceiptKind, string> = {
  source: '92e17c254f2dc3daf5fa',
  voice: '70f460f8150840920210',
  framework: '4852db70285ed4bffa3a',
  privacy: 'b2a361c97016e6ce8aeb',
  visual: '237eddbeea8f973f240d',
  challenger: '8e217ab0939568375083',
}

export type AwReel02Record = {
  id: string
  status: string
  platform: string
  updated_at: string
  post_text?: string | null
  cta_text?: string | null
  cta_url?: string | null
  youtube_title?: string | null
  youtube_description?: string | null
  video_url?: string | null
  image_url?: string | null
  scheduled_for?: string | null
  published_at?: string | null
  platform_post_id?: string | null
  rag_context: unknown
}

export type AwReel02ReceiptPacket = {
  packet_id: string
  kind: AwReel02ReceiptKind
  evidence: { label: string; value: string }[]
  claim: string
  claim_boundaries: readonly string[]
  content_version: string
  external_execution: false
  blockers: string[]
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function fingerprint(kind: AwReel02ReceiptKind): string {
  return FINGERPRINTS[kind]
}

export function awReel02PacketId(kind: AwReel02ReceiptKind): string {
  return `aw-reel-02-review-packet:${kind}:${fingerprint(kind)}`
}

export function awReel02ReceiptId(kind: AwReel02ReceiptKind): string {
  return `${awReel02PacketId(kind)}:approved`
}

export function awReel02DescriptionSha256(description: string | null | undefined): string {
  return createHash('sha256').update(description ?? '').digest('hex')
}

export function awReel02ExpectedAssetBindings(item: AwReel02Record) {
  const rag = record(item.rag_context)
  const hosting = record(rag?.asset_hosting)
  return {
    videoUrl: string(item.video_url),
    imageUrl: string(item.image_url),
    videoSha256: string(hosting?.video_sha256) || string(rag?.final_mp4_sha256),
    thumbnailSha256: string(hosting?.thumbnail_sha256) || string(rag?.thumbnail_sha256),
  }
}

export function validateAwReel02Record(item: AwReel02Record | null): string[] {
  if (!item) return ['The AW-REEL-02 queue record is unavailable.']
  const rag = record(item.rag_context)
  const hosting = record(rag?.asset_hosting)
  const sideEffects = record(rag?.side_effects)
  const blockers: string[] = []
  if (item.id !== AW_REEL_02_ID || item.status !== 'draft' || item.platform !== 'youtube') blockers.push('The exact draft YouTube record is unavailable or changed.')
  if (string(rag?.candidate_id) !== AW_REEL_02_CANDIDATE_ID) blockers.push('The candidate identity is not AW-REEL-02.')
  if (string(rag?.source_commit) !== AW_REEL_02_SOURCE_COMMIT) blockers.push('The source commit differs from the approved commit.')
  if (string(rag?.package_receipt_sha256) !== AW_REEL_02_PACKAGE_RECEIPT_SHA256) blockers.push('The package receipt differs from the approved receipt.')
  if (string(rag?.claim) !== AW_REEL_02_CLAIM) blockers.push('The approved claim differs.')
  if (JSON.stringify(stringArray(rag?.claim_boundaries)) !== JSON.stringify([...AW_REEL_02_CLAIM_BOUNDARIES])) blockers.push('The claim boundaries differ from the approved boundaries.')
  if (rag?.external_execution_enabled !== false) blockers.push('External execution is not explicitly disabled.')
  if (!sideEffects || Object.values(sideEffects).some((value) => value !== false)) blockers.push('One or more external side-effect locks are open.')
  if (string(hosting?.source_commit) !== AW_REEL_02_SOURCE_COMMIT || string(hosting?.video_sha256) !== AW_REEL_02_MP4_SHA256 || string(hosting?.thumbnail_sha256) !== AW_REEL_02_THUMBNAIL_SHA256) blockers.push('Hosted media bindings differ from the approved hashes or source.')
  if (string(item.video_url) !== string(hosting?.video_url) || string(item.image_url) !== string(hosting?.thumbnail_url)) blockers.push('Queue media URLs are not bound to the verified hosted assets.')
  if (item.scheduled_for || item.published_at || item.platform_post_id) blockers.push('Publication or scheduling activity already exists.')
  return blockers
}

export function buildAwReel02ReceiptPackets(item: AwReel02Record | null): AwReel02ReceiptPacket[] {
  const blockers = validateAwReel02Record(item)
  const bindings = item ? awReel02ExpectedAssetBindings(item) : { videoUrl: '', imageUrl: '', videoSha256: '', thumbnailSha256: '' }
  const evidence: Record<AwReel02ReceiptKind, { label: string; value: string }[]> = {
    source: [
      { label: 'Source commit', value: AW_REEL_02_SOURCE_COMMIT },
      { label: 'Package receipt', value: AW_REEL_02_PACKAGE_RECEIPT_SHA256 },
      { label: 'Approved claim', value: AW_REEL_02_CLAIM },
    ],
    voice: [
      { label: 'Human-QA package', value: 'pass_review_only' },
      { label: 'Customer-facing narration', value: 'No internal production notes' },
      { label: 'Claim boundary', value: 'No learner or customer outcome claim' },
    ],
    framework: [
      { label: 'Content candidate', value: AW_REEL_02_CANDIDATE_ID },
      { label: 'Format', value: 'YouTube Short · 1080×1920 · H.264' },
      { label: 'CTA', value: string(item?.cta_url) || 'https://amadutown.com/agentified' },
    ],
    privacy: [
      { label: 'Privacy boundary', value: 'First-party product evidence only' },
      { label: 'Excluded data', value: 'No private data, credentials, identifiers, or raw operational records' },
      { label: 'External execution', value: 'Disabled' },
    ],
    visual: [
      { label: 'MP4 SHA-256', value: AW_REEL_02_MP4_SHA256 },
      { label: 'Thumbnail SHA-256', value: AW_REEL_02_THUMBNAIL_SHA256 },
      { label: 'Video URL', value: bindings.videoUrl },
      { label: 'Thumbnail URL', value: bindings.imageUrl },
    ],
    challenger: [
      { label: 'Claim hold', value: 'No real stale-source incident claim' },
      { label: 'Provider hold', value: 'No live-provider behavior claim' },
      { label: 'Publication boundary', value: 'Review-only until the separate YouTube gate' },
    ],
  }
  return AW_REEL_02_RECEIPT_KINDS.map((kind) => ({
    packet_id: awReel02PacketId(kind),
    kind,
    evidence: evidence[kind],
    claim: AW_REEL_02_CLAIM,
    claim_boundaries: AW_REEL_02_CLAIM_BOUNDARIES,
    content_version: AW_REEL_02_CONTENT_VERSION,
    external_execution: false,
    blockers: [...blockers],
  }))
}

export function awReel02ApprovedPacketIds(): string[] {
  return AW_REEL_02_RECEIPT_KINDS.map(awReel02PacketId)
}
