import { createHash } from 'node:crypto';

// A mesma política é usada pelo servidor de testes e pelo pacote do Netlify.
export function securityHeaders(html) {
  function hash(tag) {
    const blocks = [...html.toString().matchAll(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'g'))];
    if (blocks.length !== 1) throw Error('Esperado um bloco de ' + tag);
    const source = blocks[0][1].replace(/\r\n?/g, '\n');
    return "'sha256-" + createHash('sha256').update(source).digest('base64') + "'";
  }
  return {
    'Content-Security-Policy': [
      "default-src 'none'",
      "script-src 'self' " + hash('script'),
      "style-src 'self' " + hash('style'),
      "worker-src 'self'", "manifest-src 'self'", "media-src 'self' blob:",
      "img-src 'self' data:",
      "connect-src 'self' https://erljpfuzoefojqifiqas.supabase.co/rest/v1/rpc/skylight_pair_exchange",
      "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
    ].join('; '),
    'Permissions-Policy': 'camera=(self), microphone=(self), display-capture=(self), geolocation=()',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
}
