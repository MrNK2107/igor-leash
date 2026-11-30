// Input and output checks that stop the proxy from being used as a general-purpose LLM relay.
// The system prompt must be the skeleton's own prompt shape; the reply must be a plan-shaped JSON object.
import { buildSystemPrompt } from 'leash/llm';
import { z } from 'zod';

/** The fixed lines every Leash system prompt starts with, through the `Verbs:` line. */
export const PREAMBLE: string = (() => {
  const empty = buildSystemPrompt({ verbs: {}, entities: {} });
  const end = empty.indexOf('Verbs:');
  return end === -1 ? empty : empty.slice(0, end + 'Verbs:'.length);
})();

const MAX_LINE_CHARS = 400;
const VERB_LINE = /^- [A-Za-z_][\w-]*: .*$/;
const ARGS_LINE = /^ {4}args: .+$/;
const ENTITY_LINE = /^- [A-Za-z_][\w-]*$/;
// Names may contain colons (`database:orders-prod`), so only require "<name>: <summary>".
const NAME_LINE = /^ {4}\S.*: .*$/;

/** True only for a prompt that `buildSystemPrompt` could have produced (fixed preamble, catalog grammar). */
export function isLeashSystemPrompt(system: string): boolean {
  if (PREAMBLE === '' || !system.startsWith(PREAMBLE)) return false;
  const lines = system.slice(PREAMBLE.length).split('\n');
  if (lines[0] !== '') return false; // the preamble must end at a line break
  let section: 'verbs' | 'names' = 'verbs';
  let previous: 'verb' | 'args' | 'blank' | 'other' = 'other';
  let sawNames = false;
  for (const line of lines.slice(1)) {
    if (line.length > MAX_LINE_CHARS) return false;
    if (section === 'verbs') {
      if (previous === 'blank' && line !== 'Names:') return false;
      if (line === '') {
        previous = 'blank';
      } else if (line === 'Names:') {
        if (previous !== 'blank') return false;
        section = 'names';
        sawNames = true;
        previous = 'other';
      } else if (VERB_LINE.test(line)) {
        previous = 'verb';
      } else if (ARGS_LINE.test(line) && previous === 'verb') {
        previous = 'args';
      } else {
        return false;
      }
    } else if (!ENTITY_LINE.test(line) && !NAME_LINE.test(line)) {
      return false;
    }
  }
  return sawNames;
}

/** A reply the planner could use: one JSON object with a string `summary` and an array `steps`. */
const replySchema = z.object({ summary: z.string(), steps: z.array(z.unknown()) });

export function isPlanShapedReply(text: string): boolean {
  try {
    return replySchema.safeParse(JSON.parse(text.trim())).success;
  } catch {
    return false;
  }
}
