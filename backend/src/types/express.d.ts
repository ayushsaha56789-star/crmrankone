import type { Principal } from '../modules/auth/principal.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate`. */
      auth?: Principal;
    }
  }
}

export {};
