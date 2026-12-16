import { homedir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import { fingerprint } from '../lib/social-calendar-five-reviews'
import { checkProjectionTarget, localSocialProjection, syncSocialProjection } from './social-open-brain-store'

async function run() {
  const [mode, projectRef, snapshot, ...extra] = process.argv.slice(2)
  const { OPEN_BRAIN_HOME, SOCIAL_EVIDENCE_ROOT: root, SOCIAL_APPROVER_ID: approver, SOCIAL_PROJECTION_OWNER_URL: connectionString } = process.env
  if (extra.length || !root || !approver) throw Error()
  const home = OPEN_BRAIN_HOME || join(homedir(), '.open-brain')
  if (mode === 'check' && !projectRef && !snapshot) {
    const { rows, excluded } = localSocialProjection(home, root, approver, new Date())
    return { eligible: rows.length, excluded, changed: false, snapshot: fingerprint({ rows, excluded }) }
  }
  if (mode !== 'sync' || !connectionString || !projectRef || !/^[a-f0-9]{64}$/.test(snapshot)) throw Error()
  checkProjectionTarget(connectionString, projectRef)
  const db = new Client({ connectionString, ssl: { rejectUnauthorized: true } })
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
}).catch(() => {
  console.error('Projection blocked. Check local registers, evidence root, operator identity, target and owner access.')
  process.exitCode = 1
})
