import { env } from '../config/env.js';

export class AuthService {
  validateApiKey(key: string): boolean {
    if (!env.SIRI_API_KEY) return true; // Disabled auth if not set
    return key === env.SIRI_API_KEY;
  }
}
