export class AppError extends Error {
  constructor(message: string, public statusCode: number = 500) {
    super(message);
    this.name = 'AppError';
  }
}

export class AuthenticationError extends AppError {
  constructor(message: string = 'Unauthorized') {
    super(message, 401);
    this.name = 'AuthenticationError';
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400);
    this.name = 'ValidationError';
  }
}

export class PluginError extends AppError {
  constructor(message: string) {
    super(message, 500);
    this.name = 'PluginError';
  }
}

export class AIError extends AppError {
  constructor(message: string) {
    super(message, 502);
    this.name = 'AIError';
  }
}

export class CommandError extends AppError {
  constructor(message: string) {
    super(message, 500);
    this.name = 'CommandError';
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = 'Not Found') {
    super(message, 404);
    this.name = 'NotFoundError';
  }
}
