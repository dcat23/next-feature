import {
  NormalizedProjectGeneratorSchema,
  ProjectGeneratorSchema,
} from '../../../lib/types';

import type { DatabaseKind } from './utils/database';

export type FeatureType = 'logging' | 'generic' | 'client' | 'auth' | 'ui' | 'database';

export interface FeatureGeneratorSchema extends ProjectGeneratorSchema {
  name: string;
  directory?: "features" | string;
  orgName?: "feature" | string;
  type?: FeatureType;
  /** ui type: skip installing the shadcn style base after generation */
  skipShadcn?: boolean;
  /** database type: the ORM (default prisma) */
  kind?: DatabaseKind;
}

export interface NormalizedFeatureGeneratorSchema extends NormalizedProjectGeneratorSchema<FeatureGeneratorSchema> {
  directory: string;
  type: FeatureType;
  kind: DatabaseKind;
}
