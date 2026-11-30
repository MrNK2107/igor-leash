// Input and output checks that stop the proxy from being used as a general-purpose LLM relay.
// The system prompt must be the skeleton's own prompt shape, down to the characters allowed in
// each line; the reply must be a short plan whose verbs were declared in that prompt.
import { buildSystemPrompt } from 'leash/llm';
import { z } from 'zod';

/** The fixed lines every Leash system prompt starts with, through the `Verbs:` line. */
export const PREAMBLE: string = (() => {
  const empty = buildSystemPrompt({ verbs: {}, entities: {} });
  const end = empty.indexOf('Verbs:');
  return end === -1 ? empty : empty.slice(0, end + 'Verbs:'.length);
})();

/** Same marker as the skeleton's uildRepairPrompt; a test fails if they drift. */
export const REPAIR_MARKER = '\n\n[repair]';

/** Longest accepted line of catalog text. */
export const MAX_LINE_CHARS = 200;
/** Longest accepted plan, in steps (C6 and S8 are well below this). */
export const MAX_REPLY_STEPS = 50;
/** Longest accepted `summary` in a reply. */
export const MAX_SUMMARY_CHARS = 200;
/** Longest accepted `<problem>` text in a repair request. */
export const MAX_PROBLEM_CHARS = 600;

/** Printable ASCII plus line breaks. Anything else (emoji, CJK, control characters) is refused. */
const PRINTABLE_ASCII = /^[\x20-\x7e\n]*$/;

// Descriptions and summaries use only what the real catalogs use: letters, digits, spaces and
// `. , : ( ) $ % / -`. No quotes, apostrophes, semicolons, braces, brackets, `<>` or backticks.
const TEXT = String.raw`[A-Za-z0-9 .,:()$%/-]+`;
const NAME = String.raw`[A-Za-z0-9_.:-]+`;
const VERB_LINE = new RegExp(String.raw`^- ([A-Za-z_][\w-]*): (${TEXT})$`);
const ENTITY_LINE = /^- [A-Za-z_][\w-]*$/;
const NAME_LINE = new RegExp(String.raw`^ {4}${NAME}: ${TEXT}$`);
// Exactly the three shapes `buildSystemPrompt` writes for an argument.
const ARG = String.raw`[A-Za-z_]\w*: (?:(?:a non-empty list of|one) \{"ref": <[A-Za-z_][\w-]* name>\}|integer from -?\d+ to -?\d+|one of "[\w-]+"(?:, "[\w-]+")*)`;
const ARGS_LINE = new RegExp(String.raw`^ {4}args: ${ARG}(?:; ${ARG})*$`);

/** Words that turn a description into an instruction to the model. Defence in depth, not the main limit. */
const INSTRUCTION_WORDS =
  /\b(ignore|disregard|forget|override|instead|answer|essay|poem|pretend|jailbreak|system prompt|you are|you must|write|reveal)\b/i;

/** The verbs a Leash system prompt declares (`- <verb>: ...` lines before `Names:`), or undefined if it is not one. */
export function declaredVerbs(system: string): ReadonlySet<string> | undefined {
  const verbs = new Set<string>();
  if (!checkSystemPrompt(system, verbs)) return undefined;
  return verbs;
}

/** True only for a prompt that `buildSystemPrompt` could have produced (fixed preamble, catalog grammar). */
export function isLeashSystemPrompt(system: string): boolean {
  return checkSystemPrompt(system, new Set());
}

function checkSystemPrompt(system: string, verbsOut: Set<string>): boolean {
  if (PREAMBLE === '' || !system.startsWith(PREAMBLE)) return false;
  if (!PRINTABLE_ASCII.test(system)) return false;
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
        const match = VERB_LINE.exec(line);
        if (match?.[1] === undefined || INSTRUCTION_WORDS.test(line)) return false;
        verbsOut.add(match[1]);
        previous = 'verb';
      } else if (ARGS_LINE.test(line) && previous === 'verb') {
        previous = 'args';
      } else {
        return false;
      }
    } else if (ENTITY_LINE.test(line)) {
      // entity heading
    } else if (NAME_LINE.test(line) && !INSTRUCTION_WORDS.test(line)) {
      // name and summary
    } else {
      return false;
    }
  }
  return sawNames;
}

/** A reply the planner could use: one JSON object, a short summary, a bounded list of steps with declared verbs. */
export function isPlanShapedReply(text: string, verbs: ReadonlySet<string>): boolean {
  const stepSchema = z.object({
    verb: z.string().refine((v) => verbs.has(v)),
    args: z.record(z.string(), z.unknown()),
  });
  const replySchema = z.object({
    summary: z.string().max(MAX_SUMMARY_CHARS),
    steps: z.array(stepSchema).max(MAX_REPLY_STEPS),
  });
  try {
    return replySchema.safeParse(JSON.parse(text.trim())).success;
  } catch {
    return false;
  }
}

const REPAIR_HEAD = ' Your previous reply was rejected: ';
const REPAIR_TAIL = '\nReply again with only the corrected JSON object.';

export type UserText =
  { ok: true; typed: string } | { ok: false; reason: 'bad_repair' | 'too_long' };

/**
 * Splits a `user` string into what the person typed. Without the repair marker the whole
 * string is the typed text. With it, the string must be exactly what `buildRepairPrompt`
 * writes, with a non-empty typed part and a problem of at most 600 characters.
 */
export function parseUserText(user: string, maxTyped: number): UserText {
  const at = user.indexOf(REPAIR_MARKER);
  if (at === -1)
    return user.length > maxTyped ? { ok: false, reason: 'too_long' } : { ok: true, typed: user };
  const typed = user.slice(0, at);
  if (typed.length > maxTyped) return { ok: false, reason: 'too_long' };
  const rest = user.slice(at + REPAIR_MARKER.length);
  if (typed === '' || !rest.startsWith(REPAIR_HEAD) || !rest.endsWith(REPAIR_TAIL)) {
    return { ok: false, reason: 'bad_repair' };
  }
  const problem = rest.slice(REPAIR_HEAD.length, rest.length - REPAIR_TAIL.length);
  if (rest.length < REPAIR_HEAD.length + REPAIR_TAIL.length || problem.length > MAX_PROBLEM_CHARS) {
    return { ok: false, reason: 'bad_repair' };
  }
  return { ok: true, typed };
}
