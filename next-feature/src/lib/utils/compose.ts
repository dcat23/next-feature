import { logger, Tree } from '@nx/devkit';

export const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];

/** The workspace root compose file, or compose.yaml when there's none yet */
export function composeFile(tree: Tree): string {
  return COMPOSE_FILES.find((name) => tree.exists(name)) ?? 'compose.yaml';
}

/** Whether the root compose file defines a service with this name */
export function hasComposeService(tree: Tree, service: string): boolean {
  const content = tree.read(composeFile(tree), 'utf-8') ?? '';
  return new RegExp(`^  ${escape(service)}:\\s*$`, 'm').test(content);
}

/**
 * Adds a service (a block indented under `services:`) to the workspace root
 * compose file, created if missing. The block goes right after `services:`, so
 * other top-level sections (volumes, networks) are left alone; an existing
 * service is never touched. Returns whether it was added.
 */
export function addComposeService(tree: Tree, service: string, block: string): boolean {
  const file = composeFile(tree);
  const content = tree.read(file, 'utf-8') ?? '';

  if (hasComposeService(tree, service)) {
    logger.info(`${file} already has a "${service}" service, leaving it unchanged`);
    return false;
  }
  if (/^services:[ \t]*$/m.test(content)) {
    const normalized = content.endsWith('\n') ? content : `${content}\n`;
    tree.write(file, normalized.replace(/^services:[ \t]*\n/m, (line) => `${line}${block}`));
    return true;
  }
  const separator = content && !content.endsWith('\n') ? '\n' : '';
  tree.write(file, `${content}${separator}services:\n${block}`);
  return true;
}

/** Adds a named volume to the compose file's top-level `volumes:` (created if missing) */
export function addComposeVolume(tree: Tree, volume: string) {
  const file = composeFile(tree);
  const content = tree.read(file, 'utf-8') ?? '';
  const normalized = content && !content.endsWith('\n') ? `${content}\n` : content;
  const section = /^volumes:[ \t]*(\{\})?[ \t]*$/m;

  if (section.test(normalized)) {
    // already declared under volumes:
    const declared = normalized.slice(normalized.search(section)).split('\n').slice(1);
    const next = declared.findIndex((line) => /^\S/.test(line));
    const entries = next === -1 ? declared : declared.slice(0, next);
    if (entries.some((line) => new RegExp(`^  ${escape(volume)}:`).test(line))) return;
    tree.write(file, normalized.replace(section, `volumes:\n  ${volume}:`));
    return;
  }
  tree.write(file, `${normalized}\nvolumes:\n  ${volume}:\n`);
}

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
