/**
 * Cabeçalhos de segurança da regra `/*` de `public/_headers`.
 *
 * A Function de convite devolve o HTML da SPA reescrito. O shell que ela lê de
 * `ASSETS.fetch` já traz os cabeçalhos do `_headers`, e a Function não deve
 * depender disso, então repete aqui os valores da regra `/*`.
 * `tests/functions/conviteHeaders.test.ts` lê o `_headers` e exige cada valor em
 * todas as respostas da Function. Ao mudar a política, por exemplo com um hash
 * novo que o `npm run csp:verify` aponta, atualize os dois lugares.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'sha256-o2mE5DtQDZobg/ZPVF/QxZ5zvPejdPlzbwqmUtRq8U4=' 'sha256-m9LNak7+IocEKhY1YDqBHTPBpX7XcPYTn2WPxbseAFM=' 'sha256-5A0aCph+CjN57EUnQiFEUU8hi0c8/vgCwu0q8THMS30=' 'sha256-8OvIvxlA7SUMo4/evHBT4Ya/Nusrmxybn98/BPvPCYI=' 'sha256-/l5CK6fOpFCezyGFodQ2ng42Qp+KGy8N/EKs+R9VFCM=' https://static.cloudflareinsights.com https://www.googletagmanager.com https://accounts.google.com/gsi/client; style-src 'self' 'sha256-5TDRfYqewrlfZFqMvZ6w5rWlm5ugnIwaHWkxendIkz0=' 'sha256-46FmzCzq+BzU6zxDiDgtjMB6WHgGjiHKGa2BQwwAI3o=' 'sha256-yIc8/c9OL1R3TyD19fUKXAvNn9Wq17vlLUI25W4VH58=' 'sha256-16JR3YMH+KRrwMEKIKW5HkGoZxkv6QL0rN1EkseljJg=' 'sha256-oXfACO/5AZ1ygwSYkCABjncsr6Bwdmgz6UEXVN8d3eI=' 'sha256-wmKgQAPX6o5dErt7G0R1vM6T3QwXezaebR9M37ISfIw=' 'sha256-HD16VMT7s6YOyoqauXiQQwAy4+xhUBSG6FsFdHg6XGo=' 'sha256-2ARahtKf9DSNFEON0jRBfW8ACy33f0HXUYomNBA2e84=' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://crests.football-data.org https://a.espncdn.com https://*.googleusercontent.com https://*.google-analytics.com https://*.googletagmanager.com; font-src 'self'; connect-src 'self' https://tbbc.app https://cloudflareinsights.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://accounts.google.com/gsi/; manifest-src 'self'; frame-src https://accounts.google.com/gsi/; worker-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
}

/** Devolve a resposta com os cabeçalhos de segurança, sem alterar a original. */
export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
