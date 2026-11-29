import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const unavailable = () => NextResponse.json({ error: 'Synthetic Instagram review is read only.' }, { status: 409 })

export const GET = unavailable
export const POST = unavailable
export const PUT = unavailable
export const PATCH = unavailable
export const DELETE = unavailable
