import assert from 'node:assert/strict'
import { createServer } from 'vite'

for (const enabled of [false, true]) {
  process.env.VITE_DEV_FIXTURE_MODE = String(enabled)
  const server = await createServer({optimizeDeps: {noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false}})
  try {
    const {analyze} = await server.ssrLoadModule('/src/services/api.ts')
    if (enabled) {
      globalThis.fetch = () => { throw Error('Unexpected network request') }
      assert.equal((await analyze({})).data.recommendation.spot_id, 'roof')
    } else {
      for (const status of [200, 202, 503]) {
        globalThis.fetch = async () => Response.json({status}, {status})
        if (status === 503) await assert.rejects(analyze({}), e => e.status === status)
        else assert.equal((await analyze({})).status, status)
      }
    }
  } finally { await server.close() }
}
console.log('Client checks passed')
