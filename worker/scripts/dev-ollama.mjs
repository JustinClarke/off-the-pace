// Local stand-in for the Cloudflare Worker (dev only): runs the real worker/src/handler.ts (same contract, system
// prompt, tools, tickets, round limit) with env.AI pointed at Ollama's OpenAI-compatible API. Turnstile is off, the
// daily limits are lifted and any http://localhost origin is allowed. Started by `make app-dev-ai`.
// Usage: node worker/scripts/dev-ollama.mjs [port] [ollama model]
import { registerHooks, createRequire } from 'node:module'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

const [portArg, modelArg] = process.argv.slice(2)
const src = fileURLToPath(new URL('../src/', import.meta.url))
// Transpile with the app's TypeScript (the worker uses parameter properties, which Node's type stripping rejects).
const ts = createRequire(join(src, '../../app/package.json'))('typescript')

registerHooks({
  // Worker sources use extensionless relative imports; resolve them to .ts.
  resolve(spec, ctx, next) {
    try { return next(spec, ctx) } catch (e) {
      if (spec.startsWith('.') && !spec.endsWith('.ts')) return next(spec + '.ts', ctx)
      throw e
    }
  },
  load(url, ctx, next) {
    if (!url.endsWith('.ts')) return next(url, ctx)
    const out = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    })
    return { format: 'module', source: out.outputText, shortCircuit: true }
  },
})

const PORT = Number(portArg ?? 8788)
const OLLAMA_MODEL = modelArg ?? 'gpt-oss:20b'
const { handle } = await import(pathToFileURL(join(src, 'handler.ts')).href)
const { MemoryLedger } = await import(pathToFileURL(join(src, 'ledger.ts')).href)

const env = {
  AI: {
    async run(model, input) {
      // gpt-oss sometimes emits malformed tool-call JSON, which Ollama rejects with a 500. Retry that case.
      for (let attempt = 1; ; attempt++) {
        try { return await this.once(model, input) } catch (e) {
          if (attempt >= 3 || !/error parsing tool call/.test(String(e.message))) throw e
          console.log(`[ollama] malformed tool call, retry ${attempt}`)
        }
      }
    },
    async once(_model, input) {
      const t0 = Date.now()
      const res = await fetch('http://127.0.0.1:11434/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          messages: input.messages,
          tools: input.tools,
          max_tokens: input.max_tokens,
          reasoning_effort: input.reasoning?.effort,
          stream: false,
        }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(`ollama ${res.status}: ${JSON.stringify(j).slice(0, 300)}`)
      const m = j.choices?.[0]?.message
      const what = m?.tool_calls?.length ? `tools: ${m.tool_calls.map((c) => `${c.function?.name}(${String(c.function?.arguments ?? '').slice(0, 200)})`).join(', ')}` : `answer (${(m?.content ?? '').length} chars): ${(m?.content ?? '').slice(0, 160).replace(/\s+/g, ' ')}`
      console.log(`[ollama] ${((Date.now() - t0) / 1000).toFixed(1)}s  ${what}  finish=${j.choices?.[0]?.finish_reason}`)
      return j
    },
  },
  ALLOWED_ORIGINS: '', // set per request below: any local origin
  DAILY_NEURON_CAP: '100000000',
  VISITOR_DAILY_LIMIT: '100000',
  TURNSTILE_ENABLED: 'false',
  TICKET_SECRET: randomBytes(24).toString('hex'),
  AI_PAUSED: 'false',
}
const deps = { ledger: new MemoryLedger(), fetch, now: () => new Date(), log: (m) => console.error('[worker]', m) }

createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const origin = req.headers.origin ?? ''
  env.ALLOWED_ORIGINS = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : ''
  const body = chunks.length ? Buffer.concat(chunks) : undefined
  const r = await handle(new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  }), env, deps)
  if (req.method === 'POST') console.log(`[worker] ${req.method} ${req.url} -> ${r.status}`)
  res.writeHead(r.status, Object.fromEntries(r.headers))
  res.end(Buffer.from(await r.arrayBuffer()))
}).listen(PORT, () => console.log(`local worker on http://localhost:${PORT}/v1/chat -> ollama ${OLLAMA_MODEL}`))
