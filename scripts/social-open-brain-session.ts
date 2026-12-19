import { X509Certificate } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { get } from 'node:https'
import { Socket } from 'node:net'
import { join } from 'node:path'
import { checkServerIdentity, rootCertificates, type TLSSocket } from 'node:tls'
import type { ClientConfig } from 'pg'
import { fingerprint, sha256 } from '../lib/social-calendar-five-reviews'
import { stagingPoolerRoot } from './social-open-brain-session-ca'
import { ownerTarget, syncSocialProjection, type Database } from './social-open-brain-store'

const project = 'xxissfhcdjivuhxwjyhv'
const pool = 'aws-0-us-west-2.pooler.supabase.com'
const management = 'api.supabase.com'
const stagingUrl = 'https://' + project + '.supabase.co'
const blocked = () => Error('Staging session verification failed')

function verifiedPoolerRoot() {
  const root = new X509Certificate(stagingPoolerRoot)
  const now = Date.now()
  // A PEM parser can ignore trailing certificates. Require exactly one root.
  if (root.toString() !== stagingPoolerRoot || !root.ca || !root.checkIssued(root) || !root.verify(root.publicKey)
    || sha256(root.raw) !== '807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa'
    || !(Date.parse(root.validFrom) <= now && now < Date.parse(root.validTo))) throw blocked()
  return stagingPoolerRoot
}

const tls = (host: typeof pool | typeof management) => ({
  ca: host === pool ? [verifiedPoolerRoot()] : [...rootCertificates],
  rejectUnauthorized: true, minVersion: 'TLSv1.2' as const, servername: host,
  checkServerIdentity: (name: string, cert: Parameters<typeof checkServerIdentity>[1]) =>
    name === host ? checkServerIdentity(host, cert) : blocked(),
})

// A public digest, provisioned independently by the host administrator. Never
// take a path or an expected cluster identity from the sync request or the DB.
function independentPin() {
  const root = realpathSync('/etc')
  const dir = lstatSync(root)
  if (!dir.isDirectory() || dir.uid !== 0 || (dir.mode & 0o022)) throw blocked()
  const fd = openSync(join(root, 'portfolio-open-brain-' + project + '.sha256'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const file = fstatSync(fd)
    if (file.uid !== 0 || !file.isFile() || file.nlink !== 1 || (file.mode & 0o022) || file.size > 65) throw blocked()
    const pin = readFileSync(fd, 'utf8')
    if (!/^[a-f0-9]{64}\n?$/.test(pin)) throw blocked()
    return pin.trim()
  } finally { closeSync(fd) }
}

// A new fixed-origin GET per attempt. No supplied proof, URL, redirect,
// proxy agent, cached success or management response body in diagnostics.
async function requireEnforcement() {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  if (!token || /\s/.test(token)) throw blocked()
  const signal = AbortSignal.timeout(5000)
  await new Promise<void>((resolve, reject) => {
    const refuse = () => reject(blocked())
    const req = get({
      hostname: management, port: 443, path: '/v1/projects/' + project + '/ssl-enforcement',
      agent: false, family: 4, signal, ...tls(management),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
    }, res => {
      const stamp = Date.parse(res.headers.date ?? '')
      if (res.statusCode !== 200 || !('authorized' in res.socket) || res.socket.authorized !== true || res.headers.location != null
        || (res.headers.age != null && res.headers.age !== '0')
        || !/^application\/json(?:;|$)/i.test(res.headers['content-type'] ?? '')) {
        res.destroy()
        return refuse()
      }
      let body = ''
      res.on('error', refuse)
      res.on('aborted', refuse)
      res.on('data', chunk => {
        body += chunk
        if (body.length > 8192) { res.destroy(); refuse() }
      })
      res.once('end', () => {
        try {
          const proof = JSON.parse(body)
          const age = Date.now() - stamp
          if (signal.aborted || !res.complete || !(age >= -5000 && age <= 30_000)
            || proof?.currentConfig?.database !== true || proof?.appliedSuccessfully !== true
            || ('intendedConfig' in proof && proof.intendedConfig?.database !== true)
            || ['project_ref','projectRef','ref'].some(k => k in proof && proof[k] !== project)) return refuse()
          resolve()
        } catch { refuse() }
      })
    })
    req.on('error', refuse)
  })
}

function sessionOptions(url: string, ref: string) {
  if (ref !== project || process.env.NEXT_PUBLIC_APP_ENV !== 'staging'
    || process.env.NEXT_PUBLIC_SUPABASE_URL !== stagingUrl
    || (process.env.SUPABASE_URL !== undefined && process.env.SUPABASE_URL !== stagingUrl)
    || (process.env.SUPABASE_PROJECT_REF !== undefined && process.env.SUPABASE_PROJECT_REF !== project)
    || [process.env.NODE_ENV, process.env.APP_ENV, process.env.INFISICAL_ENV].some(v => v && /^(prod|production)$/i.test(v.trim()))
    || Object.keys(process.env).some(k => /^(PG|NODE_PG|(?:NEXT_PUBLIC_)?VERCEL|CI$|GITHUB_ACTIONS$|AWS_LAMBDA_|K_SERVICE$|NODE_TLS_|NODE_EXTRA_CA_CERTS$|SSL_CERT_|SUPABASE_API_URL$|(?:ALL|HTTPS?)_PROXY$)/i.test(k))) throw blocked()
  const target = ownerTarget(url, pool, 'postgres.' + project)
  return {
    ...target, ssl: tls(pool), connectionTimeoutMillis: 5000, query_timeout: 8000,
    // pg passes (port, host) to its stream. Pin IPv4 without replacing the
    // DNS name that pg passes to TLS for SNI and certificate verification.
    stream: () => {
      const socket = new Socket()
      const connect = socket.connect.bind(socket)
      socket.connect = ((port: number, host: string) => {
        if (port !== 5432 || host !== pool) throw blocked()
        return connect({ host, port, family: 4, autoSelectFamily: false })
      }) as typeof socket.connect
      return socket
    },
  } satisfies ClientConfig
}

const identity = `select current_database() as db, session_user as login, current_user as role,
  (select system_identifier::text from pg_control_system()) as cluster,
  pg_backend_pid() as pid, txid_current()::text as tx, ssl, version
  from pg_catalog.pg_stat_ssl where pid=pg_backend_pid()`

// Exact owner, ordinary tables, column contract, RLS, no additional policies,
// per-column grants, or unexpected ACL entries. Never read evidence here.
const tables = `select c.relname, c.relowner='postgres'::regrole and c.relrowsecurity
    and not c.relforcerowsecurity and c.relkind='r' and c.relpersistence='p'
    and not c.relhasrules and not c.relhassubclass
    and exists (select from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0]
      where i.indrelid=c.oid and i.indisprimary and i.indisvalid and i.indnatts=1
        and a.attname=case c.relname when 'social_open_brain_projection' then 'scope' else 'receipt_id' end)
    and not exists (select from pg_policy p where p.polrelid=c.oid)
    and not exists (select from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal)
    and not exists (select from pg_attribute a where a.attrelid=c.oid and a.attacl is not null)
    and not exists (select from aclexplode(c.relacl) g where g.grantee<>c.relowner
      and (g.grantee<>'service_role'::regrole or g.is_grantable))
    and not exists (select from (values ('anon'),('authenticated')) v(name)
      where has_table_privilege(v.name::name,c.oid,'select,insert,update,delete,truncate,references,trigger'))
    and not has_table_privilege('service_role',c.oid,'delete,truncate,references,trigger')
    and (c.relname<>'social_open_brain_projection' or not has_table_privilege('service_role',c.oid,'insert,update'))
    and has_schema_privilege('service_role', n.oid, 'usage')
    and has_schema_privilege(current_user, n.oid, 'usage')
    and (select count(*)=3 from aclexplode(c.relacl) g where g.grantee=c.relowner
      and g.privilege_type in ('SELECT','INSERT','UPDATE')) as protected,
  (select array_agg(privilege_type order by privilege_type) from aclexplode(c.relacl)
    where grantee='service_role'::regrole) as grants,
  (select array_agg(a.attname||':'||a.atttypid::regtype::text||case when a.attnotnull then '' else '?' end order by a.attname)
    from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) as columns
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('social_open_brain_projection','social_topic_source_receipts')
  order by c.relname`
const expected = [
  { relname: 'social_open_brain_projection', protected: true, grants: ['SELECT'],
    columns: ['checked_at:timestamp with time zone','pins:jsonb','scope:text'] },
  { relname: 'social_topic_source_receipts', protected: true, grants: ['INSERT','SELECT','UPDATE'],
    columns: ['approval_status:text','approved_at:timestamp with time zone','approved_by:text','approved_summary:text',
      'created_at:timestamp with time zone','evidence_url:text?','label:text','lifecycle_stage:text','metadata:jsonb',
      'observed_at:timestamp with time zone','privacy_classification:text','product_identity:text','provenance:text',
      'raw_content_included:boolean','receipt_id:text','source_group:text','source_id:text','source_kind:text',
      'summary_sha256:text','updated_at:timestamp with time zone'] },
]

async function verifySession(db: Database, pin: string) {
  await db.query('set local search_path = pg_catalog, pg_temp')
  await db.query("set local lock_timeout = '3s'")
  await db.query("set local statement_timeout = '6s'")
  await db.query("set local idle_in_transaction_session_timeout = '15s'")
  const deadline = performance.now() + 60_000
  const current = async () => {
    const { rows } = await db.query(identity)
    const r = rows[0]
    if (performance.now() > deadline || rows.length !== 1 || r.db !== 'postgres' || r.role !== 'postgres'
      || r.login !== r.role || !Number.isInteger(r.pid) || Number(r.pid) <= 0 || !/^[1-9]\d*$/.test(String(r.tx))
      || r.ssl !== true || !['TLSv1.2', 'TLSv1.3'].includes(String(r.version))) throw blocked()
    return r
  }
  const first = await current()
  const { cluster, db: database, login, role } = first
  if (typeof cluster !== 'string' || !/^[1-9]\d{0,19}$/.test(cluster)
    || fingerprint({ project, cluster, db: database, login, role }) !== pin) throw blocked()
  async function checkSchema() {
    if (fingerprint((await db.query(tables)).rows) !== fingerprint(expected)) throw blocked()
  }
  await checkSchema()
  return async (recheckSchema = false) => {
    if (recheckSchema) await checkSchema()
    if (fingerprint(await current()) !== fingerprint(first)) throw blocked()
  }
}

export async function syncStagingSession(url: string, ref: string, home: string, root: string, approver: string, snapshot: string, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 60 || !/^[0-9a-f]{64}$/.test(snapshot)) throw blocked()
  const options = sessionOptions(url, ref)
  const pin = independentPin()
  const { Client } = await import('pg')
  await requireEnforcement()
  let lost = false
  // pg may queue a startup packet before certificate verification. Release
  // the password only to an authenticated TLS stream for this exact host.
  function checkTransport() {
    const socket = db.connection.stream as TLSSocket & { servername?: string }
    if (lost || socket.destroyed || !socket.encrypted || !socket.authorized || socket.servername !== pool
      || !['TLSv1.2', 'TLSv1.3'].includes(socket.getProtocol() ?? '')) throw blocked()
  }
  const db = new Client({ ...options, password: () => { checkTransport(); return options.password } })
  db.on('error', () => { lost = true })
  try {
    await db.connect()
    checkTransport()
    const verify = async () => {
      const check = await verifySession(db, pin)
      return async (recheckSchema?: boolean) => {
        checkTransport()
        await check(recheckSchema)
      }
    }
    return await syncSocialProjection(db, home, root, approver, () => new Date(), snapshot, { count, verify })
  } finally {
    await new Promise<void>(resolve => {
      const close = setTimeout(() => { db.connection.stream.destroy(); resolve() }, 1000)
      void db.end().catch(() => {}).then(() => { clearTimeout(close); resolve() })
    })
  }
}
