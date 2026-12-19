import type { paths } from '../types/api.generated'
const base = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
export type AnalyzeBody = paths['/api/v1/analyze']['post']['requestBody']['content']['application/json']
export type AnalyzeResult = paths['/api/v1/analyze']['post']['responses'][200]['content']['application/json']
export async function analyze(body: AnalyzeBody): Promise<AnalyzeResult> {
  const response = await fetch(`${base}/api/v1/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!response.ok) throw await response.json()
  return response.json()
}
