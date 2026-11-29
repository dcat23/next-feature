import {
  formatFiles,
  generateFiles,
  type GeneratorCallback,
  logger,
  runTasksInSerial,
  Tree
} from '@nx/devkit';
import { writeCodeFile } from '../../../lib/write-file';
import * as path from 'path';
import { exportFile } from '../../../lib/export-file';
import { initializeCodeGenerator } from '../../../lib/utils/code-generator';
import { addDefaultImport, addNamedImports } from '../../../lib/utils/imports';
import declarationGenerator from '../declaration/declaration';
import hookGenerator from '../hook/hook';
import clientConfigGenerator from '../../misc/client-config/client-config';
import { CONFIG_PACKAGE, normalize, relativeImport, TYPES_PACKAGE } from './lib/utils';
import {
  actionContent,
  apiContent,
  contractContent,
  databaseContent,
  databaseContractContent,
  databaseContractTypes,
  formContent,
} from './lib/utils/content';
import { databaseActionContext, databaseOperation, resolveDatabaseFeature } from './lib/utils/database';
import { DEFAULT_CLIENT_PACKAGE } from '../../misc/client-config/lib/utils';
import { asCaretRange, updatePackageJsonDependencies } from '../../project/feature/utils';
import { PLUGIN_VERSION } from '../../../lib/constants/versions';
import { updateDependencies } from '../../../lib/utils';
import type { ActionGeneratorSchema } from './schema';
import type { NormalizedActionGeneratorSchema } from './lib/types';

/**
 * Generates the file's directive/import header from a template if it doesn't exist yet
 */
function ensureFile(
  tree: Tree,
  template: 'server' | 'action' | 'form',
  directory: string,
  filePath: string,
  options: NormalizedActionGeneratorSchema
) {
  if (tree.exists(filePath)) return;
  generateFiles(tree, path.join(__dirname, 'files', template), directory, options);
}

export async function actionGenerator(
  tree: Tree,
  options: ActionGeneratorSchema
) {
  const normalizedOptions = normalize(options);
  const tasks: GeneratorCallback[] = [];

  const { directory, projectName, projectRoot, sourceRoot, projectType } = await initializeCodeGenerator(
    tree,
    normalizedOptions,
    "action"
  );

  const { useDatabase } = normalizedOptions;
  if (useDatabase) {
    // db actions query a database feature's client instead of an ApiClient
    const feature = resolveDatabaseFeature(tree, projectName, options.database);
    normalizedOptions.databaseAction = databaseActionContext(
      tree,
      feature,
      normalizedOptions.domain.className,
      databaseOperation(normalizedOptions.httpMethod, normalizedOptions.isList),
      feature.isSelf
        ? {
            // inside the database feature: its own lib/db and generated types
            client: relativeImport(normalizedOptions.package, 'lib/db', 'client'),
            types: relativeImport(TYPES_PACKAGE, 'generated/prisma', 'browser'),
          }
        : { client: `${feature.importPath}/server`, types: feature.importPath },
    );
    // withApi and its Prisma error handling come from this release's client
    // package, which API actions get through client-config
    tasks.push(updateDependencies(tree, { [DEFAULT_CLIENT_PACKAGE]: PLUGIN_VERSION }, {}, { updateExistingVersions: true }));
    if (projectType === 'library' && normalizedOptions.clientPackage === DEFAULT_CLIENT_PACKAGE) {
      // a library's build only keeps what its package.json declares external
      updatePackageJsonDependencies(tree, projectRoot, { [DEFAULT_CLIENT_PACKAGE]: asCaretRange(PLUGIN_VERSION) }, {});
    }
  }

  // Auto-generate the client config, or the named client the action calls
  const configPath = path.join(sourceRoot, `${CONFIG_PACKAGE}/client.ts`);
  if (!useDatabase && (normalizedOptions.useNamedClient || !tree.exists(configPath))) {
    tasks.push(
      await clientConfigGenerator(tree, {
        projectName,
        name: normalizedOptions.clientName,
        clientPackage: options.clientPackage,
        skipFormat: true,
      })
    );
  }

  const {
    hasRequestBody,
    schemaName,
    requestType,
    responseType,
    methodName,
    typesImportPath,
    serverImportPath,
  } = normalizedOptions;

  // Request schema + Request/Response types, importable from client components
  const typesFile = path.join(sourceRoot, normalizedOptions.typesOutputFile);
  if (hasRequestBody) addNamedImports(tree, typesFile, 'zod', ['z']);
  if (normalizedOptions.databaseAction) {
    addNamedImports(tree, typesFile, normalizedOptions.databaseAction.typesImport, databaseContractTypes(normalizedOptions).map((type) => `type ${type}`));
  }
  await writeCodeFile(tree, typesFile, normalizedOptions, useDatabase ? databaseContractContent : contractContent);

  // Server-only action
  const outputFile = path.join(directory, normalizedOptions.outputFileName);
  ensureFile(tree, 'server', directory, outputFile, normalizedOptions);
  // Actions sharing a file may call different clients
  if (normalizedOptions.databaseAction) {
    addNamedImports(tree, outputFile, normalizedOptions.databaseAction.clientImport, ['db']);
  } else if (normalizedOptions.useNamedClient) {
    addNamedImports(tree, outputFile, normalizedOptions.configImportPath, [normalizedOptions.clientName]);
  } else {
    addDefaultImport(tree, outputFile, normalizedOptions.configImportPath, 'api');
  }
  addNamedImports(tree, outputFile, typesImportPath, [
    ...(hasRequestBody ? [schemaName] : []),
    `type ${requestType}`,
    `type ${responseType}`,
  ]);
  if (normalizedOptions.useMapper) {
    addNamedImports(tree, outputFile, normalizedOptions.mapperImportPath, [
      normalizedOptions.mapperName,
    ]);
  }
  await writeCodeFile(tree, outputFile, normalizedOptions, useDatabase ? databaseContent : apiContent);

  // declarations append their own extension
  const baseFileName = path.parse(normalizedOptions.outputFileName).name;
  const isForm = normalizedOptions.actionType === 'form';
  const useHook = normalizedOptions.useHook && !isForm;

  // 'use server' wrappers, only for calls originating in client components
  if (useHook) {
    const actionFile = path.join(directory, normalizedOptions.actionOutputFileName);
    ensureFile(tree, 'action', directory, actionFile, normalizedOptions);
    addNamedImports(tree, actionFile, serverImportPath, [methodName]);
    addNamedImports(tree, actionFile, typesImportPath, [`type ${requestType}`]);
    await writeCodeFile(tree, actionFile, normalizedOptions, actionContent);
  }

  if (isForm) {
    const formFile = path.join(directory, normalizedOptions.formOutputFileName);
    ensureFile(tree, 'form', directory, formFile, normalizedOptions);
    addNamedImports(tree, formFile, serverImportPath, [methodName]);
    addNamedImports(tree, formFile, typesImportPath, [`type ${requestType}`]);
    await writeCodeFile(tree, formFile, normalizedOptions, formContent);
  }

  if (normalizedOptions.useConstant) {
    tasks.push(
      await declarationGenerator(tree, {
        ...normalizedOptions,
        kind: 'constant',
        name: normalizedOptions.name,
        file: baseFileName,
        skipFormat: true,
      })
    );
  }

  if (normalizedOptions.useMapper) {
    tasks.push(
      await declarationGenerator(tree, {
        ...normalizedOptions,
        kind: 'utility',
        // lib/utils/<file>.ts, imported by the action
        package: 'lib',
        name: normalizedOptions.mapperName,
        file: baseFileName,
        skipFormat: true,
      })
    );
  }

  // db contracts use the Prisma model's own type instead of a declared one
  if (normalizedOptions.useTypes && useDatabase) {
    logger.info(`action: --useTypes is ignored for actionType db (the contract uses the ${normalizedOptions.domain.className} model type)`);
  } else if (normalizedOptions.useTypes) {
    tasks.push(
      await declarationGenerator(tree, {
        ...normalizedOptions,
        kind: 'data-type',
        // same lib/types/<file>.ts as the request/response contract
        package: 'lib',
        name: normalizedOptions.domain.className,
        file: baseFileName,
        skipFormat: true,
      })
    );
  }

  if (useHook) {
    tasks.push(
      await hookGenerator(tree, {
        name: normalizedOptions.name,
        projectName,
        actionPackage: normalizedOptions.package,
        actionFile: baseFileName,
        clientPackage: normalizedOptions.clientPackage,
        export: normalizedOptions.export,
        skipFormat: true,
      })
    );
  }

  // Applications have no index/server entrypoints to export from
  if (normalizedOptions.export && projectType === 'library') {
    await exportFile(tree, sourceRoot, normalizedOptions.typesExportPath);
    await exportFile(tree, sourceRoot, normalizedOptions.exportPath, 'server');
  }

  if (!normalizedOptions.skipFormat) await formatFiles(tree);

  return runTasksInSerial(...tasks);
}

export default actionGenerator;

