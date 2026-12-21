/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * v4.133 - Test della SESSIONE A 180 GIORNI con RINNOVO sliding.
 *
 * Copre il patto completo tra server e app sulla sessione:
 *  1. il token nuovo dura 180 giorni (JWT e cookie Max-Age);
 *  2. il rinnovo parte solo per token validi vecchi di almeno un giorno;
 *  3. un token VECCHIO REGIME (emesso quando la durata era 7 giorni) ma
 *     ancora valido viene accettato E rinnovato: nessuno resta fuori al
 *     passaggio alla versione nuova;
 *  4. un token fresco (meno di un giorno) NON viene rinnovato: niente
 *     Set-Cookie spurio a ogni chiamata;
 *  5. un token SCADUTO non si rinnova mai (user:null, nessun cookie);
 *  6. il token rinnovato riflette i dati FRESCHI del DB (cambio ruolo):
 *     niente ruoli vecchi congelati per mesi.
 *
 * La rotta /api/auth/me viene chiamata DAVVERO (GET importata dalla
 * rotta); next/headers e il db sono finti: cookie store in memoria
 * (test/mocks/cookie-store.ts) e utente di prova (test/mocks/db-utente.ts).
 */

jest.mock('next/headers', () => {
  const store = require('./mocks/cookie-store')
  return {
    cookies: async () => ({
      get: (name: string) =>
        store.cookieJar[name] !== undefined
          ? { value: store.cookieJar[name] }
          : undefined,
      set: (name: string, value: string, options?: Record<string, unknown>) => {
        store.cookieJar[name] = value
        store.segnaUltimoSet({ name, value, options: options ?? {} })
      },
    }),
  }
})

jest.mock('../src/lib/db', () => require('./mocks/db-utente'))

import { SignJWT } from 'jose'
import { GET } from '../src/app/api/auth/me/route'
import {
  creaSessione,
  verificaSessione,
  setSessionCookie,
  sessioneDaRinnovare,
} from '../src/lib/auth'
import { cookieJar, ultimoSet, segnaUltimoSet } from './mocks/cookie-store'
import { utenteProva } from './mocks/db-utente'

// Stessa derivazione di auth.ts: senza APP_SECRET nell'ambiente tocca al
// fallback 'dev-secret-change-me' - identico da entrambe le parti.
const SEGRETO = new TextEncoder().encode(
  process.env.APP_SECRET ?? 'dev-secret-change-me',
)
const GIORNO = 24 * 60 * 60
const TTL_ATTESO = 180 * GIORNO

function adesso(): number {
  return Math.floor(Date.now() / 1000)
}

/** Mette un token nel cookie della "richiesta" e azzera la "risposta". */
async function mettiToken(token: string): Promise<void> {
  cookieJar['pfc_session'] = token
  segnaUltimoSet(null)
}

/**
 * Token firmato come li firmava il regime VECCHIO (7 giorni): serve per
 * provare che i token gia' in giro sopravvivono al passaggio alla v4.133.
 */
async function tokenRegimeVecchio(
  emessoSecondiFa: number,
  validitaSecondi: number,
): Promise<string> {
  const t = adesso()
  return new SignJWT({ sub: 'mario', name: 'Mario Rossi', role: 'client' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(t - emessoSecondiFa)
    .setExpirationTime(t - emessoSecondiFa + validitaSecondi)
    .sign(SEGRETO)
}

describe('v4.133 - sessione 180 giorni con rinnovo a ogni apertura', () => {
  beforeEach(() => {
    segnaUltimoSet(null)
    delete cookieJar['pfc_session']
  })

  test('1. il token nuovo dura 180 giorni: JWT e Max-Age del cookie', async () => {
    const jwt = await creaSessione({
      username: 'mario',
      name: 'Mario Rossi',
      role: 'client',
    })
    const s = await verificaSessione(jwt)
    expect(s).not.toBeNull()
    expect(s!.exp - s!.iat).toBe(TTL_ATTESO)

    await setSessionCookie(jwt)
    expect(ultimoSet).not.toBeNull()
    expect(ultimoSet!.name).toBe('pfc_session')
    expect(ultimoSet!.options.maxAge).toBe(TTL_ATTESO)
  })

  test('2. la soglia di rinnovo: solo token vecchi di almeno un giorno', () => {
    const t = adesso()
    // margine di 60 s attorno alla soglia: il tempo avanza tra il test e
    // la funzione, e il confine esatto non deve mai flakcare.
    expect(sessioneDaRinnovare(t)).toBe(false) // appena emesso
    expect(sessioneDaRinnovare(t - 3600)).toBe(false) // 1 ora
    expect(sessioneDaRinnovare(t - GIORNO + 60)).toBe(false) // poco prima della soglia
    expect(sessioneDaRinnovare(t - GIORNO - 60)).toBe(true) // poco dopo la soglia
    expect(sessioneDaRinnovare(t - 3 * GIORNO)).toBe(true) // 3 giorni
    expect(sessioneDaRinnovare(0)).toBe(true) // iat mancante: rinnova
  })

  test('3. token VECCHIO REGIME ancora valido: accettato E rinnovato', async () => {
    // emesso 3 giorni fa, valido 7 (regime fino a v4.132): resta valido
    // per 4 giorni - e la prima apertura dopo il deploy deve rinnovarlo.
    await mettiToken(await tokenRegimeVecchio(3 * GIORNO, 7 * GIORNO))

    const res = await GET()
    expect(res.status).toBe(200)
    const corpo = await res.json()
    expect(corpo.user).not.toBeNull()
    expect(corpo.user.username).toBe('mario')

    // il cookie NUOVO e' nella risposta: e' cio' che l'app nativa salvera'
    // (client.ts v4.133) e il browser salvera' da solo.
    expect(ultimoSet).not.toBeNull()
    expect(ultimoSet!.name).toBe('pfc_session')

    const rinnovato = await verificaSessione(ultimoSet!.value)
    expect(rinnovato).not.toBeNull()
    expect(rinnovato!.iat).toBeGreaterThanOrEqual(adesso() - 5)
    expect(rinnovato!.exp - rinnovato!.iat).toBe(TTL_ATTESO)
    expect(rinnovato!.sub).toBe('mario')
  })

  test('4. token fresco (meno di un giorno): NESSUN rinnovo, nessun Set-Cookie', async () => {
    await mettiToken(await tokenRegimeVecchio(3600, 7 * GIORNO))

    const res = await GET()
    const corpo = await res.json()
    expect(corpo.user.username).toBe('mario')
    expect(ultimoSet).toBeNull() // il telefono tiene il cookie che ha
  })

  test('5. token SCADUTO: user null e NESSUN rinnovo', async () => {
    // emesso 10 giorni fa, valido 7: scaduto da 3 giorni. Un token morto
    // non si resuscita riaprendo l'app.
    await mettiToken(await tokenRegimeVecchio(10 * GIORNO, 7 * GIORNO))

    const res = await GET()
    const corpo = await res.json()
    expect(corpo.user).toBeNull()
    expect(ultimoSet).toBeNull()
  })

  test('6. nessun cookie: user null', async () => {
    const res = await GET()
    const corpo = await res.json()
    expect(corpo.user).toBeNull()
    expect(ultimoSet).toBeNull()
  })

  test('7. il rinnovo riflette i dati FRESCHI del DB (ruolo cambiato)', async () => {
    // nel vecchio token il ruolo era 'admin', nel DB di adesso e' 'client':
    // il token rinnovato deve dire 'client', non congelare il vecchio.
    const t = adesso()
    const vecchio = await new SignJWT({
      sub: 'mario',
      name: 'Nome Da Dimenticare',
      role: 'admin',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(t - 3 * GIORNO)
      .setExpirationTime(t - 3 * GIORNO + 7 * GIORNO)
      .sign(SEGRETO)
    await mettiToken(vecchio)

    await GET()
    expect(ultimoSet).not.toBeNull()
    const rinnovato = await verificaSessione(ultimoSet!.value)
    expect(rinnovato).not.toBeNull()
    expect(rinnovato!.role).toBe('client')
    expect(rinnovato!.name).toBe(utenteProva.name)
  })

  test('8. il cookie rinnovato e SUBITO riusabile: getSession lo rilegge', async () => {
    // ciclo completo: vecchio token -> rinnovo -> la richiesta DOPO porta
    // il cookie nuovo e la sessione e' valida (esattamente cio' che fara'
    // il telefono dopo aver salvato il Set-Cookie di /me).
    await mettiToken(await tokenRegimeVecchio(3 * GIORNO, 7 * GIORNO))
    await GET()
    expect(ultimoSet).not.toBeNull()

    segnaUltimoSet(null)
    const res2 = await GET()
    const corpo2 = await res2.json()
    expect(corpo2.user.username).toBe('mario')
    // la seconda chiamata e' a pochi secondi dalla prima: niente rinnovo
    // (soglia un giorno) -> nessun Set-Cookie. Come deve essere.
    expect(ultimoSet).toBeNull()
  })
})
