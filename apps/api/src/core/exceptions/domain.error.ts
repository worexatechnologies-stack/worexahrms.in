export abstract class DomainError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'DOMAIN_ERROR',
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class DomainConflictError extends DomainError {
  constructor(message: string) {
    super(message, 'DOMAIN_CONFLICT');
  }
}

export class DomainValidationError extends DomainError {
  constructor(message: string) {
    super(message, 'DOMAIN_VALIDATION');
  }
}
