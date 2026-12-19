import { assertCalendarBudget, CalendarSpendBlocked } from './social-calendar-budget'
import { readRoleSigner } from './social-calendar-signer'
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs'

async function run() {
  assertCalendarBudget()
  const [mode, calendarId, ...args] = process.argv.slice(2)
  if (mode === 'resume-facebook') {
    const [controlId, version] = args
    if (!calendarId || !controlId || !version || args.length !== 2) throw Error()
    const { resumeFacebookProduction } = await import('../lib/social-calendar-coordination')
    const result = await resumeFacebookProduction(calendarId, controlId, version)
    if (result.status !== 'awaiting_independent_reviews') throw Error()
    console.log(JSON.stringify({ status: result.status, independent_reviews: 0, publishing: false }))
    return
  }
  const [receiptId, agent, prior, output, ...extra] = args
  const { SOCIAL_AGENT_SIGNING_KEY_FILE: key, SOCIAL_PRODUCTION_MODEL: model } = process.env
  if (mode !== 'advance' || !key || !model || !output || extra.length) throw Error()
  const { advanceProduction } = await import('./social-calendar-production-worker')
  const previous = prior === '-' ? null : JSON.parse(readFileSync(prior, 'utf8'))
  if (previous?.coordination_id) throw Error()
  const signer = readRoleSigner(key)
  // Reserve a private destination before any chargeable operation. An empty
  // file is an incomplete attempt and must never be used as a predecessor.
  const fd = openSync(output, 'wx', 0o600)
  try {
    const reference = await advanceProduction(calendarId, receiptId, previous, agent, signer, model)
    writeFileSync(fd, JSON.stringify(reference))
    console.log(JSON.stringify({ stages: reference.run_ids.length, independent_reviews: 0, publishing: false }))
  } finally { closeSync(fd) }
}
run().catch(error => {
  console.error(error instanceof CalendarSpendBlocked ? error.message : 'Blocked. Check the calendar work item, approved evidence, saved copy, Agent Ops identity and prior run. Never retry an unresolved run.')
  process.exitCode = 1
})
