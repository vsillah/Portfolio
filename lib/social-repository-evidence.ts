import { reviewTime, timestamp, fingerprint } from './social-calendar-five-reviews'
import { isDeepStrictEqual } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildApprovedSourceProjection, type SocialTopicSourceProjection } from '@/lib/social-topic-source-receipts'

export function approvedRepositoryEvidenceProjections(approvedAt: string): SocialTopicSourceProjection[] {
  return [
    buildApprovedSourceProjection({
      sourceGroup: 'repository_documents',
      sourceKind: 'approved_repository_implementation',
      sourceId: 'portfolio:agent-operations-control-plane',
      productIdentity: 'portfolio',
      lifecycleStage: 'production_deployed',
      label: 'Portfolio',
      approvedSummary: 'Portfolio is AmaduTown\'s operating product for coordinated agents, source evidence, permission boundaries, human decisions, content calendars, and receipt-backed execution gates.',
      privacyClassification: 'public_safe',
      provenance: 'portfolio_repository:app/admin/agents:lib/social-content-decision-receipts.ts:approved_product_evidence',
      approvedAt,
      approvedBy: 'portfolio_repository_review',
      observedAt: approvedAt,
      metadata: {
        topic_identities: [
          'agentic_operating_systems',
          'governed_agent_operations',
          'human_gated_agent_execution',
          'multi_agent_orchestration',
        ],
        repository_paths: [
          'app/admin/agents/coordination/page.tsx',
          'lib/social-content-decision-receipts.ts',
          'lib/agent-organization.ts',
        ],
        approved_summary_only: true,
        raw_private_content_included: false,
      },
    }),
    buildApprovedSourceProjection({
      sourceGroup: 'repository_documents',
      sourceKind: 'approved_repository_implementation',
      sourceId: 'portfolio:memory-calendar-and-evidence-plane',
      productIdentity: 'portfolio',
      lifecycleStage: 'production_deployed',
      label: 'Portfolio',
      approvedSummary: 'Portfolio connects a local-first Open Brain, source lineage, just-in-time content preparation, and fail-closed review states so agents can work over time without silently gaining authority.',
      privacyClassification: 'public_safe',
      provenance: 'portfolio_repository:lib/open-brain.ts:lib/social-content-calendar.ts:approved_product_evidence',
      approvedAt,
      approvedBy: 'portfolio_repository_review',
      observedAt: approvedAt,
      metadata: {
        topic_identities: [
          'agentic_operating_systems',
          'agent_memory',
          'long_horizon_agents',
          'governed_agent_operations',
        ],
        repository_paths: [
          'lib/open-brain.ts',
          'lib/social-content-calendar.ts',
          'lib/social-calendar-preparation.ts',
        ],
        approved_summary_only: true,
        raw_private_content_included: false,
      },
    }),
    buildApprovedSourceProjection({
      sourceGroup: 'repository_documents',
      sourceKind: 'approved_repository_document',
      sourceId: 'docs/jev-shadow/README.md',
      productIdentity: 'jev',
      lifecycleStage: 'insight',
      label: 'Jev',
      approvedSummary: 'The approved Jev capability packet documents a provider-gated decision adapter, privacy constraints, mock-only qualification, and a HOLD boundary for live provider use.',
      privacyClassification: 'public_safe',
      provenance: 'portfolio_repository:docs/jev-shadow/README.md:approved_capability_packet',
      approvedAt,
      approvedBy: 'portfolio_repository_review',
      observedAt: approvedAt,
      metadata: {
        topic_identities: ['governed_capability_analysis', 'provider_gated_ai', 'privacy_safe_evaluation'],
        repository_path: 'docs/jev-shadow/README.md',
        approved_summary_only: true,
        raw_private_content_included: false,
      },
    }),
    buildApprovedSourceProjection({
      sourceGroup: 'repository_documents',
      sourceKind: 'approved_repository_implementation',
      sourceId: 'lib/engagement-shadow/benchmark.ts',
      productIdentity: 'jev',
      lifecycleStage: 'in_development',
      label: 'Jev',
      approvedSummary: 'Portfolio contains a bounded Jev-shaped evaluation harness that records provider gates and safe review outcomes without activating live Jev calls.',
      privacyClassification: 'public_safe',
      provenance: 'portfolio_repository:lib/engagement-shadow/benchmark.ts:approved_implementation_evidence',
      approvedAt,
      approvedBy: 'portfolio_repository_review',
      observedAt: approvedAt,
      metadata: {
        topic_identities: ['governed_capability_analysis', 'provider_gated_ai'],
        repository_path: 'lib/engagement-shadow/benchmark.ts',
        approved_summary_only: true,
        raw_private_content_included: false,
      },
    }),
  ]
}

// Build the expected bytes from the reviewed catalog. Never use its caller's
// time as approval or observation evidence in a live collection.
export function matchesRepositoryApproval(row: SocialTopicSourceProjection, now: string) {
  const expected = approvedRepositoryEvidenceProjections(now).find(item => item.receipt_id === row.receipt_id)
  if (!expected || ![row.observed_at, row.approved_at, now].every(t => timestamp.safeParse(t).success)
    || !(reviewTime(row.observed_at) <= reviewTime(row.approved_at) && reviewTime(row.approved_at) <= reviewTime(now))) return false
  const { recurring_priority: _priority, ...metadata } = row.metadata ?? {}
  return Object.entries(expected).every(([key, value]) =>
    key === 'approved_at' || key === 'observed_at'
    || isDeepStrictEqual(key === 'metadata' ? metadata : row[key as keyof SocialTopicSourceProjection], value))
}

// The catalog check covers static fields. Pin the two remaining instants
// without coupling approval to unrelated recurring priority decisions.
export function repositoryTimes(rows: SocialTopicSourceProjection[]) {
  return fingerprint(rows.map(({ receipt_id, approved_at, observed_at }) => ({ receipt_id, approved_at, observed_at }))
    .sort((a, b) => a.receipt_id.localeCompare(b.receipt_id)))
}

export async function registeredRepositoryEvidence(admin: SupabaseClient, now: string) {
  const ids = approvedRepositoryEvidenceProjections(now).map(row => row.receipt_id)
  const { data, error } = await admin.from('social_topic_source_receipts').select('*').in('receipt_id', ids)
  if (error || !Array.isArray(data)) throw Error('repository_approval_read_failed')
  const rows = (data as SocialTopicSourceProjection[]).filter(row => matchesRepositoryApproval(row, now))
  return { rows, missing: ids.length - rows.length }
}
