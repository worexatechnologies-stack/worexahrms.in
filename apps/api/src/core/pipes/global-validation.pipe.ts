import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { getValidationPipeOptions } from '../../config/validation.config';
import { sanitizeStructuredPayload } from '../utils/payload-sanitizer.util';

class HardenedValidationPipe extends ValidationPipe {
  async transform(value: unknown, metadata: ArgumentMetadata) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !(typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) &&
      (metadata.type === 'body' || metadata.type === 'query' || metadata.type === 'param')
    ) {
      const sanitized = sanitizeStructuredPayload(value);
      return super.transform(sanitized, metadata);
    }
    return super.transform(value, metadata);
  }
}

export function createGlobalValidationPipe(): ValidationPipe {
  return new HardenedValidationPipe(getValidationPipeOptions());
}
