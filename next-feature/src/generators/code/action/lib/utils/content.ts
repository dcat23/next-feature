import { NormalizedActionGeneratorSchema } from "../types"

/**
 * [contract-content]
 * Request schema and Request/Response types, written to the data-type
 * location (lib/types/<file>.ts) so client components can import them.
 */
export function contractContent(options: NormalizedActionGeneratorSchema) {
  const { hasRequestBody, schemaName, requestType, responseType } = options;
  return `
${hasRequestBody ? `export const ${schemaName} = z.object({});` : ""}
export type ${requestType} = ${hasRequestBody ? `z.infer<typeof ${schemaName}>;` : "{};"}
export type ${responseType} = {};
`
}

/**
 * [api-content]
 * Server-only action, callable from RSC, route handlers and other server code.
 */
export function apiContent(options: NormalizedActionGeneratorSchema) {
  const { hasRequestBody, schemaName, requestType, responseType, useApi } = options;
  return`
export const ${options.methodName} = ${useApi ? "withApi" : ""}(async (options?: ${requestType}) => {
  ${hasRequestBody ? `const parsed = ${schemaName}.safeParse(options);

  if (!parsed.success) {
    throw parsed.error;
  }` : ""}

  ${!hasRequestBody ? `const params = new URLSearchParams();
  const endpoint = "/${options.endpoint}?" + params.toString();
  ` : `const endpoint = "/${options.endpoint}";`}
  const response = await ${options.clientName}.${options.httpMethod}<${responseType}>(endpoint${hasRequestBody ? ", parsed.data" : ""});
  return ${options.useMapper ? `${options.mapperName}(response)` : "response"};
}${useApi ? ", {}": ""});
`
}

/**
 * [action-content]
 * 'use server' wrapper exposing the server-only action to client components.
 */
export function actionContent(options: NormalizedActionGeneratorSchema) {
  const parameter = options.optionalRequest ? `options?: ${options.requestType}` : `options: ${options.requestType}`;
  return `
export async function ${options.actionName}(${parameter}) {
  return ${options.methodName}(options);
}
`
}

/**
 * [form-content]
 * 'use server' form action for useActionState, parsing FormData into the request.
 */
export function formContent(options: NormalizedActionGeneratorSchema) {
  const formMapper = "parse" + options.requestType;
  return `
function ${formMapper}(formData: FormData): ${options.requestType} {
  return {};
}

export const ${options.formActionName} = withForm(async (formData: FormData) =>
  ${options.methodName}(${formMapper}(formData))
);
`
}

/** The model and Prisma types a db action's contract uses */
export function databaseContractTypes(options: NormalizedActionGeneratorSchema): string[] {
  const { operation, model } = requireDatabase(options);
  return operation === 'create' ? [model] : ['Prisma', model];
}

function requireDatabase(options: NormalizedActionGeneratorSchema) {
  if (!options.databaseAction) throw new Error(`${options.name}: actionType db without a database feature`);
  return options.databaseAction;
}

/**
 * [database-contract-content]
 * Request/Response of a db action from the Prisma model: Prisma's filter and
 * unique-where input types, the model type, and a zod schema for the data a
 * create or update writes (built from the model's fields).
 */
export function databaseContractContent(options: NormalizedActionGeneratorSchema) {
  const { schemaName, requestType, responseType } = options;
  const { operation, model, dataShape } = requireDatabase(options);
  switch (operation) {
    case 'findMany':
    case 'findFirst':
      return `
export type ${requestType} = Prisma.${model}WhereInput;
export type ${responseType} = ${operation === 'findMany' ? `${model}[]` : `${model} | null`};
`;
    case 'create':
      return `
export const ${schemaName} = z.object(${dataShape});
export type ${requestType} = z.infer<typeof ${schemaName}>;
export type ${responseType} = ${model};
`;
    case 'update':
      return `
export const ${schemaName} = z.object(${dataShape});
export type ${requestType} = { where: Prisma.${model}WhereUniqueInput; data: z.infer<typeof ${schemaName}> };
export type ${responseType} = ${model};
`;
    case 'delete':
      return `
export type ${requestType} = Prisma.${model}WhereUniqueInput;
export type ${responseType} = ${model};
`;
  }
}

/**
 * [database-content]
 * Server-only db action: a Prisma query through the database feature's db,
 * wrapped in withApi (Prisma errors become ApiResponse failures).
 */
export function databaseContent(options: NormalizedActionGeneratorSchema) {
  const { methodName, requestType, responseType, schemaName, useMapper, mapperName } = options;
  const { delegate, operation } = requireDatabase(options);
  const query = `db.${delegate}.${operation}`;
  const result = (expression: string) => (useMapper ? `${mapperName}(await ${expression})` : expression);
  // the contract's response type, unless a mapper reshapes the result
  const returns = useMapper ? '' : `: Promise<${responseType}>`;

  let body: string;
  switch (operation) {
    case 'findMany':
    case 'findFirst':
      body = `return ${result(`${query}({ where: options })`)};`;
      break;
    case 'create':
      body = `const parsed = ${schemaName}.safeParse(options);

  if (!parsed.success) {
    throw parsed.error;
  }

  return ${result(`${query}({ data: parsed.data })`)};`;
      break;
    case 'update':
      body = `const parsed = ${schemaName}.safeParse(options.data);

  if (!parsed.success) {
    throw parsed.error;
  }

  return ${result(`${query}({ where: options.where, data: parsed.data })`)};`;
      break;
    case 'delete':
      body = `return ${result(`${query}({ where: options })`)};`;
      break;
  }

  const parameter = options.optionalRequest ? `options?: ${requestType}` : `options: ${requestType}`;
  return `
export const ${methodName} = withApi(async (${parameter})${returns} => {
  ${body}
}, {});
`;
}
