import type { paths } from '../types/api.generated'

const base = (import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000').replace(/\/$/, '')
type Analyze = paths['/api/v1/analyze']['post']
export type AnalyzeBody = Analyze['requestBody']['content']['application/json']
export type AnalyzeResult = Analyze['responses'][200]['content']['application/json']
export type Accepted = Analyze['responses'][202]['content']['application/json']
export type Reply = { status: 200, data: AnalyzeResult } | { status: 202, data: Accepted }

export async function analyze(body: AnalyzeBody): Promise<Reply> {
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_FIXTURE_MODE === 'true') {
    const fixture = await import('../../../fixtures/analysis_success.json')
    console.warn(fixture.fixture_label)
    return { status: 200, data: fixture.data as AnalyzeResult }
  }
  const response = await fetch(base + '/api/v1/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await response.json()
  if (response.status === 200 || response.status === 202) return { status: response.status, data }
  throw data
}
