// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { randomUUID, X509Certificate } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Duplex } from 'node:stream'
import { createSecureContext, rootCertificates, TLSSocket } from 'node:tls'
import { PGlite } from '@electric-sql/pglite'
import { serialize } from 'pg-protocol'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createOpenBrainProposal, recordOpenBrainSource, reviewOpenBrainProposal } from '../lib/open-brain'
import { fingerprint, sha256 } from '../lib/social-calendar-five-reviews'
import { SOCIAL_SCOPE } from '../lib/social-open-brain'
import { checkProjectionTarget, localSocialProjection, ProjectionCommitUnknown, syncSocialProjection } from './social-open-brain-store'
import { syncStagingSession } from './social-open-brain-session'
import * as rootBundle from './social-open-brain-session-ca'

const mock = vi.hoisted(() => ({
  wire: vi.fn(), get: vi.fn(), connect: vi.fn(), end: vi.fn(), query: vi.fn(), pin: vi.fn(), stat: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: {} }))
vi.mock('node:https', () => ({ get: mock.get }))
vi.mock('pg', () => ({
  Client: class extends EventEmitter {
    constructor(readonly options: unknown) { super(); if (mock.wire.getMockImplementation()) return mock.wire(options) }
    connection = { stream: { encrypted: true, authorized: true, servername: pool, getProtocol: () => 'TLSv1.3' } }
    connect() { return mock.connect(this.options) }
    end = mock.end
    query = mock.query
  },
}))
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    realpathSync: (path: string) => path === '/etc' ? '/synthetic' : fs.realpathSync(path),
    lstatSync: (path: string) => path === '/synthetic' ? { isDirectory: () => true, mode: 0o755, uid: 0 } : fs.lstatSync(path),
    openSync: (path: string) => {
      if (path !== '/synthetic/portfolio-open-brain-xxissfhcdjivuhxwjyhv.sha256') throw Error('Unexpected path')
      return -1
    },
    readFileSync: (path: string | number, encoding: BufferEncoding) => path === -1 ? mock.pin() : fs.readFileSync(path, encoding),
    closeSync: (fd: number) => expect(fd).toBe(-1),
    fstatSync: mock.stat,
  }
})

const project = 'xxissfhcdjivuhxwjyhv'
const pool = 'aws-0-us-west-2.pooler.supabase.com'
const target = 'postgresql://postgres.' + project + ':synthetic%40value@' + pool + ':5432/postgres'
const approver = randomUUID()
const db = new PGlite()
let root: string
let snapshot: string
let commands: string[]
const proof = { appliedSuccessfully: true, currentConfig: { database: true } }
function management(body: unknown, patch: Record<string, unknown> = {}) {
  mock.get.mockImplementation((_options, receive) => {
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200, complete: true, socket: { authorized: true }, destroy: vi.fn(),
      headers: { 'content-type': 'application/json', date: new Date().toUTCString() },
    }, patch)
    receive(res)
    res.emit('data', JSON.stringify(body))
    res.emit('end')
    return new EventEmitter()
  })
}
function syntheticSql(sql: string) {
  commands.push(sql.split(/\s+/).slice(0,3).join(' '))
  // PGlite has no TLS sockets. Substitute only the two synthetic backend
  // observations, leaving actual role, PID, transaction, ACL and RLS checks.
  return sql.replace('pg_catalog.pg_stat_ssl', "(select pg_backend_pid() as pid, true as ssl, 'TLSv1.3' as version) as connection")
    .replace('pg_control_system()', "(select '1234567890' as system_identifier) as control")
}
async function execute(sql: string, args?: unknown[]) {
  return db.query<Record<string, unknown>>(syntheticSql(sql), args)
}
const isLock = (s: string) => s.startsWith('lock table') || s.includes('pg_advisory_xact_lock')
const run = (url = target, ref = project, count = 1) => syncStagingSession(url, ref, root, root, approver, snapshot, count)
async function state() {
  return (await db.query(`select (select count(*)::int from social_topic_source_receipts) as receipts,
    (select count(*)::int from social_open_brain_projection) as heads`)).rows[0]
}
beforeAll(async () => {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  for (const name of ['20261010153000_social_topic_source_coverage','20261216020000_social_open_brain_projection'])
    await db.exec(readFileSync('supabase/migrations/' + name + '.sql','utf8'))
})
afterAll(() => db.close())
beforeEach(async () => {
  vi.resetAllMocks()
  for (const key of Object.keys(process.env)) {
    if (/^(PG|NODE_PG|VERCEL|CI$|GITHUB_ACTIONS$|NODE_TLS_|NODE_EXTRA_CA_CERTS$|SSL_CERT_|SUPABASE_|(?:ALL|HTTPS?)_PROXY$|APP_ENV$|INFISICAL_ENV$)/i.test(key)) vi.stubEnv(key, undefined)
  }
  mock.stat.mockReturnValue({ uid: 0, isFile: () => true, nlink: 1, size: 64, mode: 0o644 })
  mock.pin.mockReturnValue(fingerprint({ project, cluster: '1234567890', db: 'postgres', role: 'postgres', login: 'postgres' }))
  mock.end.mockResolvedValue(undefined)
  mock.query.mockImplementation(execute)
  commands = []
  vi.stubEnv('SUPABASE_ACCESS_TOKEN', 'synthetic')
  vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'staging')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://' + project + '.supabase.co')
  management(proof)
  await db.exec('truncate social_topic_source_receipts, social_open_brain_projection')
  root = mkdtempSync(join(tmpdir(), 'staging-session-'))
  writeFileSync(join(root, 'artifact'), 'Synthetic')
  const source = await recordOpenBrainSource({ id: 'synthetic', kind: 'creative_project', privacyTier: 'public_safe',
    title: 'Test', path: 'artifact', summary: 'Local material', confidence: 1 }, root)
  const body = JSON.stringify({ scope: SOCIAL_SCOPE, product: 'portfolio', summary: 'Approved public evidence.',
    artifact_sha256: sha256('Synthetic'), source_sha256: fingerprint(source) })
  const proposal = await createOpenBrainProposal({ kind: 'fact', title: 'Test', body, sourceIds: [source.id],
    privacyTier: 'public_safe', reason: 'Test decision' }, root)
  await reviewOpenBrainProposal(proposal.id, 'approved', 'Approved public use', approver, root)
  snapshot = fingerprint(localSocialProjection(root, root, approver, new Date()))
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }) })

function expectPoolerTrust(ca: string[]) {
  expect(ca).toHaveLength(1)
  const cert = new X509Certificate(ca[0])
  expect(cert.toString()).toBe(ca[0])
  expect(cert.ca).toBe(true)
  expect(sha256(cert.raw)).toBe('807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa')
}

it.each(['different root', 'extra root', 'malformed', 'non-CA', 'not yet valid', 'expired'])(
  'blocks a %s pooler certificate before management or pg access', async reason => {
    const cert = new X509Certificate(rootBundle.stagingPoolerRoot)
    if (reason === 'not yet valid' || reason === 'expired') {
      vi.spyOn(Date, 'now').mockReturnValue(reason === 'expired' ? Date.parse(cert.validTo) : Date.parse(cert.validFrom) - 1)
    } else if (reason === 'non-CA') {
      vi.spyOn(X509Certificate.prototype, 'ca', 'get').mockReturnValue(false)
    } else {
      const other = rootCertificates.map(pem => new X509Certificate(pem)).find(x =>
        x.ca && x.checkIssued(x) && x.verify(x.publicKey) && x.fingerprint256 !== cert.fingerprint256
        && Date.parse(x.validFrom) <= Date.now() && Date.now() < Date.parse(x.validTo))!
      const replacement = reason === 'extra root' ? cert.toString() + other.toString()
        : reason === 'different root' ? other.toString() : 'invalid'
      vi.spyOn(rootBundle, 'stagingPoolerRoot', 'get').mockReturnValue(replacement)
    }
    await expect(run()).rejects.toThrow()
    expect(mock.get).not.toHaveBeenCalled()
    expect(mock.connect).not.toHaveBeenCalled()
  })

it('requires an exact raw route, qualified tenant, staging runtime and independently protected pin', async () => {
  expect(() => checkProjectionTarget(target, project)).toThrow()
  expect(checkProjectionTarget('postgresql://postgres:synthetic@db.' + project + '.supabase.co/postgres', project).host)
    .toBe('db.' + project + '.supabase.co')
  for (const url of [
    target + '?', target + '#', target + '?host=other', target + '#other', target + '\n', target + '/',
    target.replace(':5432', ''), target.replace(':5432', ':6543'), target.replace(':5432', ':05432'),
    target.replace(pool, 'other@' + pool), target.replace(pool, pool + '.'), target.replace(pool, '127.0.0.1'),
    target.replace(pool, pool.toUpperCase()), target.replace(pool, '%61' + pool.slice(1)),
    target.replace(project, 'z'.repeat(20)), target.replace('.' + project, ''), target.replace('/postgres', '/other'),
    target.replace('5432/', '5432/other/../'), target.replace('synthetic', '%00'), target.replace('synthetic', 'x@dummy'),
  ]) await expect(run(url)).rejects.toThrow()
  await expect(run(target, 'y'.repeat(20))).rejects.toThrow()
  for (const [name, value] of [['NEXT_PUBLIC_APP_ENV','production'],['NODE_ENV','production'],['APP_ENV','prod'],
    ['SUPABASE_URL','https://other.invalid'],['SUPABASE_PROJECT_REF','other'],['CI','true'],['VERCEL_ENV','preview'],['NEXT_PUBLIC_SUPABASE_URL','https://other.invalid'],['PGHOST','other'],['PGSSLMODE','disable'],
    ['PGOPTIONS','role'],['PGSERVICEFILE','override'],['NODE_PG_FORCE_NATIVE','1'],['NODE_EXTRA_CA_CERTS','override'],
    ['NODE_TLS_REJECT_UNAUTHORIZED','0'],['HTTPS_PROXY','override'],['SUPABASE_API_URL','override']]) {
    const previous = process.env[name]
    vi.stubEnv(name, value)
    await expect(run()).rejects.toThrow()
    vi.stubEnv(name, previous)
  }
  for (const count of [NaN, -1, 0, 1.5, 61]) await expect(run(target, project, count)).rejects.toThrow()
  mock.pin.mockReturnValueOnce('')
  await expect(run()).rejects.toThrow()
  mock.stat.mockReturnValueOnce({ uid: 1, isFile: () => true, nlink: 1, size: 64, mode: 0o644 })
  await expect(run()).rejects.toThrow()
  mock.stat.mockReturnValueOnce({ uid: 0, isFile: () => true, nlink: 1, size: 64, mode: 0o666 })
  await expect(run()).rejects.toThrow()
  expect(mock.get).not.toHaveBeenCalled()
  expect(mock.connect).not.toHaveBeenCalled()
})

it('never connects on disabled, unapplied, stale, spoofed or uncertain SSL enforcement', async () => {
  vi.stubEnv('SSL_ENFORCEMENT','true')
  const stale = new Date(Date.now() - 60_000).toUTCString()
  for (const [body, patch] of [
    [{ ...proof, currentConfig: { database: false } }, {}], [{ ...proof, appliedSuccessfully: false }, {}],
    [{ currentConfig: { database: 'true' }, appliedSuccessfully: true }, {}], [{ ssl: true }, {}],
    [proof, { headers: { 'content-type': 'application/json', date: stale } }],
    [proof, { headers: { 'content-type': 'application/json', age: '3', date: new Date().toUTCString() } }],
    [{ ...proof, project_ref: 'other' }, {}], [{ ...proof, intendedConfig: { database: false } }, {}],
    [proof, { statusCode: 302 }], [proof, { statusCode: 403 }], [proof, { complete: false }],
    [proof, { socket: { authorized: false } }],
  ] as const) {
    management(body, patch)
    await expect(run()).rejects.toThrow()
  }
  mock.get.mockImplementationOnce(() => { throw Error('No connection') })
  await expect(run()).rejects.toThrow()
  vi.stubEnv('SUPABASE_ACCESS_TOKEN', undefined)
  await expect(run()).rejects.toThrow()
  expect(mock.connect).not.toHaveBeenCalled()
  expect(commands).toEqual([])
})

it('verifies the management endpoint and exact pg TLS options and preserves replay and deliberate invalidation', async () => {
  expect(await run()).toEqual({ pinned: 1, conflicts: 0, excluded: 0, changed: true })
  expect(mock.get).toHaveBeenCalledWith(expect.objectContaining({ hostname: 'api.supabase.com', port: 443,
    path: '/v1/projects/' + project + '/ssl-enforcement', agent: false, minVersion: 'TLSv1.2', rejectUnauthorized: true }), expect.any(Function))
  const options = mock.connect.mock.calls[0][0]
  expect(options).toMatchObject({ host: pool, user: 'postgres.' + project, database: 'postgres', port: 5432,
    password: expect.any(Function), ssl: { rejectUnauthorized: true, servername: pool, minVersion: 'TLSv1.2' } })
  expect(options.password()).toBe('synthetic@value')
  expectPoolerTrust(options.ssl.ca)
  const management = mock.get.mock.calls[0][0]
  expect(management.servername).toBe('api.supabase.com')
  expect(management.ca).toEqual([...rootCertificates])
  expect(management.ca).not.toContain(options.ssl.ca[0])
  expect(management.checkServerIdentity(pool, {})).toBeInstanceOf(Error)
  expect(options.ssl.checkServerIdentity('other', {})).toBeInstanceOf(Error)
  expect(options.ssl.checkServerIdentity(pool, { subjectaltname: 'DNS:other.invalid' })).toBeInstanceOf(Error)
  expect(options.connectionString).toBeUndefined()
  expect(commands.indexOf('lock table public.social_open_brain_projection')).toBeGreaterThan(commands.findIndex(s => s.includes('pg_advisory_xact_lock')))
  expect(await run()).toMatchObject({ pinned: 1, changed: false })
  expect(await state()).toEqual({ receipts: 1, heads: 1 })
  writeFileSync(join(root,'artifact'), 'Revoked')
  const head = () => db.query('select pins,checked_at from social_open_brain_projection')
  const prior = await head()
  const invalidation = localSocialProjection(root, root, approver, new Date())
  snapshot = fingerprint(invalidation)
  await expect(run()).rejects.toThrow('Incomplete approval set')
  expect(commands.at(-1)).toBe('rollback')
  expect(await head()).toEqual(prior)
  expect(await syncSocialProjection(db, root, root, approver, () => new Date(Date.now() + 1000), snapshot))
    .toMatchObject({ pinned: 0, changed: true, excluded: 1 })
  expect(mock.get).toHaveBeenCalledTimes(3)
  expect(mock.connect).toHaveBeenCalledTimes(3)
  expect(mock.end).toHaveBeenCalledTimes(3)
})

it.each(['empty','conflict','partial','unexpected count'])('leaves the existing head intact on a current but %s snapshot', async why => {
  await run()
  const old = await db.query('select * from social_open_brain_projection')
  if (why === 'empty') writeFileSync(join(root,'proposals.json'), '[]')
  if (why === 'conflict') await db.exec("update social_topic_source_receipts set approved_by='changed'")
  if (why === 'partial') {
    const path = join(root, 'proposals.json')
    const data = JSON.parse(readFileSync(path, 'utf8'))
    data.push({ proposedMemory: { body: SOCIAL_SCOPE } })
    writeFileSync(path,JSON.stringify(data))
  }
  snapshot = fingerprint(localSocialProjection(root, root, approver, new Date()))
  commands = []
  await expect(run(target, project, why === 'unexpected count' ? 2 : 1)).rejects.toThrow(/Incomplete/)
  expect(commands.at(-1)).toBe('rollback')
  expect(commands).not.toContain('commit')
  expect(await db.query('select * from social_open_brain_projection')).toEqual(old)
})

it.each(['cluster','login','role','db','no TLS','TLSv1.1','missing pid','plaintext'])(
  'rejects backend %s before either lock and rolls back', async why => {
    if (why === 'cluster') mock.pin.mockReturnValue('0'.repeat(64))
    mock.query.mockImplementation(async (sql: string, args?: unknown[]) => {
      if (!sql.includes('pg_stat_ssl')) return execute(sql, args)
      const result = await execute(sql,args)
      if (why === 'no TLS') result.rows[0].ssl = false
      else if (why === 'TLSv1.1') result.rows[0].version = why
      else if (why === 'missing pid') result.rows.length = 0
      else if (why === 'plaintext') return db.query(sql)
      else if (why !== 'cluster') result.rows[0][why] = 'other'
      return result
    })
    await expect(run()).rejects.toThrow()
    expect(commands.at(-1)).toBe('rollback')
    expect(commands.some(s => isLock(s) || s.startsWith('insert'))).toBe(false)
    expect(await state()).toEqual({ receipts: 0, heads: 0 })
  })

it.each([
  ['grant update on social_open_brain_projection to service_role','revoke update on social_open_brain_projection from service_role'],
  ['grant select on social_topic_source_receipts to anon','revoke select on social_topic_source_receipts from anon'],
  ['grant update (pins) on social_open_brain_projection to service_role','revoke update (pins) on social_open_brain_projection from service_role'],
  ['alter table social_open_brain_projection disable row level security','alter table social_open_brain_projection enable row level security'],
  ['alter table social_topic_source_receipts owner to authenticated','alter table social_topic_source_receipts owner to postgres'],
  ['revoke update on social_open_brain_projection from postgres','grant update on social_open_brain_projection to postgres'],
  ['create policy extra on social_open_brain_projection for select using (true)','drop policy extra on social_open_brain_projection'],
  ['alter table social_topic_source_receipts drop constraint social_topic_source_receipts_pkey','alter table social_topic_source_receipts add primary key (receipt_id)'],
  ['alter table social_topic_source_receipts add extra text','alter table social_topic_source_receipts drop extra'],
])('rejects permission, owner and schema drift before locking (%s)', async (change, restore) => {
  await db.exec(change)
  try {
    await expect(run()).rejects.toThrow()
    expect(commands.at(-1)).toBe('rollback')
    expect(commands.some(isLock)).toBe(false)
  } finally { await db.exec(restore) }
})

it.each(['lost backend','reset transaction','changed approval','permission drift','pin write fault','late withdrawal','contention'])(
  'rolls both writes back without reconnecting on %s', async why => {
    let locked = false
    mock.query.mockImplementation(async (sql: string, args?: unknown[]) => {
      if (why === 'contention' && sql.includes('pg_advisory_xact_lock')) throw Error('lock timeout')
      const result = await execute(sql,args)
      if (sql.startsWith('lock table')) {
        locked = true
        if (why === 'reset transaction') await db.exec('rollback; begin')
        if (why === 'permission drift') await db.exec('grant update on social_open_brain_projection to service_role')
        if (why === 'changed approval') writeFileSync(join(root,'artifact'),'changed')
      }
      if (sql.includes('pg_stat_ssl') && locked && why === 'lost backend') result.rows[0].pid = 100000
      if (sql.startsWith('insert into public.social_open_brain_projection')) {
        if (why === 'pin write fault') throw Error('Interrupted')
        if (why === 'late withdrawal') writeFileSync(join(root,'proposals.json'),'[]')
      }
      return result
    })
    await expect(run()).rejects.toThrow()
    expect(mock.connect).toHaveBeenCalledTimes(1)
    expect(commands.at(-1)).toBe('rollback')
    expect(commands).not.toContain('commit')
    expect(await state()).toEqual({ receipts: 0, heads: 0 })
  })

it('freezes on an unknown commit acknowledgement, without claiming rollback or retrying', async () => {
  mock.query.mockImplementation(async (sql: string, args?: unknown[]) => {
    const result = await execute(sql,args)
    if (sql === 'commit') throw Error('ack lost')
    return result
  })
  await expect(run()).rejects.toBeInstanceOf(ProjectionCommitUnknown)
  expect(mock.connect).toHaveBeenCalledTimes(1)
  expect(commands.filter(s => s === 'commit')).toHaveLength(1)
  expect(commands).not.toContain('rollback')
  expect(await state()).toEqual({ receipts: 1, heads: 1 })
})

// Real pg SSL negotiation, SNI, query framing and command acknowledgements.
// Two in-memory streams, an ephemeral certificate and a PostgreSQL WASM engine.
// There are no listeners, DNS requests, external connections or real users.
it('exercises pg over verified TLS and rejects a bad certificate, downgrade or transaction reset', async () => {
  const { Client } = await vi.importActual<typeof import('pg')>('pg')
  const config = join(root, 'fixture.cnf')
  const cert = join(root, 'fixture.crt')
  const key = join(root, 'fixture.key')
  writeFileSync(config, '[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=DNS:' + pool + '\n')
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=fixture.invalid',
    '-config', config, '-keyout', key, '-out', cert], { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: root, NODE_ENV: 'test' } })
  const secureContext = createSecureContext({ cert: readFileSync(cert), key: readFileSync(key), minVersion: 'TLSv1.2' })
  for (const mode of ['plaintext','wrong name','untrusted','reset','commit']) {
    // Schedule delivery on the next turn, as with a real network stream.
    function endpoint(peer: () => Duplex): Duplex {
      return new Duplex({
        read() {},
        write(chunk, _encoding, done) { setImmediate(() => { peer().push(chunk); done() }) },
        final(done) { setImmediate(() => { peer().push(null); done() }) },
      })
    }
    const client: Duplex = endpoint(() => server)
    const server: Duplex = endpoint(() => client)
    const stream = Object.assign(client, {
      setNoDelay() {},
      connect(port: number, host: string) {
        expect([port, host]).toEqual([5432, mode === 'wrong name' ? 'other.invalid' : pool])
        queueMicrotask(() => client.emit('connect'))
      },
    })
    let verifiedSelection = false
    mock.wire.mockImplementation(options => {
      expectPoolerTrust(options.ssl.ca)
      verifiedSelection = true
      return new Client({ ...options, stream,
        host: mode === 'wrong name' ? 'other.invalid' : pool,
        ssl: mode === 'untrusted' ? options.ssl : { ...options.ssl, ca: [readFileSync(cert)] },
      })
    })
    let passwordSent = false
    commands = []
    server.once('data', bytes => {
      if (!bytes.equals(serialize.requestSsl()) || mode === 'plaintext') return server.end('N')
      server.write('S')
      const socket = new TLSSocket(server, { isServer: true, secureContext })
      socket.on('error', () => server.destroy())
      socket.once('data', () => {
        socket.write(Buffer.from('520000000800000003', 'hex')) // Challenge
        socket.once('data', message => {
          if (message[0] !== 112) return socket.end()
          passwordSent = true
          expect((socket as TLSSocket & { servername: string }).servername).toBe(pool)
          socket.write(Buffer.from('5200000008000000005a0000000549', 'hex')) // Authenticated, idle
          let buffered = Buffer.alloc(0)
          let batch: Buffer[] = []
          socket.on('data', async chunk => {
            buffered = Buffer.concat([buffered, chunk])
            while (buffered.length >= 5 && buffered.length > buffered.readUInt32BE(1)) {
              const end = buffered.readUInt32BE(1) + 1
              const frame = buffered.subarray(0, end)
              buffered = buffered.subarray(end)
              const kind = String.fromCharCode(frame[0])
              if (kind === 'X') return socket.end()
              const sql = kind === 'Q' ? frame.subarray(5, -1).toString() : ''
              batch.push(sql ? serialize.query(syntheticSql(sql)) : frame)
              if (kind !== 'Q' && kind !== 'S') continue
              const reply = Buffer.from(await db.execProtocolRaw(Buffer.concat(batch)))
              batch = []
              if (mode === 'reset' && sql.startsWith('lock table')) await db.exec('rollback; begin')
              socket.write(reply)
            }
          })
        })
      })
    })
    try {
      if (mode === 'commit') {
        expect(await run()).toMatchObject({ pinned: 1, changed: true })
        expect(passwordSent).toBe(true)
        expect(commands.at(-1)).toBe('commit')
      } else {
        await expect(run()).rejects.toThrow()
        expect(passwordSent).toBe(mode === 'reset')
        if (passwordSent) expect(commands.at(-1)).toBe('rollback')
      }
      expect(verifiedSelection).toBe(true)
      expect(await state()).toEqual(mode === 'commit' ? { receipts: 1, heads: 1 } : { receipts: 0, heads: 0 })
    } finally { client.destroy(); server.destroy() }
  }
}, 15_000)
