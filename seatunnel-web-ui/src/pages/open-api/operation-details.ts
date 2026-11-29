import type { ApiItem, OpenApiSpec } from './openapi-parser';

export interface OpenApiReference { $ref: string }

interface Schema {
  $ref?: string;
  type?: string;
  format?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  enum?: unknown[];
  example?: unknown;
  default?: unknown;
}

export interface OpenApiParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  description?: string;
  required?: boolean;
  schema?: Schema;
}

interface MediaType {
  schema?: Schema;
  example?: unknown;
  examples?: Record<string, { value?: unknown } | OpenApiReference>;
}

export interface OpenApiRequestBody {
  description?: string;
  required?: boolean;
  content?: Record<string, MediaType>;
}

export interface OpenApiResponse { description?: string }

/** Resolve only references inside the document already loaded by this page. */
function resolve<T extends object>(value: T | OpenApiReference | undefined, spec: OpenApiSpec): T | undefined {
  const seen = new Set<string>();
  while (value && '$ref' in value && typeof value.$ref === 'string') {
    const { $ref } = value;
    if (!$ref.startsWith('#/') || seen.has($ref)) return undefined;
    seen.add($ref);
    try {
      let target: unknown = spec;
      for (const part of $ref.slice(2).split('/')) {
        const key = decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
        if (target === null || typeof target !== 'object' || !Object.prototype.hasOwnProperty.call(target, key)) return undefined;
        target = (target as Record<string, unknown>)[key];
      }
      value = target && typeof target === 'object' ? target as T : undefined;
    } catch {
      return undefined;
    }
  }
  return value as T | undefined;
}

function schemaExample(schemaInput: Schema | undefined, spec: OpenApiSpec, visited = new Set<Schema>()): unknown {
  const schema = resolve<Schema>(schemaInput, spec);
  if (!schema || visited.has(schema) || visited.size >= 8) return null;
  if ('example' in schema) return schema.example;
  if ('default' in schema) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  const next = new Set(visited).add(schema);
  const choice = schema.oneOf?.[0] || schema.anyOf?.[0];
  if (choice) return schemaExample(choice, spec, next);
  if (schema.allOf?.length) {
    return Object.fromEntries(schema.allOf.flatMap((part) => {
      const sample = schemaExample(part, spec, next);
      return sample && typeof sample === 'object' ? Object.entries(sample) : [];
    }));
  }
  if (schema.properties || schema.type === 'object') {
    return Object.fromEntries(Object.entries(schema.properties || {})
      .map(([name, property]) => [name, schemaExample(property, spec, next)]));
  }
  if (schema.type === 'array') return schema.items ? [schemaExample(schema.items, spec, next)] : [];
  if (schema.type === 'boolean') return false;
  if (schema.type === 'integer' || schema.type === 'number') return 0;
  if (schema.type === 'string') return 'string';
  return null;
}

export function getOperationDetails(item: ApiItem, spec: OpenApiSpec) {
  const uniqueParameters = new Map<string, OpenApiParameter>();
  // An operation parameter with the same name and location overrides its path-level default.
  for (const input of [...(item.pathParameters || []), ...(item.operation.parameters || [])]) {
    const parameter = resolve<OpenApiParameter>(input, spec);
    if (parameter?.name && parameter.in) {
      const name = parameter.in === 'header' ? parameter.name.toLowerCase() : parameter.name;
      uniqueParameters.set(`${parameter.in}:${name}`, parameter);
    }
  }
  const body = resolve<OpenApiRequestBody>(item.operation.requestBody, spec);
  return {
    parameters: Array.from(uniqueParameters, ([key, parameter]) => {
      const schema = resolve<Schema>(parameter.schema, spec);
      return { ...parameter, key, type: [schema?.type, schema?.format].filter(Boolean).join(' / ') };
    }),
    body: body && {
      description: body.description,
      required: body.required,
      examples: Object.entries(body.content || {}).map(([media, content]) => {
        const example = Object.values(content.examples || {})
          .map((input) => resolve<{ value?: unknown }>(input, spec))
          .find((input) => input && 'value' in input);
        const explicit = 'example' in content || example != null;
        const sample = 'example' in content ? content.example
          : example ? example.value : schemaExample(content.schema, spec);
        return { media, example: sample == null && !explicit ? undefined : JSON.stringify(sample, null, 2) };
      }),
    },
    responses: Object.entries(item.operation.responses || {}).map(([code, input]) => ({
      code,
      description: resolve<OpenApiResponse>(input, spec)?.description || '暂无说明',
    })),
  };
}
