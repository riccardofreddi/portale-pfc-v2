/**
 * v4.133 - Cookie store FINTO per i test di sessione.
 *
 * Con next/headers sostituito dal mock (vedi test/sessione-180.test.ts):
 *  - getSession() legge da `cookieJar` (come dal cookie della richiesta);
 *  - setSessionCookie() scrive qui (come nel Set-Cookie della risposta)
 *    e segna in `ultimoSet` l'ULTIMO cookie messo in risposta, che e'
 *    esattamente cio' che il telefono o il browser conserverebbero.
 */

export const cookieJar: Record<string, string> = {}

export interface CookieMesso {
  name: string
  value: string
  options: Record<string, unknown>
}

export let ultimoSet: CookieMesso | null = null

export function segnaUltimoSet(v: CookieMesso | null): void {
  ultimoSet = v
}

export function svuotaCookieJar(): void {
  for (const k of Object.keys(cookieJar)) delete cookieJar[k]
  segnaUltimoSet(null)
}
