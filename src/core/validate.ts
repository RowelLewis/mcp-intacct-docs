export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function requireString(args: Record<string, unknown>, field: string): string {
  const value = args[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`'${field}' is required and must be a non-empty string`);
  }
  return value.trim();
}

export function optionalString(args: Record<string, unknown>, field: string): string | undefined {
  const value = args[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new ValidationError(`'${field}' must be a string`);
  }
  return value.trim() || undefined;
}

export function optionalNumber(
  args: Record<string, unknown>,
  field: string,
  defaultValue: number,
  min?: number,
  max?: number,
): number {
  const value = args[field];
  if (value === undefined || value === null) return defaultValue;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    throw new ValidationError(`'${field}' must be a number`);
  }
  if (min !== undefined && num < min) {
    throw new ValidationError(`'${field}' must be >= ${min}`);
  }
  if (max !== undefined && num > max) {
    throw new ValidationError(`'${field}' must be <= ${max}`);
  }
  return num;
}

export function requireEnum<T extends string>(
  args: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T {
  const value = requireString(args, field).toUpperCase() as T;
  if (!allowed.includes(value)) {
    throw new ValidationError(`'${field}' must be one of: ${allowed.join(', ')}`);
  }
  return value;
}
