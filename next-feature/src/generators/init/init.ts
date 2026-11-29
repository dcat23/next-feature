import {
  addDependenciesToPackageJson,
  formatFiles,
  type GeneratorCallback,
  readNxJson,
  removeDependenciesFromPackageJson,
  runTasksInSerial,
  Tree,
  updateNxJson,
} from '@nx/devkit';
import {
  PLUGIN_NAME,
  PLUGIN_VERSION,
} from '../../lib/constants/versions';
import { writeAgentFiles } from '../../lib/agents/agents';

// init has no options (schema.json is empty)
export async function initGenerator(tree: Tree) {
  const nxJson = readNxJson(tree) || {};
  const hasPlugin = nxJson.plugins?.some((p) =>
    typeof p === 'string' ? p === PLUGIN_NAME : p.plugin === PLUGIN_NAME
  );

  if (!hasPlugin) {
    nxJson.plugins ??= [];
    nxJson.generators ??= {};
    updateNxJson(tree, nxJson);
  }

  // the agent skill and AGENTS.md block, refreshed on every init (also after upgrading)
  writeAgentFiles(tree);

  const tasks: GeneratorCallback[] = updateDependencies(tree);

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

function updateDependencies(tree: Tree) {
  const tasks: GeneratorCallback[] = [];
  tasks.push(removeDependenciesFromPackageJson(tree, [PLUGIN_NAME], []));
  tasks.push(
    addDependenciesToPackageJson(
      tree,
      {
        "@next-feature/client": PLUGIN_VERSION,
        "@next-feature/logging": PLUGIN_VERSION
      },
      {
        [PLUGIN_NAME]: PLUGIN_VERSION,
      },
      undefined,
      false
    )
  );

  return tasks;
}

export default initGenerator;
