import { err, ok, planSchemaFor, type Catalog, type Plan, type Result } from '../core/index';
import { buildPrompt, buildRepairPrompt } from './prompt';
import type { LlmAdapter, PlanError } from './types';

export const DEFAULT_MAX_INPUT_CHARS = 280;
export const DEFAULT_MAX_OUTPUT_TOKENS = 512;

/**
 * Pull one JSON object out of model text: handles code fences and chatter around it.
 * Returns the parsed value or a short problem description.
 */
export function extractJson(text: string): Result<unknown, string> {
  const start = text.indexOf('{');
  if (start === -1) return err('the reply contains no JSON object');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try {
          return ok(JSON.parse(text.slice(start, i + 1)) as unknown);
        } catch {
          return err('the JSON object is not valid JSON');
        }
      }
    }
  }
  return err('the JSON object is incomplete');
}

/**
 * Natural language -> Plan. Sends only the catalog and the user's text to the adapter,
 * parses the reply with `planSchemaFor(catalog)`, and tries one repair round if asked.
 * Oversize input is refused before any adapter call.
 */
export async function planFromText(
  a: LlmAdapter,
  text: string,
  catalog: Catalog,
  opts?: {
    clientId?: string;
    maxRepairs?: 0 | 1;
    maxInputChars?: number;
    maxOutputTokens?: number;
  },
): Promise<Result<Plan, PlanError>> {
  const maxChars = opts?.maxInputChars ?? DEFAULT_MAX_INPUT_CHARS;
  if (text.length > maxChars) {
    return err({
      kind: 'input_too_long',
      message: `That request is ${text.length} characters long; the limit is ${maxChars}. Please shorten it.`,
    });
  }
  const caller = { clientId: opts?.clientId ?? 'anonymous' };
  const maxOutputTokens = opts?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const maxRepairs = opts?.maxRepairs ?? 1;
  const schema = planSchemaFor(catalog);

  let prompt = buildPrompt(catalog, text);
  let lastProblem = 'no reply';
  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    let reply;
    try {
      reply = await a.complete({ ...prompt, maxOutputTokens }, caller);
    } catch {
      return err({ kind: 'unavailable', message: 'The language model could not be reached.' });
    }
    if (!reply.ok) return reply;

    const json = extractJson(reply.value.text);
    if (!json.ok) {
      lastProblem = json.error;
    } else {
      const parsed = schema.safeParse(json.value);
      if (parsed.success) return ok(parsed.data);
      lastProblem = parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.length > 0 ? `${i.path.join('.')}: ` : ''}${i.message}`)
        .join('; ');
    }
    prompt = buildRepairPrompt(catalog, text, lastProblem);
  }
  return err({
    kind: 'bad_output',
    message: `The model's answer was not a valid plan: ${lastProblem}.`,
  });
}
