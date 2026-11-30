// AX-10: validate tool-call arguments against the generated tool schemas (worker/src/generated/tools.ts,
// built from tools.template.json + the exported catalogue). A hand-written interpreter for the subset
// those schemas use: type, required, properties, enum, maxItems, maximum, items. Unknown top-level
// keys are refused, so an argument no schema names (such as an internal row cap) can never reach a tool.

export interface ToolDef {
  type: 'function'
  function: { name: string; description?: string; parameters: Schema }
}

export interface Schema {
  type?: string
  properties?: Record<string, Schema>
  required?: string[]
  enum?: unknown[]
  items?: Schema
  maxItems?: number
  maximum?: number
  [k: string]: unknown
}

export interface ArgError {
  reason: string
  allowed?: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function typeOk(type: string | undefined, v: unknown): boolean {
  switch (type) {
    case undefined: return true
    case 'object': return isObj(v)
    case 'array': return Array.isArray(v)
    case 'string': return typeof v === 'string'
    case 'integer': return typeof v === 'number' && Number.isInteger(v)
    case 'number': return typeof v === 'number' && Number.isFinite(v)
    case 'boolean': return typeof v === 'boolean'
    default: return true
  }
}

function check(schema: Schema, v: unknown, path: string, topLevel: boolean): ArgError | null {
  if (!typeOk(schema.type, v)) return { reason: `${path} must be ${schema.type}` }
  if (schema.enum && !schema.enum.includes(v)) return { reason: `${path} is not an allowed value`, allowed: schema.enum }
  if (typeof v === 'number' && typeof schema.maximum === 'number' && v > schema.maximum) {
    return { reason: `${path} must be at most ${schema.maximum}` }
  }
  if (Array.isArray(v)) {
    if (typeof schema.maxItems === 'number' && v.length > schema.maxItems) return { reason: `${path} has more than ${schema.maxItems} items` }
    if (schema.items) {
      for (let i = 0; i < v.length; i++) {
        const e = check(schema.items, v[i], `${path}[${i}]`, false)
        if (e) return e
      }
    }
  }
  if (isObj(v) && schema.properties) {
    for (const r of schema.required ?? []) if (v[r] === undefined) return { reason: `${path}.${r} is required`, allowed: Object.keys(schema.properties) }
    for (const [k, val] of Object.entries(v)) {
      const sub = schema.properties[k]
      if (!sub) {
        // Nested objects are lenient (e.g. scope items); the top level is strict.
        if (topLevel) return { reason: `${path}.${k} is not an argument of this tool`, allowed: Object.keys(schema.properties) }
        continue
      }
      if (val === undefined) continue
      const e = check(sub, val, `${path}.${k}`, false)
      if (e) return e
    }
  }
  return null
}

/** null when the arguments satisfy the tool's schema. */
export function validateArgs(def: ToolDef, args: unknown): ArgError | null {
  const params = def.function.parameters
  if (!isObj(args)) return { reason: 'arguments must be a JSON object' }
  if ((args as Record<string, unknown>).__unparsable) return { reason: 'arguments were not valid JSON' }
  return check(params, args, 'arguments', true)
}

/**
 * Repair argument slips a small model makes that have exactly one reading, before validation, so they do not
 * burn a tool round (seen with gpt-oss-20b: kinds ["winner"], view on a race lookup, season null). Never guesses:
 * - any tool: an optional argument (or scope key) given as null is absent.
 * - get_fact_cards: a kind given without its prefix maps to the single allowed kind ending in ".<kind>";
 *   when a valid bundle is given, kinds that still are not allowed are dropped (the bundle carries the recipe).
 *   A bundle reads one scope, so a scope split over several objects ([{race_id}, {driver_id}]) with no key given
 *   two different values is joined into one.
 * - list_values: view applies only to domain "columns"; elsewhere it is dropped.
 * Returns the (possibly) repaired arguments; the input is not mutated.
 */
export function normalizeArgs(def: ToolDef, args: unknown): unknown {
  if (!isObj(args)) return args
  const props = def.function.parameters.properties ?? {}
  const out: Record<string, unknown> = { ...args }
  const required = def.function.parameters.required ?? []
  for (const [k, v] of Object.entries(out)) if (v === null && !required.includes(k)) delete out[k]
  if (Array.isArray(out.scopes)) {
    out.scopes = out.scopes.map((s) => (isObj(s) ? Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null)) : s))
  }
  if (def.function.name === 'get_fact_cards' && Array.isArray(out.kinds)) {
    const allowedKinds = (props.kinds?.items?.enum ?? []) as unknown[]
    const bundleOk = typeof out.bundle === 'string' && ((props.bundle?.enum as unknown[] | undefined)?.includes(out.bundle) ?? false)
    const kinds = (out.kinds as unknown[]).map((k) => {
      if (typeof k !== 'string' || allowedKinds.includes(k)) return k
      const hits = allowedKinds.filter((a) => typeof a === 'string' && a.endsWith('.' + k))
      return hits.length === 1 ? hits[0] : k
    })
    const kept = bundleOk ? kinds.filter((k) => allowedKinds.includes(k)) : kinds
    if (kept.length) out.kinds = kept
    else delete out.kinds
  }
  if (def.function.name === 'get_fact_cards' && typeof out.bundle === 'string' && Array.isArray(out.scopes) && out.scopes.length > 1 && out.scopes.every(isObj)) {
    const parts = out.scopes as Record<string, unknown>[]
    const joined = Object.assign({}, ...parts) as Record<string, unknown>
    if (parts.every((s) => Object.entries(s).every(([k, v]) => joined[k] === v))) out.scopes = [joined]
  }
  if (def.function.name === 'list_values' && out.view !== undefined && out.domain !== 'columns') delete out.view
  return out
}
