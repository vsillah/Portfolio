import { homedir } from 'node:os'
import { join } from 'node:path'
import { fingerprint } from '../lib/social-calendar-five-reviews'
import { checkProjectionTarget, localSocialProjection, ProjectionCommitUnknown, syncSocialProjection } from './social-open-brain-store'

async function run() {
  const [mode, projectRef, snapshot, count, ...extra] = process.argv.slice(2)
  const { OPEN_BRAIN_HOME, SOCIAL_EVIDENCE_ROOT: root, SOCIAL_APPROVER_ID: approver, SOCIAL_PROJECTION_OWNER_URL: connectionString } = process.env
  if (extra.length || (mode !== 'sync-staging-session' && count !== undefined) || !root || !approver) throw Error()
  const home = OPEN_BRAIN_HOME || join(homedir(), '.open-brain')
  if (mode === 'check' && !projectRef && !snapshot) {
    const { rows, excluded } = localSocialProjection(home, root, approver, new Date())
    return { eligible: rows.length, excluded, changed: false, snapshot: fingerprint({ rows, excluded }) }
  }
  if (!connectionString || !projectRef || !/^[a-f0-9]{64}$/.test(snapshot)) throw Error()
  if (mode === 'sync-staging-session') {
    if (!/^[1-9]\d?$/.test(count)) throw Error()
    const { syncStagingSession } = await import('./social-open-brain-session')
    return syncStagingSession(connectionString, projectRef, home, root, approver, snapshot, Number(count))
  }
  if (mode !== 'sync') throw Error()
  const target = checkProjectionTarget(connectionString, projectRef)
  const { Client } = await import('pg')
  const db = new Client({ ...target, ssl: { rejectUnauthorized: true } })
  await db.connect()
  try {
    return await syncSocialProjection(db, home, root, approver, () => new Date(), snapshot)
  } finally {
    await db.end()
  }
}
run().then(result => {
  console.log(JSON.stringify(result))
  if (result.excluded || ('pinned' in result ? !result.pinned || result.conflicts : !result.eligible)) {
    console.error('Blocked or incomplete. Resolve missing, conflicting or expired local social approvals and verify the target before intake.')
    process.exitCode = 1
  }
}).catch(error => {
  if (error instanceof ProjectionCommitUnknown) {
    console.error('Commit outcome unknown. Stop. Reconcile pins and receipts independently before any further attempt.')
    process.exitCode = 2
    return
  }
  console.error('Projection blocked. Check local evidence, target, owner access and, for staging sessions, current SSL enforcement and the independent database pin.')
  process.exitCode = 1
})
