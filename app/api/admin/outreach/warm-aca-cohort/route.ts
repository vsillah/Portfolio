import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import type { WarmOutreachShortlistLead } from '@/lib/warm-outreach-shortlist'
import { buildWarmAcaReview } from '@/lib/warm-outreach-aca-review'
import { buildWarmAcaQaFixture, WARM_ACA_QA_FIXTURE, warmAcaQaFixtureEnabled } from '@/lib/warm-outreach-aca-qa-fixture'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 500
const MAX_COHORT = 10000
type QueueRow = { id: string; contact_submission_id: number; status: string; subject: string | null; created_at: string; channel: string }
type ContactRef = { contact_submission_id: number }
type EvidenceRef = ContactRef & { pain_point_category_id: string | null }
type AuditRef = ContactRef & { status: string }
type CohortBlocker = { code: 'cohort_under_100'; targetCount: 100; eligibleCount: number }

/** Read-only, complete warm cohort for local review. The ordinary leads GET may reconcile state. */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const qaFixture = request.nextUrl.searchParams.get('qa_fixture')
  if (qaFixture !== null) {
    if (qaFixture !== WARM_ACA_QA_FIXTURE || !warmAcaQaFixtureEnabled()) {
      return NextResponse.json({ error: 'Synthetic cohort fixture unavailable.' }, { status: 404 })
    }
    return NextResponse.json({
      review: buildWarmAcaQaFixture(), complete: true, total: 100,
      qa_fixture: { id: WARM_ACA_QA_FIXTURE, synthetic: true, preview_only: true, read_only: true, external_execution_enabled: false },
    }, { headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const contacts: Array<Record<string, unknown> & { id: number }> = []
    for (let offset = 0; offset <= MAX_COHORT; offset += PAGE_SIZE) {
      const { data, error, count } = await supabaseAdmin.from('contact_submissions')
        .select('id,name,email,company,lead_source,lead_score,outreach_status,created_at,linkedin_url,phone_number,message,quick_wins,full_report,rep_pain_points,do_not_contact,removed_at,is_test_data', { count: 'exact' })
        .like('lead_source', 'warm_%')
        .order('id', { ascending: true }).range(offset, offset + PAGE_SIZE - 1)
      if (error) throw error
      if (!data?.length) {
        if (count != null && contacts.length !== count) throw new Error('Warm cohort changed during read')
        break
      }
      contacts.push(...data)
      if (new Set(contacts.map((contact) => contact.id)).size !== contacts.length) throw new Error('Warm cohort changed during read')
      if (data.length < PAGE_SIZE && count != null && contacts.length !== count) throw new Error('Warm cohort changed during read')
      if (contacts.length > MAX_COHORT) return NextResponse.json({ error: 'Warm cohort exceeds review limit; no partial ranking returned.' }, { status: 409 })
      if (data.length < PAGE_SIZE) break
    }

    const leads: WarmOutreachShortlistLead[] = []
    for (let offset = 0; offset < contacts.length; offset += PAGE_SIZE) {
      const chunk = contacts.slice(offset, offset + PAGE_SIZE)
      const ids = chunk.map((row) => row.id)
      const [evidenceResult, auditsResult, sessionsResult, queueResult] = await Promise.all([
        supabaseAdmin.from('pain_point_evidence').select('contact_submission_id,pain_point_category_id', { count: 'exact' }).in('contact_submission_id', ids),
        supabaseAdmin.from('diagnostic_audits').select('contact_submission_id,status', { count: 'exact' }).in('contact_submission_id', ids),
        supabaseAdmin.from('sales_sessions').select('contact_submission_id', { count: 'exact' }).in('contact_submission_id', ids),
        supabaseAdmin.from('outreach_queue').select('id,contact_submission_id,status,subject,created_at,channel', { count: 'exact' }).in('contact_submission_id', ids),
      ])
      if (evidenceResult.error || auditsResult.error || sessionsResult.error || queueResult.error) throw new Error('Warm cohort metadata unavailable')
      for (const result of [evidenceResult, auditsResult, sessionsResult, queueResult]) {
        if ((result.count != null && result.count !== result.data?.length) || (result.count == null && (result.data?.length ?? 0) >= 1000)) throw new Error('Warm cohort metadata incomplete')
      }
      const categories = new Map<number, Set<string>>()
      for (const row of (evidenceResult.data ?? []) as EvidenceRef[]) {
        const set = categories.get(row.contact_submission_id) ?? new Set<string>()
        set.add(row.pain_point_category_id ?? `uncategorized:${row.contact_submission_id}`)
        categories.set(row.contact_submission_id, set)
      }
      const completed = new Set(((auditsResult.data ?? []) as AuditRef[]).filter((row) => row.status === 'completed').map((row) => row.contact_submission_id))
      const conversations = new Set(((sessionsResult.data ?? []) as ContactRef[]).map((row) => row.contact_submission_id))
      const queues = new Map<number, QueueRow[]>()
      for (const row of (queueResult.data ?? []) as QueueRow[]) queues.set(row.contact_submission_id, [...(queues.get(row.contact_submission_id) ?? []), row])
      for (const row of chunk) {
        const messages = queues.get(row.id) ?? []
        const drafts = messages.filter((message) => message.channel === 'email')
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
          .slice(0, 5)
        leads.push({
          id: row.id, name: String(row.name ?? ''), email: typeof row.email === 'string' ? row.email : null,
          company: typeof row.company === 'string' ? row.company : null,
          lead_source: typeof row.lead_source === 'string' ? row.lead_source : null,
          lead_score: typeof row.lead_score === 'number' ? row.lead_score : null,
          outreach_status: typeof row.outreach_status === 'string' ? row.outreach_status : null,
          created_at: String(row.created_at ?? ''), linkedin_url: typeof row.linkedin_url === 'string' ? row.linkedin_url : null,
          phone_number: typeof row.phone_number === 'string' ? row.phone_number : null,
          messages_count: messages.length, messages_sent: messages.filter((message) => message.status === 'sent').length,
          has_reply: messages.some((message) => message.status === 'replied'),
          has_sales_conversation: completed.has(row.id) || conversations.has(row.id),
          evidence_count: categories.get(row.id)?.size ?? 0,
          has_extractable_text: completed.has(row.id) || ['message', 'quick_wins', 'full_report', 'rep_pain_points'].some((field) => typeof row[field] === 'string' && (row[field] as string).trim().length > 0),
          message: typeof row.message === 'string' ? row.message : null,
          quick_wins: typeof row.quick_wins === 'string' ? row.quick_wins : null,
          full_report: typeof row.full_report === 'string' ? row.full_report : null,
          rep_pain_points: typeof row.rep_pain_points === 'string' ? row.rep_pain_points : null,
          do_not_contact: row.do_not_contact === true, removed_at: typeof row.removed_at === 'string' ? row.removed_at : null,
          is_test_data: row.is_test_data === true,
          recent_email_drafts: drafts.map((draft) => ({ id: draft.id, subject: draft.subject, status: draft.status, created_at: draft.created_at })),
        })
      }
    }
    const review = buildWarmAcaReview({ leads, now: new Date().toISOString() })
    if (!review.complete || review.rows.length !== 100 || review.eligibleCohortCount < 100) {
      const blocker: CohortBlocker = { code: 'cohort_under_100', targetCount: 100, eligibleCount: review.eligibleCohortCount }
      return NextResponse.json({ complete: false, blocker }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    }
    return NextResponse.json({ review, complete: true, total: leads.length }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Complete warm cohort unavailable; review ranking withheld.' }, { status: 503 })
  }
}
