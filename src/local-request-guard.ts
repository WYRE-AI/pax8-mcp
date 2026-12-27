import type { IncomingHttpHeaders } from "node:http";
import { isIPv4 } from "node:net";

function isLoopbackAuthority(authority: string): boolean {
  // Accept only a hostname and optional port, never userinfo or a URL path.
  const match = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::(\d+))?$/i.exec(authority);
  if (!match || (match[2] && Number(match[2]) > 65535)) return false;
  const host = match[1].toLowerCase();
  return host === "localhost" || host === "[::1]" || isIPv4(host);
}

export function isLocalRequest({ host, origin }: IncomingHttpHeaders): boolean {
  if (!host || !isLoopbackAuthority(host)) return false;
  if (origin === undefined) return true;
  const match = /^https?:\/\/(.+)$/i.exec(origin);
  return !!match && isLoopbackAuthority(match[1]);
}
