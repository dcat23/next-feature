## Nx MCP server

`.mcp.json` configures Nx's MCP server (`nx-mcp`, `npx nx mcp --no-minimal`).
When its tools are available, use them to look things up instead of reading
files or running shell commands:

- `nx_generators`: every generator in the workspace, `next-feature:*` included
- `nx_generator_schema` (e.g. `next-feature:action`): a generator's full
  options with descriptions and defaults
- `nx_workspace`, `nx_project_details`: existing projects, their roots and
  targets, to choose the `-p` target project

The server has no tool that runs a generator: run it with
`npx nx g next-feature:<generator> ... --dry-run`, then without `--dry-run`
(the workflow above).

If `nx_generators` is missing, the server runs in minimal mode (an
`nx configure-ai-agents` run resets the entry to `npx nx mcp`): add
`--no-minimal` to its `args` in `.mcp.json`, or rerun
`npx nx g next-feature:init`. Without the MCP server, the reference below and
`npx nx g next-feature:<generator> --help` give the same information.
