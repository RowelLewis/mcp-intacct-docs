import SwaggerParser from '@apidevtools/swagger-parser';
import { OpenAPIV3 } from 'openapi-types';
import { Logger } from './logging.js';

/**
 * SpecLoader: Single Responsibility - Load and dereference OpenAPI specifications.
 *
 * Uncle Bob principle: A class should have one reason to change.
 * This class changes only if spec loading logic needs modification.
 */
export class SpecLoader {
  private specs: Map<string, OpenAPIV3.Document> = new Map();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  /**
   * Load an OpenAPI spec file and dereference all $ref pointers.
   * @param name - Identifier for the spec
   * @param path - File system path to the spec
   */
  async loadSpec(name: string, path: string): Promise<void> {
    try {
      // swagger-parser handles ALL the complexity:
      // - Reads YAML/JSON
      // - Validates OpenAPI structure
      // - Resolves all $ref pointers
      // - Handles circular references
      const api = await SwaggerParser.dereference(path, {
        resolve: {
          http: false,
        },
      }) as OpenAPIV3.Document;
      this.specs.set(name, api);

      const pathCount = Object.keys(api.paths || {}).length;
      this.logger.debug('Spec loaded', { spec: name, endpoints: pathCount });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to load spec '${name}' from ${path}: ${message}`);
    }
  }
  
  /**
   * Retrieve a loaded spec by name.
   */
  getSpec(name: string): OpenAPIV3.Document | undefined {
    return this.specs.get(name);
  }
  
  /**
   * Get all loaded spec names.
   */
  getSpecNames(): string[] {
    return Array.from(this.specs.keys());
  }
}
