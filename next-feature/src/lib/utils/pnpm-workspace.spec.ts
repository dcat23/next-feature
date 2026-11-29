import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { Tree, updateJson } from '@nx/devkit';
import { allowPnpmBuilds } from './pnpm-workspace';

describe('allowPnpmBuilds', () => {
  let tree: Tree;
  const usePackageManager = (packageManager: string) =>
    updateJson(tree, 'package.json', (json) => ({ ...json, packageManager }));
  const read = () => tree.read('pnpm-workspace.yaml', 'utf-8');

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    usePackageManager('pnpm@11.9.0');
  });

  it('creates the allowBuilds map', () => {
    allowPnpmBuilds(tree, ['@prisma/engines', 'prisma']);
    expect(read()).toBe("allowBuilds:\n  '@prisma/engines': true\n  prisma: true\n");
  });

  it('adds entries to an existing map, before the next section', () => {
    tree.write('pnpm-workspace.yaml', "packages:\n  - 'features/*'\nallowBuilds:\n  nx: true\n\nminimumReleaseAge: 1440\n");
    allowPnpmBuilds(tree, ['prisma']);
    expect(read()).toBe("packages:\n  - 'features/*'\nallowBuilds:\n  nx: true\n  prisma: true\n\nminimumReleaseAge: 1440\n");
  });

  it("replaces pnpm's placeholder and keeps an explicit false", () => {
    tree.write(
      'pnpm-workspace.yaml',
      "allowBuilds:\n  '@prisma/engines': set this to true or false\n  prisma: false\n",
    );
    allowPnpmBuilds(tree, ['@prisma/engines', 'prisma']);
    expect(read()).toBe("allowBuilds:\n  '@prisma/engines': true\n  prisma: false\n");
  });

  it('turns an empty inline map into a block and is idempotent', () => {
    tree.write('pnpm-workspace.yaml', 'allowBuilds: {}\n');
    allowPnpmBuilds(tree, ['prisma']);
    allowPnpmBuilds(tree, ['prisma']);
    expect(read()).toBe('allowBuilds:\n  prisma: true\n');
  });

  it('leaves other package managers alone', () => {
    usePackageManager('npm@11.0.0');
    allowPnpmBuilds(tree, ['prisma']);
    expect(tree.exists('pnpm-workspace.yaml')).toBe(false);
  });
});
