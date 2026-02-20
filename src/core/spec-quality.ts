import { OpenAPIV3 } from 'openapi-types';
import { EndpointInfo } from './indexer.js';

export interface QualityIssue {
  severity: 'error' | 'warning' | 'info';
  path: string;
  rule: string;
  message: string;
}

export interface QualityReport {
  totalEndpoints: number;
  totalSchemas: number;
  issues: QualityIssue[];
  score: number;
  summary: {
    endpointsWithoutSummary: number;
    endpointsWithoutDescription: number;
    schemasWithoutDescription: number;
    propertiesWithoutDescription: number;
    endpointsWithoutExamples: number;
  };
}

export function analyzeSpecQuality(
  endpoints: Map<string, EndpointInfo>,
  schemas: Map<string, OpenAPIV3.SchemaObject>,
  specName?: string,
): QualityReport {
  const issues: QualityIssue[] = [];

  // Filter endpoints and schemas by specName if provided
  const filteredEndpoints = specName
    ? new Map(Array.from(endpoints).filter(([, ep]) => ep.specName === specName))
    : endpoints;

  for (const [, ep] of filteredEndpoints) {
    if (!ep.operation.summary) {
      issues.push({
        severity: 'warning',
        path: `${ep.method} ${ep.path}`,
        rule: 'endpoint-summary',
        message: 'Endpoint missing summary',
      });
    }

    if (!ep.operation.description) {
      issues.push({
        severity: 'info',
        path: `${ep.method} ${ep.path}`,
        rule: 'endpoint-description',
        message: 'Endpoint missing description',
      });
    }

    const responses = ep.operation.responses;
    if (responses) {
      const successResponse = responses['200'] || responses['201'];
      if (successResponse && !('$ref' in successResponse)) {
        const json = (successResponse as OpenAPIV3.ResponseObject).content?.['application/json'];
        if (json && !json.example && !json.examples) {
          issues.push({
            severity: 'warning',
            path: `${ep.method} ${ep.path}`,
            rule: 'response-example',
            message: 'Success response missing example',
          });
        }
      }
    }
  }

  for (const [name, schema] of schemas) {
    if (!schema.description) {
      issues.push({
        severity: 'info',
        path: `schemas/${name}`,
        rule: 'schema-description',
        message: 'Schema missing description',
      });
    }

    if (schema.properties) {
      for (const [prop, propSchema] of Object.entries(schema.properties)) {
        const ps = propSchema as OpenAPIV3.SchemaObject;
        if (!ps.description) {
          issues.push({
            severity: 'info',
            path: `schemas/${name}/${prop}`,
            rule: 'property-description',
            message: `Property '${prop}' missing description`,
          });
        }
      }
    }
  }

  const totalItems = filteredEndpoints.size + schemas.size;
  const weightedIssues = issues.reduce((sum, i) => {
    return sum + (i.severity === 'error' ? 3 : i.severity === 'warning' ? 2 : 1);
  }, 0);
  const score = totalItems === 0 ? 100 : Math.max(0, Math.round(100 - (weightedIssues / totalItems) * 10));

  return {
    totalEndpoints: filteredEndpoints.size,
    totalSchemas: schemas.size,
    issues,
    score,
    summary: {
      endpointsWithoutSummary: issues.filter(i => i.rule === 'endpoint-summary').length,
      endpointsWithoutDescription: issues.filter(i => i.rule === 'endpoint-description').length,
      schemasWithoutDescription: issues.filter(i => i.rule === 'schema-description').length,
      propertiesWithoutDescription: issues.filter(i => i.rule === 'property-description').length,
      endpointsWithoutExamples: issues.filter(i => i.rule === 'response-example').length,
    },
  };
}
