import { assertCalendarBudget, CalendarSpendBlocked } from './social-calendar-budget'
import { createServer } from 'node:net'
import { z } from 'zod'
import { REVIEW_SEQUENCE } from '../lib/social-calendar-five-reviews'
import { stagingTarget } from '../lib/social-calendar-production'
import { readRoleFrame, roleSocket } from '../lib/social-calendar-role-transport'
import { readRoleSigner } from './social-calendar-signer'

// One isolated runtime, one role, one request. Never load a key in the
// calendar process. The worker verifies the active persisted turn itself.
async function serve() {
  assertCalendarBudget()
  const [name, ...extra] = process.argv.slice(2)
  const role = z.enum(REVIEW_SEQUENCE).parse(name)
  const { SOCIAL_AGENT_SIGNING_KEY_FILE: key, SOCIAL_PRODUCTION_MODEL: model,
    SOCIAL_CALENDAR_TARGET_ID: id, SOCIAL_CALENDAR_RECEIPT_ID: receipt } = process.env
  if (extra.length || !key || !model || !id || !receipt || !stagingTarget(id, receipt)) throw Error()
  const path = roleSocket(role)
  process.umask(0o077)
  let consumed = false
  const server = createServer({ allowHalfOpen: true }, async socket => {
    if (consumed) return socket.destroy()
    consumed = true
    clearTimeout(idle)
    server.close()
    try {
      const ref = await readRoleFrame(socket, 5_000)
      if (socket.destroyed || !ref.coordination_id || ref.receipt_id !== receipt
        || REVIEW_SEQUENCE[ref.run_ids.length] !== role) throw Error()
      const { advanceProduction } = await import('./social-calendar-production-worker')
      const next = await advanceProduction(id, receipt, ref, role, readRoleSigner(key), model)
      socket.end(JSON.stringify(next))
    } catch {
      process.exitCode = 1
      socket.destroy()
    }
  })
  const idle = setTimeout(() => { server.close(); process.exitCode = 1 }, 600_000)
  server.maxConnections = 1
  server.on('error', () => { clearTimeout(idle); process.exitCode = 1 })
  server.listen(path)
}
serve().catch(error => {
  if (error instanceof CalendarSpendBlocked) console.error(error.message)
  process.exitCode = 1
})
