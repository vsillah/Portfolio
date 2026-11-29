import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('temporary X OAuth diagnostic removal', () => {
  it('removes the admin fingerprint endpoint and its route-specific test', () => {
    const root = process.cwd()
    expect(existsSync(resolve(root, 'app/api/admin/oauth/x/client-fingerprint/route.ts'))).toBe(false)
    expect(existsSync(resolve(root, 'app/api/admin/oauth/x/client-fingerprint/route.test.ts'))).toBe(false)
  })

  it('retains the existing X OAuth implementation paths', () => {
    const root = process.cwd()
    expect(existsSync(resolve(root, 'lib/x-oauth.ts'))).toBe(true)
    expect(existsSync(resolve(root, 'app/api/auth/x/route.ts'))).toBe(true)
    expect(existsSync(resolve(root, 'app/api/auth/x/callback/route.ts'))).toBe(true)
  })
})
