import type { RequestHandler } from "express";
import { users } from "../../drizzle/schema";

// Middleware that injects a stable dev user onto the request so the
// rest of the server behaves as if a real user is signed in.
// This middleware is intentionally simple and development-focused.
const disableAuthMiddleware: RequestHandler = (req, _res, next) => {
  // Minimal shape matching `User` inferred from drizzle schema.
  // Use stable values so DB lookups using openId can be repeatable.
  const devUser = {
    id: 1,
    openId: "dev-user-openid",
    name: "Dev User",
    email: "dev@example.com",
    loginMethod: "email",
    role: "admin",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  } as any;

  // Attach to request for the context loader to use.
  (req as any)._devUser = devUser;
  next();
};

export default disableAuthMiddleware;
