import { createMiddleware } from 'hono/factory';
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';

export interface AccessOptions {
  /** e.g. `example.cloudflareaccess.com` */
  teamDomain: string;
  /** Application Audience (AUD) tag of the Access application. */
  audience: string;
  /** Overrides the team's remote key set; tests pass a local one. */
  keys?: JWTVerifyGetKey;
}

/**
 * Cloudflare Access already blocks requests at the edge; this check also rejects requests that
 * reach the origin without passing through Access, such as from the LAN via the reverse proxy.
 */
export function cloudflareAccess({ teamDomain, audience, keys }: AccessOptions) {
  const issuer = `https://${teamDomain}`;
  const jwks = keys ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  return createMiddleware(async (c, next) => {
    const token = c.req.header('cf-access-jwt-assertion');
    if (!token) return c.json({ error: 'unauthorized' }, 401);
    try {
      await jwtVerify(token, jwks, { issuer, audience });
    } catch {
      return c.json({ error: 'unauthorized' }, 401);
    }
    await next();
  });
}
