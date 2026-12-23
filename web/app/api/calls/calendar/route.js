import { earningsSchedule } from '@/lib/terminal/earnings-schedule'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  const value = await earningsSchedule()
  return Response.json(value, { status: value.ok ? 200 : 503 })
}
