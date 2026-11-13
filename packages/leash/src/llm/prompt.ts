import type { ArgSpec, Catalog } from '../core/index';

/** Separates the user's own text from the repair instructions in a repair request. */
export const REPAIR_MARKER = '\n\n[repair]';

function describeArg(name: string, spec: ArgSpec): string {
  switch (spec.kind) {
    case 'ref':
      return `${name}: ${spec.many === true ? 'a non-empty list of' : 'one'} {"ref": <${spec.entity} name>}`;
    case 'int':
      return `${name}: integer from ${spec.min} to ${spec.max}`;
    case 'enum':
      return `${name}: one of ${spec.values.map((v) => JSON.stringify(v)).join(', ')}`;
  }
}

/** System prompt: the catalog (verbs with arguments, names with summaries) and the output contract. */
export function buildSystemPrompt(catalog: Catalog): string {
  const verbs = Object.entries(catalog.verbs).map(([verb, spec]) => {
    const args = Object.entries(spec.args).map(([n, a]) => describeArg(n, a));
    return `- ${verb}: ${spec.description}${args.length > 0 ? `\n    args: ${args.join('; ')}` : ''}`;
  });
  const entities = Object.entries(catalog.entities).map(([entity, names]) => {
    const lines = names.map((n) => `    ${n.name}: ${n.summary}`);
    return `- ${entity}\n${lines.join('\n')}`;
  });
  return [
    'You turn a request into a plan. Output exactly one JSON object and nothing else:',
    '{"summary": <short sentence>, "steps": [{"verb": <verb>, "args": {<arg>: <value>}}]}',
    'Use only the verbs and names listed below. Refer to things by name as {"ref": "<name>"}.',
    'Never output coordinates, ids, or anything not listed.',
    'If the request cannot be done with these verbs, output an empty "steps" array and explain why in "summary".',
    '',
    'Verbs:',
    ...verbs,
    '',
    'Names:',
    ...entities,
  ].join('\n');
}

/** First attempt: the system prompt carries the catalog, the user part is the user's text only. */
export function buildPrompt(catalog: Catalog, text: string): { system: string; user: string } {
  return { system: buildSystemPrompt(catalog), user: text };
}

/** Second attempt: the same request plus what was wrong with the first reply. */
export function buildRepairPrompt(
  catalog: Catalog,
  text: string,
  problem: string,
): { system: string; user: string } {
  return {
    system: buildSystemPrompt(catalog),
    user: `${text}${REPAIR_MARKER} Your previous reply was rejected: ${problem}\nReply again with only the corrected JSON object.`,
  };
}

/** The user's own text, without any repair instructions. Used by the scripted adapter. */
export function userTextOf(user: string): string {
  const i = user.indexOf(REPAIR_MARKER);
  return i === -1 ? user : user.slice(0, i);
}
