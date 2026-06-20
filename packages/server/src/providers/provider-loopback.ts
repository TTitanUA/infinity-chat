// When @infinity/server runs in a container, a provider base URL pointing at the
// host loopback (e.g. a local LM Studio on http://127.0.0.1:1234) is unreachable
// — 127.0.0.1 is the container itself. The user still configures the natural
// localhost URL; we transparently rewrite the loopback host to the Docker host
// gateway (INFINITY_PROVIDER_LOOPBACK_HOST, set to host.docker.internal in the
// compose files) at request time. Outside Docker the env is unset → no-op.

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', '0.0.0.0', 'localhost', '::1', '[::1]']);

export function rewriteLoopbackHost(url: string, replacement: string | undefined): string {
  if (replacement === undefined || replacement.length === 0) {
    return url;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  if (!LOOPBACK_HOSTNAMES.has(parsed.hostname)) {
    return url;
  }

  parsed.hostname = replacement;
  return parsed.toString();
}

export function resolveProviderLoopbackHost(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const value = env.INFINITY_PROVIDER_LOOPBACK_HOST;
  return value !== undefined && value.trim().length > 0 ? value.trim() : undefined;
}
