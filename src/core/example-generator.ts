import { OpenAPIV3 } from 'openapi-types';

/**
 * Generate realistic example JSON payloads from OpenAPI schemas.
 *
 * Priority order for each property:
 *   1. schema.example (explicit example)
 *   2. schema.default (default value)
 *   3. schema.enum[0] (first enum value)
 *   4. Format-based inference (date, email, uuid, etc.)
 *   5. Description-based inference
 *   6. Type-based fallback
 */
export function generateExample(
  schema: OpenAPIV3.SchemaObject,
  maxDepth: number = 3,
): unknown {
  return generateValue(schema, maxDepth, 0);
}

function mergeAllOf(schema: OpenAPIV3.SchemaObject): OpenAPIV3.SchemaObject {
  if (!('allOf' in schema) || !Array.isArray(schema.allOf)) return schema;

  const merged: OpenAPIV3.SchemaObject = { type: 'object', properties: {}, required: [] };
  for (const sub of schema.allOf) {
    const s = sub as OpenAPIV3.SchemaObject;
    if (s.properties) {
      for (const key of Object.keys(s.properties)) {
        if (key === '__proto__' || key === 'constructor') continue;
        merged.properties![key] = s.properties[key];
      }
    }
    if (s.required) (merged.required as string[]).push(...s.required);
    if (s.description && !merged.description) merged.description = s.description;
  }
  if (schema.description) merged.description = schema.description;
  return merged;
}

function generateValue(
  schema: OpenAPIV3.SchemaObject,
  maxDepth: number,
  depth: number,
): unknown {
  if (schema.example !== undefined) return schema.example;
  if ((schema as Record<string, unknown>).default !== undefined) return (schema as Record<string, unknown>).default;
  if (schema.enum) return schema.enum[0];
  if (depth >= maxDepth) return placeholder(schema);

  const resolved = mergeAllOf(schema);
  if (resolved !== schema) return generateValue(resolved, maxDepth, depth);

  if (schema.oneOf || schema.anyOf) {
    const variants = (schema.oneOf ?? schema.anyOf) as OpenAPIV3.SchemaObject[];
    if (variants.length > 0) return generateValue(variants[0], maxDepth, depth);
  }

  switch (schema.type) {
    case 'object':
      return generateObject(schema, maxDepth, depth);
    case 'array':
      return generateArray(schema as OpenAPIV3.ArraySchemaObject, maxDepth, depth);
    case 'string':
      return inferString(schema);
    case 'integer':
      return schema.minimum ?? 1;
    case 'number':
      return schema.minimum ?? 1.0;
    case 'boolean':
      return false;
    default:
      return null;
  }
}

function inferString(schema: OpenAPIV3.SchemaObject): string {
  switch (schema.format) {
    case 'date': return '2024-01-15';
    case 'date-time': return '2024-01-15T09:30:00Z';
    case 'email': return 'user@example.com';
    case 'uri':
    case 'url': return 'https://example.com';
    case 'uuid': return '550e8400-e29b-41d4-a716-446655440000';
    case 'ipv4': return '192.168.1.1';
  }

  const desc = (schema.description ?? '').toLowerCase();
  if (desc.includes('id') || desc.includes('identifier')) return 'abc123';
  if (desc.includes('name')) return 'Example Name';
  if (desc.includes('description')) return 'A sample description';
  if (desc.includes('email')) return 'user@example.com';
  if (desc.includes('date')) return '2024-01-15';
  if (desc.includes('amount') || desc.includes('price')) return '100.00';
  if (desc.includes('currency')) return 'USD';

  if (schema.minLength) return 'x'.repeat(schema.minLength);
  if (schema.maxLength && schema.maxLength < 10) return 'x'.repeat(schema.maxLength);

  return 'string';
}

function generateObject(
  schema: OpenAPIV3.SchemaObject,
  maxDepth: number,
  depth: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!schema.properties) return result;

  const required = new Set(schema.required ?? []);
  const entries = Object.entries(schema.properties).sort(([a], [b]) => {
    const aReq = required.has(a) ? 0 : 1;
    const bReq = required.has(b) ? 0 : 1;
    return aReq - bReq;
  });

  for (const [key, prop] of entries) {
    result[key] = generateValue(prop as OpenAPIV3.SchemaObject, maxDepth, depth + 1);
  }
  return result;
}

function generateArray(
  schema: OpenAPIV3.ArraySchemaObject,
  maxDepth: number,
  depth: number,
): unknown[] {
  if (!schema.items) return [];
  return [generateValue(schema.items as OpenAPIV3.SchemaObject, maxDepth, depth + 1)];
}

function placeholder(schema: OpenAPIV3.SchemaObject): unknown {
  switch (schema.type) {
    case 'string': return '...';
    case 'number':
    case 'integer': return 0;
    case 'boolean': return false;
    case 'array': return [];
    case 'object': return {};
    default: return null;
  }
}
