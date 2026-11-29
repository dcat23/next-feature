import { readJson, Tree, writeJson } from '@nx/devkit';
import { readFileSync } from 'fs';
import * as path from 'path';
import { RESPONSE_TYPES, type HttpMethod } from '../constants/http-method';
import { PLUGIN_NAME, PLUGIN_VERSION } from '../constants/versions';
import { GENERATOR_GROUPS, GENERATOR_GUIDE, type GeneratorGuide } from './guide';

/** Written for agents that load skills from .claude/skills (Claude Code) */
export const SKILL_PATH = '.claude/skills/next-feature/SKILL.md';
/** Read by most other coding agents; next-feature owns only its marked block */
export const AGENTS_MD_PATH = 'AGENTS.md';
export const AGENTS_BLOCK_START = '<!-- next-feature configuration start-->';
export const AGENTS_BLOCK_END = '<!-- next-feature configuration end-->';
/** Project-scoped MCP servers (Claude Code; the file Nx's configure-ai-agents writes too) */
export const MCP_JSON_PATH = '.mcp.json';
/** The key Nx uses, so `nx configure-ai-agents` sees the server as configured */
export const NX_MCP_SERVER = 'nx-mcp';
/**
 * Nx's MCP server with the workspace tools (nx_generators, nx_generator_schema,
 * nx_workspace, nx_project_details), which --minimal (Nx's default) hides.
 * It has no tool that runs a generator: agents run them with `nx g`.
 */
export const NX_MCP_CONFIG = { type: 'stdio', command: 'npx', args: ['nx', 'mcp', '--no-minimal'] };

/** Options every generator has that an agent never needs to pass */
const HIDDEN_OPTIONS = new Set(['skipFormat']);

/** The plugin root: generators.json sits next to src/ in the source and in dist */
const PLUGIN_ROOT = path.join(__dirname, '../../..');

interface SchemaProperty {
  type?: string;
  enum?: unknown[];
  default?: unknown;
  description?: string;
  alias?: string;
  hidden?: boolean;
  'x-deprecated'?: unknown;
  $default?: { $source?: string; index?: number };
}

interface GeneratorSchema {
  description?: string;
  required?: string[];
  properties?: Record<string, SchemaProperty>;
}

export interface GeneratorEntry {
  name: string;
  schema: GeneratorSchema;
}

/** Every generator registered in generators.json, with its schema */
export function readGenerators(): GeneratorEntry[] {
  const { generators } = JSON.parse(
    readFileSync(path.join(PLUGIN_ROOT, 'generators.json'), 'utf-8'),
  ) as { generators: Record<string, { schema: string }> };

  return Object.entries(generators).map(([name, { schema }]) => ({
    name,
    schema: JSON.parse(readFileSync(path.join(PLUGIN_ROOT, schema), 'utf-8')),
  }));
}

function readContent(file: string) {
  return readFileSync(path.join(__dirname, 'files', file), 'utf-8').trim();
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

function formatValue(value: unknown) {
  return `\`${Array.isArray(value) ? JSON.stringify(value) : String(value)}\``;
}

/** The options table of one generator, from its schema */
export function renderOptions({ schema }: GeneratorEntry): string {
  const required = new Set(schema.required ?? []);
  const rows = Object.entries(schema.properties ?? {})
    .filter(([key, p]) => !HIDDEN_OPTIONS.has(key) && !p.hidden && !p['x-deprecated'])
    .map(([key, p]) => {
      const flag = [`\`--${key}\``, p.alias && `\`-${p.alias}\``].filter(Boolean).join(', ');
      const positional = p.$default?.$source === 'argv' ? ' (positional)' : '';
      const type = p.enum ? p.enum.map(formatValue).join(' \\| ') : (p.type ?? '');
      const value = required.has(key) ? 'required' : p.default === undefined ? '' : formatValue(p.default);
      return `| ${flag}${positional} | ${type} | ${value} | ${cell(p.description ?? '')} |`;
    });

  if (rows.length === 0) return '';
  return ['| Option | Type | Default | Description |', '|---|---|---|---|', ...rows].join('\n');
}

/** Action and hook names map to HTTP methods by prefix */
export function renderActionNames(): string {
  const byMethod = new Map<HttpMethod, string[]>();
  for (const [prefix, method] of Object.entries(RESPONSE_TYPES)) {
    byMethod.set(method, [...(byMethod.get(method) ?? []), prefix]);
  }
  const rows = [...byMethod].map(
    ([method, prefixes]) => `| ${method.toUpperCase()} | ${prefixes.map((p) => `\`${p}\``).join(', ')} |`,
  );
  return [
    '## Action names',
    '',
    'An action\'s HTTP method, and whether `--useHook` writes `useQuery` (GET) or `useMutation`, comes from its name\'s prefix; names without one are POST. The rest of the name is the resource: `getUsers` calls GET `/users`, and without `--file` the files are named after the singular (`user.ts`).',
    '',
    '| Method | Prefixes |',
    '|---|---|',
    ...rows,
  ].join('\n');
}

/** Documented generators in guide order, grouped */
function documentedGenerators(generators: GeneratorEntry[]) {
  const byName = new Map(generators.map((g) => [g.name, g]));
  return Object.entries(GENERATOR_GROUPS).map(([group, title]) => ({
    title,
    generators: Object.entries(GENERATOR_GUIDE)
      .filter(([name, guide]) => guide.group === group && byName.has(name))
      .map(([name, guide]) => ({ entry: byName.get(name) as GeneratorEntry, guide })),
  }));
}

function renderExamples(guide: GeneratorGuide) {
  return ['```bash', ...guide.examples.map((e) => `npx nx g ${PLUGIN_NAME}:${e}`), '```'].join('\n');
}

const header = () =>
  `<!-- Generated by ${PLUGIN_NAME} ${PLUGIN_VERSION}. Run \`npx nx g ${PLUGIN_NAME}:init\` after upgrading to refresh it. -->`;

/** .claude/skills/next-feature/SKILL.md: the full generator reference */
export function renderSkill(generators = readGenerators()): string {
  const reference = documentedGenerators(generators).flatMap(({ title, generators }) => [
    `### ${title}`,
    '',
    ...generators.flatMap(({ entry, guide }) => {
      const options = renderOptions(entry);
      return [`#### ${entry.name}`, '', guide.summary, '', renderExamples(guide), '', ...(options ? [options, ''] : [])];
    }),
  ]);

  return [
    '---',
    `name: ${PLUGIN_NAME}`,
    `description: Generate code in this ${PLUGIN_NAME} Nx workspace instead of writing it by hand. Use whenever a request needs a new Next.js app, feature library, server action or API call, TanStack Query hook, component or page, store, type/constant/utility, API client, env var, Dockerfile, vercel.json or CI workflow: it maps the request to ${PLUGIN_NAME} generator calls, previews them with --dry-run, applies them and fills in the generated stubs. Also covers the conventions generated code follows (server/client split, withApi and ApiResponse, auth tokens, env validation, shadcn).`,
    '---',
    '',
    header(),
    '',
    `# ${PLUGIN_NAME}`,
    '',
    `This workspace uses the \`${PLUGIN_NAME}\` Nx plugin. Its generators scaffold Next.js apps and feature libraries with the wiring below already in place.`,
    '',
    readContent('workflow.md'),
    '',
    readContent('mcp.md'),
    '',
    readContent('conventions.md'),
    '',
    renderActionNames(),
    '',
    '## Generators',
    '',
    `Run as \`npx nx g ${PLUGIN_NAME}:<generator> [name] [options]\`. Options are listed as the CLI flags; \`--help\` on any generator prints the same.`,
    '',
    ...reference,
  ]
    .join('\n')
    .trimEnd()
    .concat('\n');
}

/** The block next-feature owns in AGENTS.md: workflow, conventions, generator list */
export function renderAgentsBlock(generators = readGenerators()): string {
  const list = documentedGenerators(generators).flatMap(({ title, generators }) => [
    `**${title}**`,
    '',
    ...generators.map(({ entry, guide }) => `- \`${entry.name}\`: ${guide.summary} Example: \`npx nx g ${PLUGIN_NAME}:${guide.examples[0]}\``),
    '',
  ]);

  return [
    AGENTS_BLOCK_START,
    '<!-- Leave the start & end comments so `npx nx g next-feature:init` can update this block. -->',
    header(),
    '',
    `# ${PLUGIN_NAME}`,
    '',
    `This workspace uses the \`${PLUGIN_NAME}\` Nx plugin. Use its generators instead of hand-writing apps, features, actions, hooks, components, stores or API clients. Every generator's options: \`npx nx g ${PLUGIN_NAME}:<generator> --help\`, or \`${SKILL_PATH}\`.`,
    '',
    readContent('workflow.md'),
    '',
    readContent('mcp.md'),
    '',
    readContent('conventions.md'),
    '',
    renderActionNames(),
    '',
    '## Generators',
    '',
    ...list,
  ]
    .join('\n')
    .trimEnd()
    .concat('\n', AGENTS_BLOCK_END);
}

/** Replaces next-feature's block in an AGENTS.md, or appends it */
export function mergeAgentsBlock(existing: string | null, block: string): string {
  if (!existing?.trim()) return `${block}\n`;

  const start = existing.indexOf(AGENTS_BLOCK_START);
  const end = existing.indexOf(AGENTS_BLOCK_END, start);
  if (start !== -1 && end !== -1) {
    return existing.slice(0, start) + block + existing.slice(end + AGENTS_BLOCK_END.length);
  }
  return `${existing.trimEnd()}\n\n${block}\n`;
}

interface McpJson {
  mcpServers?: Record<string, { command?: string; args?: string[] } & Record<string, unknown>>;
}

/**
 * Adds Nx's MCP server to .mcp.json, keeping other servers. An existing
 * entry is kept unless it is the one Nx writes (`npx nx mcp`, minimal mode),
 * which is upgraded to show the generator tools.
 */
export function writeMcpConfig(tree: Tree) {
  const json: McpJson = tree.exists(MCP_JSON_PATH) ? readJson(tree, MCP_JSON_PATH) : {};
  const existing = json.mcpServers?.[NX_MCP_SERVER];
  const isNxDefault =
    existing?.command === 'npx' && JSON.stringify(existing.args) === JSON.stringify(['nx', 'mcp']);
  if (existing && !isNxDefault) return;

  writeJson(tree, MCP_JSON_PATH, {
    ...json,
    mcpServers: { ...json.mcpServers, [NX_MCP_SERVER]: { ...existing, ...NX_MCP_CONFIG } },
  });
}

/**
 * Writes the agent skill (owned by next-feature, overwritten),
 * next-feature's block in AGENTS.md (the rest of the file is kept), so both
 * match this plugin version's generators, and Nx's MCP server in .mcp.json.
 */
export function writeAgentFiles(tree: Tree) {
  writeMcpConfig(tree);
  const generators = readGenerators();
  tree.write(SKILL_PATH, renderSkill(generators));
  tree.write(
    AGENTS_MD_PATH,
    mergeAgentsBlock(tree.exists(AGENTS_MD_PATH) ? tree.read(AGENTS_MD_PATH, 'utf-8') : null, renderAgentsBlock(generators)),
  );
}
