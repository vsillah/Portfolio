const MONITOR_URL = 'https://amadutown.com/api/cron/merchandise-fulfillment-monitor'

export async function handleSchedulerRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })

  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  if (process.env.MERCHANDISE_MONITOR_SCHEDULER_ENABLED !== 'true' || process.env.VERCEL_ENV !== 'production') {
    return Response.json({ enabled: false })
  }

  try {
    const response = await fetch(MONITOR_URL, {
      method: 'GET',
      headers: { authorization: `Bearer ${secret}` },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(55_000),
    })
    if (!response.ok) return Response.json({ error: 'Monitor unavailable' }, { status: 503 })
    return Response.json({ delivered: true })
  } catch {
    return Response.json({ error: 'Monitor unavailable' }, { status: 503 })
  }
}

const schedulerFunction = { fetch: handleSchedulerRequest }

export default schedulerFunction
