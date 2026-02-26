export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Toggle authentication in the client. Set to `false` to disable auth flows.
export const AUTH_ENABLED = false;

// Generate login URL at runtime so redirect URI reflects the current origin.
export const getLoginUrl = () => {
  // When auth is disabled, return a harmless anchor so callers that
  // redirect to the login URL don't throw or navigate away.
  if (!AUTH_ENABLED) return "#";

  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);
  // Build a safe base. If VITE_OAUTH_PORTAL_URL is missing or invalid,
  // fall back to the current origin to avoid throwing "Invalid URL".
  let baseOrigin: string;
  try {
    baseOrigin = oauthPortalUrl ? new URL(String(oauthPortalUrl)).origin : window.location.origin;
  } catch (e) {
    baseOrigin = window.location.origin;
  }

  const url = new URL("/app-auth", baseOrigin);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");

  return url.toString();
};
