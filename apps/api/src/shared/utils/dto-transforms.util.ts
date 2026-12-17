import { Transform, plainToInstance } from 'class-transformer';

export const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const toOptionalNumber = ({ value }: { value: unknown }) => {
  if (value === '' || value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : trimmed;
  }
  return value;
};

export function transformJsonNested<T extends object>(cls: new () => T) {
  return Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    let parsed: unknown = value;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        // Keep malformed JSON as a primitive string so @IsObject rejects it with 400.
        return value;
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return parsed;
    }
    return plainToInstance(cls, parsed, { enableImplicitConversion: false });
  });
}
