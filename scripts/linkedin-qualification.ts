import { Client } from 'pg'
import { loadAuthority, readIntake } from './linkedin-qualification-authority'
import { qualify } from './linkedin-qualification-transaction'

async function main() {
  const [mode, directory, ...extra] = process.argv.slice(2)
  if (!['preflight', 'dry-run', 'apply'].includes(mode) || !directory || extra.length) throw Error('Invalid arguments')
  const policy = loadAuthority()
  const input = readIntake(policy, directory, mode === 'apply', new Date())
  if (mode === 'preflight') return { files_verified: true, committed: false, external_execution: false }
  const db = new Client({ ...policy.database, ssl: { rejectUnauthorized: true } })
  await db.connect()
  try {
    return await qualify(db, input)
  } finally {
    await db.end()
  }
}

// Never forward validation details, database errors, private paths or records.
main().then(result => console.log(JSON.stringify(result))).catch(() => {
  console.error('Qualification stopped. Verify authority, evidence, locks and exact saved versions. Check transaction status before retrying.')
  process.exitCode = 1
})
