/** Prevent serverless deployments from accidentally calling services on their own loopback. */
export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1' || normalized === '0.0.0.0';
}

export function isUnsafeProductionServiceUrl(url: string, production = process.env.NODE_ENV === 'production'): boolean {
  if (!production) return false;
  try {
    const parsed = new URL(url);
    return !['http:', 'https:'].includes(parsed.protocol) || isLoopbackHost(parsed.hostname);
  } catch {
    return true;
  }
}
