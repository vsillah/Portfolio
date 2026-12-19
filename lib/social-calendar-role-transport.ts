import { lstatSync, realpathSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { REVIEW_SEQUENCE } from './social-calendar-five-reviews'
import { reference, type ProductionReference } from './social-calendar-production'

// Resolve canonical paths only. A private directory may be below a system
// sticky directory, but never directly place a socket or signer there.
export function privateDirectory(root: string) {
  const uid = process.getuid?.()
  if (uid == null || !root || root === '/' || realpathSync(root) !== root) throw Error()
  for (let path = root; ; path = dirname(path)) {
    const dir = lstatSync(path)
    if (!dir.isDirectory() || (dir.uid !== uid && dir.uid !== 0)) throw Error()
    if (path === root && (dir.uid !== uid || (dir.mode & 0o077))) throw Error()
    if ((dir.mode & 0o022) && !(dir.uid === 0 && (dir.mode & 0o1000))) throw Error()
    if (path === '/') break
  }
}

export function roleSocket(role: typeof REVIEW_SEQUENCE[number]) {
  const root = process.env.SOCIAL_CALENDAR_SOCKET_ROOT
  if (!root || !REVIEW_SEQUENCE.includes(role)) throw Error()
  privateDirectory(root)
  const path = join(root, role + '.sock')
  if (Buffer.byteLength(path) > 100) throw Error()
  return path
}

// Exactly one bounded JSON frame, terminated by EOF. An absolute deadline
// prevents a slow stream from keeping the one-shot worker open indefinitely.
export function readRoleFrame(socket: Socket, deadline: number) {
  return new Promise<ProductionReference>((resolve, reject) => {
    const parts: Buffer[] = []
    let bytes = 0
    const fail = () => {
      clearTimeout(timer)
      socket.destroy()
      reject(Error('Inspect the isolated staging worker.'))
    }
    const timer = setTimeout(fail, deadline)
    socket.once('error', fail)
    socket.once('close', () => { if (!socket.readableEnded) fail() })
    socket.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 4096) fail()
      else parts.push(chunk)
    })
    socket.once('end', () => {
      clearTimeout(timer)
      try { resolve(reference.parse(JSON.parse(Buffer.concat(parts).toString()))) } catch { fail() }
    })
  })
}

// Only references cross this boundary. No commands, keys, outputs or prompts.
export function dispatchCalendarRole(role: typeof REVIEW_SEQUENCE[number], ref: ProductionReference) {
  const path = roleSocket(role)
  const stat = lstatSync(path)
  if (!stat.isSocket() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) throw Error()
  const socket = createConnection(path)
  const result = readRoleFrame(socket, 120_000)
  socket.once('connect', () => socket.end(JSON.stringify(ref)))
  return result
}
