import { OpenAPIV3 } from 'openapi-types';
import { fuzzyScore } from './fuzzy.js';
import { Logger } from './logging.js';

/**
 * Data structures for indexed endpoint information.
 */
export interface EndpointInfo {
  path: string;
  method: string;
  operation: OpenAPIV3.OperationObject;
  specName: string;
}

export interface SearchResult {
  endpoint: EndpointInfo;
  score: number;
}

interface SchemaEntry {
  schema: OpenAPIV3.SchemaObject;
  specName: string;
}

/**
 * APIIndexer: Single Responsibility - Build and maintain searchable indexes.
 */
export class APIIndexer {
  // Fast O(1) lookups
  private endpoints = new Map<string, EndpointInfo>();
  private schemas = new Map<string, SchemaEntry>();
  private tags = new Map<string, EndpointInfo[]>();
  private operationIds = new Map<string, EndpointInfo>();
  private specNames = new Set<string>();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  /**
   * Build all indexes from a loaded OpenAPI spec.
   */
  buildIndexes(spec: OpenAPIV3.Document, specName: string): void {
    this.specNames.add(specName);
    this.indexPaths(spec, specName);
    this.indexSchemas(spec, specName);

    this.logger.debug('Indexes built', { spec: specName, endpoints: this.endpoints.size, schemas: this.schemas.size });
  }

  private indexPaths(spec: OpenAPIV3.Document, specName: string): void {
    if (!spec.paths) return;

    for (const [path, pathItem] of Object.entries(spec.paths)) {
      if (!pathItem) continue;

      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const operation = pathItem[method];
        if (!operation) continue;

        const info: EndpointInfo = { path, method: method.toUpperCase(), operation, specName };
        const key = `${method.toUpperCase()}:${path}`;
        this.endpoints.set(key, info);

        if (operation.operationId) {
          this.operationIds.set(operation.operationId, info);
        }

        if (operation.tags) {
          for (const tag of operation.tags) {
            if (!this.tags.has(tag)) {
              this.tags.set(tag, []);
            }
            this.tags.get(tag)!.push(info);
          }
        }
      }
    }
  }

  private indexSchemas(spec: OpenAPIV3.Document, specName: string): void {
    if (!spec.components?.schemas) return;

    for (const [name, schema] of Object.entries(spec.components.schemas)) {
      this.schemas.set(name, { schema: schema as OpenAPIV3.SchemaObject, specName });
    }
  }

  findEndpoint(method: string, path: string): EndpointInfo | undefined {
    return this.endpoints.get(`${method.toUpperCase()}:${path}`);
  }

  findByOperationId(operationId: string): EndpointInfo | undefined {
    return this.operationIds.get(operationId);
  }

  /**
   * Search endpoints using fuzzy multi-term matching.
   * Each term must match at least one field; results ranked by average score.
   */
  searchEndpoints(query: string, limit: number = 10, specName?: string): SearchResult[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const results: SearchResult[] = [];
    const MIN_SCORE = 0.15;

    const fields = (info: EndpointInfo) => [
      { text: info.path, weight: 10 },
      { text: info.operation.operationId ?? '', weight: 8 },
      { text: info.operation.summary ?? '', weight: 5 },
      { text: info.operation.description ?? '', weight: 3 },
    ];

    for (const [, info] of this.endpoints) {
      if (specName && info.specName !== specName) continue;

      let totalScore = 0;
      let allTermsFound = true;

      for (const term of terms) {
        let bestTermScore = 0;
        for (const { text, weight } of fields(info)) {
          const s = fuzzyScore(term, text) * weight;
          if (s > bestTermScore) bestTermScore = s;
        }
        if (bestTermScore < MIN_SCORE) {
          allTermsFound = false;
          break;
        }
        totalScore += bestTermScore;
      }

      if (allTermsFound) {
        results.push({ endpoint: info, score: totalScore / terms.length });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  getEndpointsByTag(tag: string): EndpointInfo[] {
    return this.tags.get(tag) || [];
  }

  /**
   * Get all tags, optionally filtered by spec name.
   */
  getAllTags(specName?: string): Array<{ name: string; count: number }> {
    return Array.from(this.tags.entries())
      .map(([name, endpoints]) => {
        const filtered = specName ? endpoints.filter(e => e.specName === specName) : endpoints;
        return { name, count: filtered.length };
      })
      .filter(({ count }) => count > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  getSchema(name: string): OpenAPIV3.SchemaObject | undefined {
    return this.schemas.get(name)?.schema;
  }

  /**
   * List schema names, optionally filtered by prefix and/or spec name.
   */
  listSchemas(prefix?: string, limit: number = 50, specName?: string): { names: string[]; total: number } {
    let names = Array.from(this.schemas.entries())
      .filter(([, entry]) => !specName || entry.specName === specName)
      .map(([name]) => name)
      .sort();

    if (prefix) {
      const lowerPrefix = prefix.toLowerCase();
      names = names.filter(n => n.toLowerCase().startsWith(lowerPrefix));
    }

    return { names: names.slice(0, limit), total: names.length };
  }

  getAllSchemaNames(): string[] {
    return Array.from(this.schemas.keys()).sort();
  }

  getLoadedSpecs(): string[] {
    return Array.from(this.specNames).sort();
  }

  /**
   * Expose raw endpoint map for quality analysis.
   */
  getEndpointsMap(): Map<string, EndpointInfo> {
    return this.endpoints;
  }

  /**
   * Expose raw schema map (values only) for quality analysis.
   */
  getSchemasMap(): Map<string, OpenAPIV3.SchemaObject> {
    return new Map(Array.from(this.schemas.entries()).map(([k, v]) => [k, v.schema]));
  }

  getStats(): { endpointCount: number; schemaCount: number; tagCount: number; specs: string[] } {
    return {
      endpointCount: this.endpoints.size,
      schemaCount: this.schemas.size,
      tagCount: this.tags.size,
      specs: Array.from(this.specNames).sort(),
    };
  }
}
