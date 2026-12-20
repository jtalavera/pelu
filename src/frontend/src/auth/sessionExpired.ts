/**
 * A call to the API answered 401 and the session token is really dead (expired after 8 h without the
 * tab refreshing it, e.g. a laptop that slept overnight, or revoked). `femmeJson` raises this event so
 * the shell of the app can do what the periodic refresh does when it meets the same 401: end the
 * session and go to the login with the «Tu sesión expiró» notice, instead of leaving the screen with
 * a generic «Ocurrió un error inesperado».
 */
const EVENT = "femme:session-expired";

let notified = false;

/** Raised once per dead session (several calls can fail together). */
export function notifySessionExpired(): void {
  if (notified) return;
  notified = true;
  window.dispatchEvent(new Event(EVENT));
}

/** Subscribes the shell; returns the unsubscribe function. A new subscription re-arms the notice. */
export function onSessionExpired(handler: () => void): () => void {
  notified = false;
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
