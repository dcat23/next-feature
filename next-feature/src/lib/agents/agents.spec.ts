import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree } from '@nx/devkit';
import { PLUGIN_VERSION } from '../constants/versions';
import {
  AGENTS_BLOCK_END,
  AGENTS_BLOCK_START,
  AGENTS_MD_PATH,
  MCP_JSON_PATH,
  mergeAgentsBlock,
  NX_MCP_CONFIG,
  readGenerators,
  renderAgentsBlock,
  renderOptions,
  renderSkill,
  SKILL_PATH,
  writeAgentFiles,
  writeMcpConfig,
} from './agents';
import { readFileSync } from 'fs';
import * as path from 'path';
import { GENERATOR_GUIDE, UNDOCUMENTED_GENERATORS } from './guide';

describe('agent files', () => {
  const generators = readGenerators();
  const names = generators.map((g) => g.name);

  describe('sync with generators.json', () => {
    it('documents every generator or lists why it is left out', () => {
      const missing = names.filter((n) => !GENERATOR_GUIDE[n] && !UNDOCUMENTED_GENERATORS[n]);
      expect(missing).toEqual([]);
    });

    it('has no guide entries for generators that no longer exist', () => {
      const stale = [...Object.keys(GENERATOR_GUIDE), ...Object.keys(UNDOCUMENTED_GENERATORS)].filter(
        (n) => !names.includes(n),
      );
      expect(stale).toEqual([]);
    });

    it('never both documents and excludes a generator', () => {
      expect(Object.keys(GENERATOR_GUIDE).filter((n) => UNDOCUMENTED_GENERATORS[n])).toEqual([]);
    });

    it('only uses options in examples that the generator schema has', () => {
      for (const [name, guide] of Object.entries(GENERATOR_GUIDE)) {
        const schema = generators.find((g) => g.name === name)?.schema;
        const options = Object.entries(schema?.properties ?? {}).flatMap(([key, p]) => [key, p.alias]);
        for (const example of guide.examples) {
          expect(example.split(' ')[0]).toBe(name);
          for (const [, flag] of example.matchAll(/(?:^|\s)--?([\w-]+)/g)) {
            expect({ example, flag, known: options.includes(flag) }).toEqual({ example, flag, known: true });
          }
        }
      }
    });

    it('gives every generator a real description (nx_generators shows them to agents)', () => {
      const { generators: registered } = JSON.parse(
        readFileSync(path.join(__dirname, '../../../generators.json'), 'utf-8'),
      ) as { generators: Record<string, { description: string }> };
      for (const [name, { description }] of Object.entries(registered)) {
        expect({ name, placeholder: /^[\w -]+ generator$/i.test(description) }).toEqual({ name, placeholder: false });
      }
    });

    it('renders every documented generator with its options', () => {
      const skill = renderSkill(generators);
      for (const name of Object.keys(GENERATOR_GUIDE)) {
        expect(skill).toContain(`#### ${name}\n`);
      }
      for (const name of Object.keys(UNDOCUMENTED_GENERATORS)) {
        expect(skill).not.toContain(`#### ${name}\n`);
      }
      // options come from the schemas
      expect(skill).toContain('`--useHook`');
      expect(skill).toContain('`--apiClient`');
      expect(skill).toContain('`--dependencyUpdates`');
    });
  });

  describe('renderOptions', () => {
    const action = generators.find((g) => g.name === 'action');
    const clientConfig = generators.find((g) => g.name === 'client-config');
    if (!action || !clientConfig) throw new Error('action/client-config generators missing');

    it('lists flags, aliases, enums, defaults and required options', () => {
      const table = renderOptions(action);
      expect(table).toMatch(/^\| `--name` \(positional\) \| string \| required \|/m);
      expect(table).toMatch(/^\| `--projectName`, `-p` \| string \| required \|/m);
      expect(table).toMatch(/^\| `--actionType`, `-a` \(positional\) \| `api` \\\| `form` \\\| `db` \| `api` \|/m);
      expect(table).toMatch(/^\| `--useHook`.* \| boolean \| `false` \|/m);
    });

    it('leaves out skipFormat and deprecated options', () => {
      const table = renderOptions(clientConfig);
      expect(table).not.toContain('--skipFormat');
      expect(table).not.toContain('--baseUrl');
      expect(table).not.toContain('--includeInterceptors');
      expect(table).toContain('--envVar');
    });
  });

  describe('renderSkill', () => {
    const skill = renderSkill(generators);

    it('has skill frontmatter', () => {
      expect(skill).toMatch(/^---\nname: next-feature\ndescription: .+\n---\n/);
    });

    it('names the plugin version and how to refresh it', () => {
      expect(skill).toContain(`next-feature ${PLUGIN_VERSION}`);
      expect(skill).toContain('npx nx g next-feature:init');
    });

    it('includes the workflow, conventions and action name prefixes', () => {
      expect(skill).toContain('## Workflow');
      expect(skill).toContain('--dry-run');
      expect(skill).toContain('`login()`, `exchangeOAuth()` and `refresh()`');
      expect(skill).toContain('## Conventions');
      expect(skill).toContain("import 'server-only'");
      expect(skill).toMatch(/^\| GET \| `read`, `get`, `fetch`/m);
      expect(skill).toMatch(/^\| DELETE \| .*`remove`/m);
    });
  });

  describe('.mcp.json', () => {
    let tree: Tree;

    beforeEach(() => {
      tree = createTreeWithEmptyWorkspace();
    });

    const read = () => JSON.parse(tree.read(MCP_JSON_PATH, 'utf-8') ?? '{}');

    it("adds Nx's MCP server with the generator tools", () => {
      writeAgentFiles(tree);
      expect(read()).toEqual({
        mcpServers: { 'nx-mcp': { type: 'stdio', command: 'npx', args: ['nx', 'mcp', '--no-minimal'] } },
      });
    });

    it('keeps other servers', () => {
      tree.write(MCP_JSON_PATH, JSON.stringify({ mcpServers: { db: { command: 'db-mcp' } } }));
      writeMcpConfig(tree);
      expect(read().mcpServers).toEqual({ db: { command: 'db-mcp' }, 'nx-mcp': NX_MCP_CONFIG });
    });

    it("upgrades the minimal entry nx configure-ai-agents writes", () => {
      tree.write(MCP_JSON_PATH, JSON.stringify({ mcpServers: { 'nx-mcp': { type: 'stdio', command: 'npx', args: ['nx', 'mcp'] } } }));
      writeMcpConfig(tree);
      expect(read().mcpServers['nx-mcp']).toEqual(NX_MCP_CONFIG);
    });

    it('keeps a customised entry', () => {
      const custom = { type: 'stdio', command: 'pnpm', args: ['exec', 'nx', 'mcp', '--tools', 'nx_*'] };
      tree.write(MCP_JSON_PATH, JSON.stringify({ mcpServers: { 'nx-mcp': custom } }));
      writeMcpConfig(tree);
      expect(read().mcpServers['nx-mcp']).toEqual(custom);
    });

    it('points agents at the MCP tools and at nx g for running', () => {
      for (const content of [renderSkill(generators), renderAgentsBlock(generators)]) {
        expect(content).toContain('## Nx MCP server');
        expect(content).toContain('`nx_generator_schema`');
        expect(content).toContain('--no-minimal');
      }
    });
  });

  describe('AGENTS.md', () => {
    let tree: Tree;

    beforeEach(() => {
      tree = createTreeWithEmptyWorkspace();
    });

    it('writes the skill and a marked AGENTS.md block', () => {
      writeAgentFiles(tree);
      expect(tree.read(SKILL_PATH, 'utf-8')).toBe(renderSkill(generators));
      const agents = tree.read(AGENTS_MD_PATH, 'utf-8') ?? '';
      expect(agents.startsWith(AGENTS_BLOCK_START)).toBe(true);
      expect(agents.trimEnd().endsWith(AGENTS_BLOCK_END)).toBe(true);
      expect(agents).toContain(SKILL_PATH);
      expect(agents).toContain('`action`: ');
    });

    it('keeps the rest of an existing AGENTS.md, including Nx\'s block', () => {
      const existing = [
        '# My rules',
        '',
        '<!-- nx configuration start-->',
        'nx rules',
        '<!-- nx configuration end-->',
        '',
      ].join('\n');
      tree.write(AGENTS_MD_PATH, existing);
      writeAgentFiles(tree);
      const agents = tree.read(AGENTS_MD_PATH, 'utf-8') ?? '';
      expect(agents.startsWith(existing.trimEnd())).toBe(true);
      expect(agents).toContain(AGENTS_BLOCK_START);
    });

    it('replaces only its own block when run again', () => {
      const before = `# Mine\n\n${AGENTS_BLOCK_START}\nold content\n${AGENTS_BLOCK_END}\n\n## After\n`;
      const merged = mergeAgentsBlock(before, renderAgentsBlock(generators));
      expect(merged).not.toContain('old content');
      expect(merged.startsWith('# Mine\n\n')).toBe(true);
      expect(merged.endsWith(`${AGENTS_BLOCK_END}\n\n## After\n`)).toBe(true);
      expect(mergeAgentsBlock(merged, renderAgentsBlock(generators))).toBe(merged);
    });

    it('is idempotent', () => {
      writeAgentFiles(tree);
      const first = tree.read(AGENTS_MD_PATH, 'utf-8');
      writeAgentFiles(tree);
      expect(tree.read(AGENTS_MD_PATH, 'utf-8')).toBe(first);
    });
  });
});
