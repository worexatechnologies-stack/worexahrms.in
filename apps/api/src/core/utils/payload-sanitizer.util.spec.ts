import { BadRequestException } from '@nestjs/common';
import {
  sanitizeReviewRatings,
  sanitizeStructuredPayload,
} from './payload-sanitizer.util';

describe('payload-sanitizer.util', () => {
  it('strips prototype pollution keys (__proto__, constructor, prototype) recursively', () => {
    const dirty = JSON.parse(
      '{"name":"Alice","__proto__":{"isAdmin":true},"nested":{"constructor":{"x":1},"prototype":"bad","ok":true}}',
    );
    const clean = sanitizeStructuredPayload(dirty) as any;

    expect(clean.name).toBe('Alice');
    expect(clean.nested).toEqual({ ok: true });
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
    expect(({} as any).isAdmin).toBeUndefined();
  });

  it('rejects excessively nested or oversized payloads to prevent JSONB DoS', () => {
    let deep: any = { leaf: 'x' };
    for (let i = 0; i < 12; i++) deep = { child: deep };

    expect(() => sanitizeStructuredPayload(deep, { maxDepth: 8 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      sanitizeStructuredPayload({ arr: new Array(20).fill('a') }, { maxArrayLength: 10 }),
    ).toThrow(BadRequestException);
  });

  it('normalizes performance review ratings into bounded flat numeric criteria', () => {
    const clean = sanitizeReviewRatings({
      delivery: 4.5,
      communication: '99',
      nested: { evil: true },
      __proto__: 5,
    });
    expect(clean).toEqual({ delivery: 4.5, communication: 5 });
  });
});
