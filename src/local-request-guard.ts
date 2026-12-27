import type { IncomingHttpHeaders } from "node:http";
import { isIPv4 } from "node:net";

function isLoopbackAuthority(authority: string): boolean {
  // Accept only a hostname and optional port, never userinfo or a URL path.
  const match = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::(\d+))?$/i.exec(authority);
  if (!match || (match[2] && Number(match[2]) > 65535)) return false;
  const host = match[1].toLowerCase();
  return host === "localhost" || host === "[::1]" || isIPv4(host);
}

/**
 * Requires a loopback Host (localhost, 127.0.0.0/8, or [::1]) with an optional
 * valid port. A missing Host is rejected. Origin is optional, but when present
 * it must be an HTTP or HTTPS origin with a loopback host. The guard rejects
 * "null", other schemes, paths, and foreign hosts.
 */
export function isLocalRequest({ host, origin }: IncomingHttpHeaders): boolean {
  if (!host || !isLoopbackAuthority(host)) return false;
  if (origin === undefined) return true;
  const match = /^https?:\/\/(.+)$/i.exec(origin);
  return !!match && isLoopbackAuthority(match[1]);
}
