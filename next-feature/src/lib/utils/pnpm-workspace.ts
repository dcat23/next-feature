import { Tree } from '@nx/devkit';
import { resolvePackageManager } from './package-manager';

const PNPM_WORKSPACE = 'pnpm-workspace.yaml';

/**
 * pnpm 10+ skips dependency install scripts that aren't approved, and pnpm 11
 * fails the install on them (ERR_PNPM_IGNORED_BUILDS). Approves `packages` in
 * pnpm-workspace.yaml's `allowBuilds` for pnpm workspaces; other package
 * managers run install scripts anyway. An explicit `false` (the user's choice)
 * is kept; pnpm's "set this to true or false" placeholder is replaced.
 */
export function allowPnpmBuilds(tree: Tree, packages: string[]) {
  if (resolvePackageManager(tree).packageManager !== 'pnpm') return;

  const content = tree.read(PNPM_WORKSPACE, 'utf-8') ?? '';
  const lines = content ? content.replace(/\n$/, '').split('\n') : [];
  let header = lines.findIndex((line) => /^allowBuilds:\s*(\{\s*\})?\s*$/.test(line));
  if (header === -1) {
    if (lines.length && lines[lines.length - 1].trim()) lines.push('');
    lines.push('allowBuilds:');
    header = lines.length - 1;
  } else {
    lines[header] = 'allowBuilds:';
  }

  // the map's entries: indented lines after the header
  let end = header + 1;
  while (end < lines.length && (/^\s+\S/.test(lines[end]) || lines[end].trim() === '')) end++;
  while (end > header + 1 && lines[end - 1].trim() === '') end--;

  for (const name of packages) {
    const key = /^[a-z0-9-]+$/.test(name) ? name : `'${name}'`;
    const pattern = new RegExp(`^(\\s+)(['"]?)${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\2:\\s*(.*)$`);
    const index = lines.slice(header + 1, end).findIndex((line) => pattern.test(line));
    if (index === -1) {
      lines.splice(end, 0, `  ${key}: true`);
      end++;
      continue;
    }
    const line = header + 1 + index;
    const [, indent, quote, value] = lines[line].match(pattern) ?? [];
    if (value.trim() === 'false') continue;
    lines[line] = `${indent}${quote}${name}${quote}: true`;
  }

  tree.write(PNPM_WORKSPACE, `${lines.join('\n')}\n`);
}
