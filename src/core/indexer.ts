import { OpenAPIV3 } from 'openapi-types';

/**
 * Data structures for indexed endpoint information.
 * Clean interfaces - Open/Closed Principle in action.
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

/**
 * APIIndexer: Single Responsibility - Build and maintain searchable indexes.
 * 
 * Uncle Bob: "Gather together the things that change for the same reasons. 
 * Separate those things that change for different reasons."
 * 
 * This class indexes. It doesn't load specs. It doesn't format responses.
 */
export class APIIndexer {
  // Fast O(1) lookups
  private endpoints = new Map<string, EndpointInfo>();
  private schemas = new Map<string, OpenAPIV3.SchemaObject>();
  private tags = new Map<string, EndpointInfo[]>();
  private operationIds = new Map<string, EndpointInfo>();
  private specNames = new Set<string>();
  
  /**
   * Build all indexes from a loaded OpenAPI spec.
   */
  buildIndexes(spec: OpenAPIV3.Document, specName: string): void {
    this.specNames.add(specName);
    this.indexPaths(spec, specName);
    this.indexSchemas(spec, specName);
    
    const endpointCount = this.endpoints.size;
    const schemaCount = this.schemas.size;
    console.error(`[APIIndexer] Indexed ${endpointCount} endpoints, ${schemaCount} schemas for '${specName}'`);
  }
  
  /**
   * Index all paths and operations.
   */
  private indexPaths(spec: OpenAPIV3.Document, specName: string): void {
    if (!spec.paths) return;
    
    for (const [path, pathItem] of Object.entries(spec.paths)) {
      if (!pathItem) continue;
      
      // Index each HTTP method
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const operation = pathItem[method];
        if (!operation) continue;
        
        const info: EndpointInfo = { path, method: method.toUpperCase(), operation, specName };
        
        // Primary index: method:path
        const key = `${method.toUpperCase()}:${path}`;
        this.endpoints.set(key, info);
        
        // Secondary index: operationId
        if (operation.operationId) {
          this.operationIds.set(operation.operationId, info);
        }
        
        // Tertiary index: tags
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
  
  /**
   * Index all component schemas.
   */
  private indexSchemas(spec: OpenAPIV3.Document, specName: string): void {
    if (!spec.components?.schemas) return;
    
    for (const [name, schema] of Object.entries(spec.components.schemas)) {
      // Schemas are already dereferenced by swagger-parser
      this.schemas.set(name, schema as OpenAPIV3.SchemaObject);
    }
  }
  
  /**
   * Find endpoint by method and path (exact match).
   */
  findEndpoint(method: string, path: string): EndpointInfo | undefined {
    return this.endpoints.get(`${method.toUpperCase()}:${path}`);
  }
  
  /**
   * Find endpoint by operation ID.
   */
  findByOperationId(operationId: string): EndpointInfo | undefined {
    return this.operationIds.get(operationId);
  }
  
  /**
   * Search endpoints by query string.
   * Simple but effective: substring matching across path, summary, description.
   */
  searchEndpoints(query: string, limit: number = 10): SearchResult[] {
    const lowerQuery = query.toLowerCase();
    const results: SearchResult[] = [];
    
    for (const [key, info] of this.endpoints) {
      let score = 0;
      
      // Score path matches higher
      if (info.path.toLowerCase().includes(lowerQuery)) {
        score += 10;
      }
      
      // Score summary matches
      if (info.operation.summary?.toLowerCase().includes(lowerQuery)) {
        score += 5;
      }
      
      // Score description matches
      if (info.operation.description?.toLowerCase().includes(lowerQuery)) {
        score += 3;
      }
      
      // Score operationId matches
      if (info.operation.operationId?.toLowerCase().includes(lowerQuery)) {
        score += 8;
      }
      
      if (score > 0) {
        results.push({ endpoint: info, score });
      }
    }
    
    // Sort by score descending, limit results
    return results
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
  
  /**
   * Get all endpoints for a tag.
   */
  getEndpointsByTag(tag: string): EndpointInfo[] {
    return this.tags.get(tag) || [];
  }
  
  /**
   * Get all tags with metadata.
   */
  getAllTags(): Array<{ name: string; count: number }> {
    return Array.from(this.tags.entries())
      .map(([name, endpoints]) => ({ name, count: endpoints.length }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  
  /**
   * Get schema by name.
   */
  getSchema(name: string): OpenAPIV3.SchemaObject | undefined {
    return this.schemas.get(name);
  }
  
  /**
   * Get all schema names.
   */
  getAllSchemaNames(): string[] {
    return Array.from(this.schemas.keys()).sort();
  }

  /**
   * Get basic index statistics for observability and health checks.
   */
  getStats(): { endpointCount: number; schemaCount: number; tagCount: number; specs: string[] } {
    return {
      endpointCount: this.endpoints.size,
      schemaCount: this.schemas.size,
      tagCount: this.tags.size,
      specs: Array.from(this.specNames).sort(),
    };
  }
}
