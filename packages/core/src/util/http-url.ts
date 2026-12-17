// An absolute http(s) URL without credentials: what an event's online address, a canonical link
// and an external piece of a newsletter (ADR 042) accept. Rejected: `SafeUrl`, which also takes a
// site-relative path, mailto and tel, none of which is a page elsewhere.
import { z } from 'zod';

/** Absolute http(s) URL without credentials, refused with `message`. */
export const httpUrl = (message: string) =>
  z
    .string()
    .max(2048)
    .refine((v) => {
      try {
        const u = new URL(v);
        return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
      } catch {
        return false;
      }
    }, message);
