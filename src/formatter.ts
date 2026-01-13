import { OpenAPIV3 } from 'openapi-types';
import { EndpointInfo } from './indexer.js';

/**
 * ResponseFormatter: Single Responsibility - Format data for LLM consumption.
 * 
 * Uncle Bob: "Functions should do one thing. They should do it well. 
 * They should do it only."
 * 
 * This class formats. Period. Clean, readable markdown output.
 */
export class ResponseFormatter {
  
  /**
   * Format complete endpoint documentation.
   */
  formatEndpointDocs(info: EndpointInfo): string {
    const { path, method, operation } = info;
    
    let md = `# ${method} ${path}\n\n`;
    
    if (operation.summary) {
      md += `**${operation.summary}**\n\n`;
    }
    
    if (operation.description) {
      md += `${operation.description}\n\n`;
    }
    
    if (operation.operationId) {
      md += `**Operation ID:** \`${operation.operationId}\`\n\n`;
    }
    
    if (operation.tags && operation.tags.length > 0) {
      md += `**Tags:** ${operation.tags.map(t => `\`${t}\``).join(', ')}\n\n`;
    }
    
    // Parameters
    if (operation.parameters && operation.parameters.length > 0) {
      md += this.formatParameters(operation.parameters);
    }
    
    // Request body
    if (operation.requestBody) {
      md += this.formatRequestBody(operation.requestBody);
    }
    
    // Responses
    if (operation.responses) {
      md += this.formatResponses(operation.responses);
    }
    
    return md;
  }
  
  /**
   * Format parameters section.
   */
  private formatParameters(parameters: (OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject)[]): string {
    let md = `## Parameters\n\n`;
    
    const pathParams = parameters.filter(p => 'in' in p && p.in === 'path');
    const queryParams = parameters.filter(p => 'in' in p && p.in === 'query');
    const headerParams = parameters.filter(p => 'in' in p && p.in === 'header');
    
    if (pathParams.length > 0) {
      md += `### Path Parameters\n\n`;
      for (const param of pathParams) {
        if ('name' in param) {
          md += this.formatParameter(param);
        }
      }
    }
    
    if (queryParams.length > 0) {
      md += `### Query Parameters\n\n`;
      for (const param of queryParams) {
        if ('name' in param) {
          md += this.formatParameter(param);
        }
      }
    }
    
    if (headerParams.length > 0) {
      md += `### Header Parameters\n\n`;
      for (const param of headerParams) {
        if ('name' in param) {
          md += this.formatParameter(param);
        }
      }
    }
    
    return md + '\n';
  }
  
  /**
   * Format a single parameter.
   */
  private formatParameter(param: OpenAPIV3.ParameterObject): string {
    const required = param.required ? ' **(required)**' : ' _(optional)_';
    const schema = param.schema as OpenAPIV3.SchemaObject;
    const type = schema?.type || 'any';
    
    let md = `- **\`${param.name}\`**${required} - ${type}\n`;
    
    if (param.description) {
      md += `  ${param.description}\n`;
    }
    
    if (schema?.enum) {
      md += `  Allowed values: ${schema.enum.map(v => `\`${v}\``).join(', ')}\n`;
    }
    
    if (schema?.example !== undefined) {
      md += `  Example: \`${schema.example}\`\n`;
    }
    
    return md + '\n';
  }
  
  /**
   * Format request body section.
   */
  private formatRequestBody(requestBody: OpenAPIV3.RequestBodyObject | OpenAPIV3.ReferenceObject): string {
    if ('$ref' in requestBody) return ''; // Should be dereferenced already
    
    let md = `## Request Body\n\n`;
    
    if (requestBody.description) {
      md += `${requestBody.description}\n\n`;
    }
    
    const required = requestBody.required ? '**Required**' : '_Optional_';
    md += `${required}\n\n`;
    
    // Handle JSON content
    const jsonContent = requestBody.content?.['application/json'];
    if (jsonContent?.schema) {
      md += `### Schema\n\n`;
      md += '```json\n';
      md += this.schemaToExample(jsonContent.schema as OpenAPIV3.SchemaObject);
      md += '\n```\n\n';
    }
    
    // Include example if available
    if (jsonContent?.examples || jsonContent?.example) {
      md += `### Example\n\n`;
      md += '```json\n';
      const example = jsonContent.examples 
        ? Object.values(jsonContent.examples)[0]
        : jsonContent.example;
      md += JSON.stringify(example, null, 2);
      md += '\n```\n\n';
    }
    
    return md;
  }
  
  /**
   * Format responses section.
   */
  private formatResponses(responses: OpenAPIV3.ResponsesObject): string {
    let md = `## Responses\n\n`;
    
    for (const [status, response] of Object.entries(responses)) {
      if ('$ref' in response) continue;
      
      md += `### ${status}\n\n`;
      
      if (response.description) {
        md += `${response.description}\n\n`;
      }
      
      const jsonContent = response.content?.['application/json'];
      if (jsonContent?.schema) {
        md += '```json\n';
        md += this.schemaToExample(jsonContent.schema as OpenAPIV3.SchemaObject, 2);
        md += '\n```\n\n';
      }
    }
    
    return md;
  }
  
  /**
   * Convert schema to example JSON structure.
   * Respects Uncle Bob's "small functions" principle.
   */
  private schemaToExample(schema: OpenAPIV3.SchemaObject, maxDepth: number = 2, currentDepth: number = 0): string {
    if (currentDepth >= maxDepth) {
      return '{ /* ... */ }';
    }
    
    if (schema.example !== undefined) {
      return JSON.stringify(schema.example, null, 2);
    }
    
    if (schema.type === 'object' && schema.properties) {
      const props: Record<string, any> = {};
      for (const [key, prop] of Object.entries(schema.properties)) {
        const propSchema = prop as OpenAPIV3.SchemaObject;
        props[key] = this.schemaValueExample(propSchema, maxDepth, currentDepth + 1);
      }
      return JSON.stringify(props, null, 2);
    }
    
    if (schema.type === 'array' && schema.items) {
      const itemSchema = schema.items as OpenAPIV3.SchemaObject;
      return JSON.stringify([this.schemaValueExample(itemSchema, maxDepth, currentDepth + 1)], null, 2);
    }
    
    return this.schemaValueExample(schema, maxDepth, currentDepth);
  }
  
  /**
   * Get example value for a schema.
   */
  private schemaValueExample(schema: OpenAPIV3.SchemaObject, maxDepth: number, currentDepth: number): any {
    if (schema.example !== undefined) return schema.example;
    if (schema.enum) return schema.enum[0];
    
    if (currentDepth >= maxDepth) return '...';
    
    switch (schema.type) {
      case 'string': return 'string';
      case 'number': return 0;
      case 'integer': return 0;
      case 'boolean': return false;
      case 'array': return [];
      case 'object': return {};
      default: return null;
    }
  }
  
  /**
   * Format search results.
   */
  formatSearchResults(results: Array<{ endpoint: EndpointInfo; score: number }>): string {
    if (results.length === 0) {
      return 'No endpoints found matching your query.';
    }
    
    let md = `# Search Results (${results.length} found)\n\n`;
    
    for (const { endpoint } of results) {
      const { method, path, operation } = endpoint;
      md += `## ${method} ${path}\n`;
      if (operation.summary) {
        md += `${operation.summary}\n`;
      }
      if (operation.operationId) {
        md += `_Operation ID: \`${operation.operationId}\`_\n`;
      }
      md += '\n';
    }
    
    return md;
  }
  
  /**
   * Format schema documentation.
   */
  formatSchema(name: string, schema: OpenAPIV3.SchemaObject): string {
    let md = `# Schema: ${name}\n\n`;
    
    if (schema.description) {
      md += `${schema.description}\n\n`;
    }
    
    if (schema.type) {
      md += `**Type:** \`${schema.type}\`\n\n`;
    }
    
    if (schema.properties) {
      md += `## Properties\n\n`;
      
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        const prop = propSchema as OpenAPIV3.SchemaObject;
        const required = schema.required?.includes(propName) ? ' **(required)**' : ' _(optional)_';
        const type = prop.type || 'any';
        
        md += `### \`${propName}\`${required}\n`;
        md += `**Type:** \`${type}\`\n\n`;
        
        if (prop.description) {
          md += `${prop.description}\n\n`;
        }
        
        if (prop.enum) {
          md += `**Allowed values:** ${prop.enum.map(v => `\`${v}\``).join(', ')}\n\n`;
        }
        
        if (prop.example !== undefined) {
          md += `**Example:** \`${prop.example}\`\n\n`;
        }
      }
    }
    
    if (schema.example) {
      md += `## Example\n\n`;
      md += '```json\n';
      md += JSON.stringify(schema.example, null, 2);
      md += '\n```\n';
    }
    
    return md;
  }
  
  /**
   * Format tag list.
   */
  formatTags(tags: Array<{ name: string; count: number }>): string {
    let md = `# API Tags (${tags.length} total)\n\n`;
    
    for (const { name, count } of tags) {
      md += `- **${name}** (${count} endpoint${count !== 1 ? 's' : ''})\n`;
    }
    
    return md;
  }
}
