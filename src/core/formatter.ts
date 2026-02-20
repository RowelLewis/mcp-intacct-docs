import { OpenAPIV3 } from 'openapi-types';
import { EndpointInfo } from './indexer.js';
import { QualityReport } from './spec-quality.js';

/**
 * ResponseFormatter: Single Responsibility - Format data for LLM consumption.
 */
export class ResponseFormatter {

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

    if (operation.parameters && operation.parameters.length > 0) {
      md += this.formatParameters(operation.parameters);
    }

    if (operation.requestBody) {
      md += this.formatRequestBody(operation.requestBody);
    }

    if (operation.responses) {
      md += this.formatResponses(operation.responses);
    }

    return md;
  }

  private formatParameters(parameters: (OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject)[]): string {
    let md = `## Parameters\n\n`;

    const pathParams = parameters.filter(p => 'in' in p && p.in === 'path');
    const queryParams = parameters.filter(p => 'in' in p && p.in === 'query');
    const headerParams = parameters.filter(p => 'in' in p && p.in === 'header');

    if (pathParams.length > 0) {
      md += `### Path Parameters\n\n`;
      for (const param of pathParams) {
        if ('name' in param) md += this.formatParameter(param);
      }
    }

    if (queryParams.length > 0) {
      md += `### Query Parameters\n\n`;
      for (const param of queryParams) {
        if ('name' in param) md += this.formatParameter(param);
      }
    }

    if (headerParams.length > 0) {
      md += `### Header Parameters\n\n`;
      for (const param of headerParams) {
        if ('name' in param) md += this.formatParameter(param);
      }
    }

    return md + '\n';
  }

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

  private formatRequestBody(requestBody: OpenAPIV3.RequestBodyObject | OpenAPIV3.ReferenceObject): string {
    if ('$ref' in requestBody) return '';

    let md = `## Request Body\n\n`;

    if (requestBody.description) {
      md += `${requestBody.description}\n\n`;
    }

    const required = requestBody.required ? '**Required**' : '_Optional_';
    md += `${required}\n\n`;

    const jsonContent = requestBody.content?.['application/json'];
    if (jsonContent?.schema) {
      md += `### Schema\n\n`;
      md += '```json\n';
      md += this.schemaToExample(jsonContent.schema as OpenAPIV3.SchemaObject);
      md += '\n```\n\n';
    }

    if (jsonContent?.examples || jsonContent?.example) {
      md += `### Example\n\n`;
      md += '```json\n';
      const exampleObj = jsonContent.examples
        ? Object.values(jsonContent.examples)[0]
        : jsonContent.example;
      // OpenAPI named examples are Example Objects with a `value` field; unwrap it.
      const example = exampleObj && typeof exampleObj === 'object' && 'value' in exampleObj
        ? (exampleObj as { value: unknown }).value
        : exampleObj;
      md += JSON.stringify(example, null, 2);
      md += '\n```\n\n';
    }

    return md;
  }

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

  private mergeAllOf(schema: OpenAPIV3.SchemaObject): OpenAPIV3.SchemaObject {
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

  private schemaToExample(rawSchema: OpenAPIV3.SchemaObject, maxDepth: number = 2, currentDepth: number = 0): string {
    const schema = this.mergeAllOf(rawSchema);

    if (currentDepth >= maxDepth) {
      return '{ /* ... */ }';
    }

    if (schema.example !== undefined) {
      return JSON.stringify(schema.example, null, 2);
    }

    if (schema.type === 'object' && schema.properties) {
      const props: Record<string, unknown> = {};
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

    return JSON.stringify(this.schemaValueExample(schema, maxDepth, currentDepth), null, 2);
  }

  private schemaValueExample(rawSchema: OpenAPIV3.SchemaObject, maxDepth: number, currentDepth: number): unknown {
    const schema = this.mergeAllOf(rawSchema);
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
   * Format search results, including relevance score.
   */
  formatSearchResults(results: Array<{ endpoint: EndpointInfo; score: number }>, query?: string): string {
    if (results.length === 0) {
      return query
        ? `No endpoints found matching "${query}". Try different keywords or check spelling.`
        : 'No endpoints found matching your query.';
    }

    let md = `# Search Results (${results.length} found)\n\n`;

    for (const { endpoint, score } of results) {
      const { method, path, operation } = endpoint;
      md += `## ${method} ${path}\n`;
      if (operation.summary) md += `${operation.summary}\n`;
      if (operation.operationId) md += `_Operation ID: \`${operation.operationId}\`_\n`;
      md += `_Relevance: ${score.toFixed(1)}_\n`;
      md += '\n';
    }

    return md;
  }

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

  formatTags(tags: Array<{ name: string; count: number }>): string {
    let md = `# API Tags (${tags.length} total)\n\n`;

    for (const { name, count } of tags) {
      md += `- **${name}** (${count} endpoint${count !== 1 ? 's' : ''})\n`;
    }

    return md;
  }

  /**
   * Format list of schema names with optional truncation notice.
   */
  formatSchemaList(names: string[], total: number): string {
    let md = `# Schemas (${names.length} of ${total})\n\n`;
    for (const name of names) {
      md += `- \`${name}\`\n`;
    }
    if (names.length < total) {
      md += `\n_Use \`prefix\` to narrow results. ${total - names.length} more not shown._\n`;
    }
    return md;
  }

  /**
   * Format endpoints grouped under a tag.
   */
  formatEndpointsByTag(tag: string, endpoints: EndpointInfo[]): string {
    if (endpoints.length === 0) {
      return `No endpoints found for tag '${tag}'.\n\nUse 'list-tags' to see available tags.`;
    }
    let md = `# Tag: ${tag} (${endpoints.length} endpoints)\n\n`;
    for (const ep of endpoints) {
      md += `- **${ep.method}** \`${ep.path}\``;
      if (ep.operation.summary) md += ` — ${ep.operation.summary}`;
      md += '\n';
    }
    return md;
  }

  /**
   * Format a generated example payload.
   */
  formatGeneratedExample(method: string, path: string, example: unknown): string {
    return `# Example: ${method} ${path}\n\n\`\`\`json\n${JSON.stringify(example, null, 2)}\n\`\`\`\n`;
  }

  /**
   * Format a spec quality report.
   */
  formatQualityReport(report: QualityReport, minSeverity: 'error' | 'warning' | 'info', limit: number): string {
    const severityRank: Record<string, number> = { error: 0, warning: 1, info: 2 };
    const minRank = severityRank[minSeverity] ?? 2;

    const filtered = report.issues
      .filter(i => (severityRank[i.severity] ?? 2) <= minRank)
      .slice(0, limit);

    let md = `# Spec Quality Report\n\n`;
    md += `**Score:** ${report.score}/100\n\n`;
    md += `| Metric | Count |\n|--------|-------|\n`;
    md += `| Total endpoints | ${report.totalEndpoints} |\n`;
    md += `| Total schemas | ${report.totalSchemas} |\n`;
    md += `| Missing summaries | ${report.summary.endpointsWithoutSummary} |\n`;
    md += `| Missing descriptions | ${report.summary.endpointsWithoutDescription} |\n`;
    md += `| Schemas without description | ${report.summary.schemasWithoutDescription} |\n`;
    md += `| Properties without description | ${report.summary.propertiesWithoutDescription} |\n`;
    md += `| Missing response examples | ${report.summary.endpointsWithoutExamples} |\n\n`;

    if (filtered.length === 0) {
      md += `_No issues found at severity "${minSeverity}" or above._\n`;
    } else {
      md += `## Issues (showing ${filtered.length} of ${report.issues.filter(i => (severityRank[i.severity] ?? 2) <= minRank).length})\n\n`;
      for (const issue of filtered) {
        const icon = issue.severity === 'error' ? '❌' : issue.severity === 'warning' ? '⚠️' : 'ℹ️';
        md += `- ${icon} **[${issue.rule}]** \`${issue.path}\` — ${issue.message}\n`;
      }
    }

    return md;
  }
}
