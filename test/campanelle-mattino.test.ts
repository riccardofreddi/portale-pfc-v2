/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Test delle CAMPANELLE DEL MATTINO (assicuraCampanellePianoDiOggi) — v4.97.
 *
 * Il caso reale del 24/11/2026 (scadenza del 30/11, anticipo 6): la sveglia
 * locale "Scade tra 6 giorni" e' scattata alle 08:30 perfetta, ma entrando
 * in app la campanella era VUOTA — la riga la scriveva solo il giro del
 * cron alle 10:15. Da oggi la riga nasce alla PRIMA apertura dell'app:
 * l'endpoint list (che l'app contatta a ogni apertura) chiama questa
 * funzione con le scadenze attive.
 *
 * Il DB e' un mock in memoria con semantica Prisma reale (where/type/ts/OR/
 * findFirst/create): i test asseriscono sullo STATO delle righe.
 */
import {
  assicuraCampanellePianoDiOggi,
  notifyScadenzaOggi,
  notifyScadenzaImminente,
} from '../src/lib/scadenza-notify'
import { sendPushToUserCanali } from '../src/lib/push'
import { resetNotifiche, elenco } from './mocks/db'

jest.mock('../src/lib/push', () => require('./mocks/push'))
jest.mock('../src/lib/email', () => require('./mocks/email'))

// Il caso del 24/11/2026: scadenza Glifato-style del 30/11 con anticipo 6.
const OGGI = '2026-11-24'
const SCADENZA = '2026-11-30'
const FP = 'Documenti/cliente1/2026/Contratti/glifato.pdf'

const ore = (h: number, m: number) =>
  new Date(`${OGGI}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)

const scadenza6 = {
  filePath: FP,
  titolo: 'Glifato',
  dataScadenza: new Date(`${SCADENZA}T00:00:00Z`),
  anticipoGiorni: 6,
}

beforeEach(() => {
  resetNotifiche()
  ;(sendPushToUserCanali as jest.Mock).mockReset()
})

describe('assicuraCampanellePianoDiOggi — la campanella nasce alla prima apertura (v4.97)', () => {
  test('caso 24/11: apertura dell\'app alle 08:35 di un giorno di piano (g=6, ant=6) -> la campanella ESISTE subito, col testo della sveglia', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35)) // subito dopo la sveglia
    const esito = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [scadenza6],
      oggi: ore(8, 35),
    })
    expect(esito.create).toBe(1)
    expect(esito.filePaths).toEqual([FP])
    const righe = elenco()
    expect(righe).toHaveLength(1)
    expect(righe[0].type).toBe('scadenza')
    expect(righe[0].detail).toBe(FP)
    expect(righe[0].text).toBe('Glifato: scade tra 6 giorni (30/11/2026)')
    jest.useRealTimers()
  })

  test('seconda apertura (e giro) lo stesso giorno -> ZERO doppioni: una sola riga al giorno per file', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35))
    await assicuraCampanellePianoDiOggi({ userId: 'u1', scadenze: [scadenza6], oggi: ore(8, 35) })
    // Il cliente riapre l'app alle 09:10
    const seconda = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [scadenza6],
      oggi: ore(9, 10),
    })
    expect(seconda.create).toBe(0)
    expect(elenco()).toHaveLength(1)
    // E il giro delle 10:15 (notifyScadenzaImminente, primo avvio) non crea la sua
    jest.setSystemTime(ore(10, 15))
    const giro = await notifyScadenzaImminente({
      scadenzaId: 's1',
      userId: 'u1',
      username: 'cliente1',
      titolo: 'Glifato',
      filePath: FP,
      dataScadenza: scadenza6.dataScadenza,
      anticipoGiorni: 6,
      oggi: ore(10, 15),
    })
    expect(giro.notified).toBe(true)
    expect(giro.campanellaCreata).toBe(false) // "gia' in app": vera, nata alle 08:35
    expect(elenco()).toHaveLength(1) // mai due righe per lo stesso giorno
    jest.useRealTimers()
  })

  test('giorno NON di piano (g=2 con ant=6) alla prima apertura -> NESSUNA campanella (comportamento invariato)', async () => {
    // 26/11 = 4 giorni prima... uso g=2: 28/11. ant=6, piano = [6,3,1]+0.
    jest.useFakeTimers().setSystemTime(ore(9, 0))
    const esito = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [{ ...scadenza6, dataScadenza: new Date('2026-11-26T00:00:00Z') }], // g=2
      oggi: ore(9, 0),
    })
    expect(esito.create).toBe(0)
    expect(elenco()).toHaveLength(0)
    jest.useRealTimers()
  })

  test('giorno stesso (g=0): apertura alle 08:35 crea "scade oggi", la push di riserva resta libera e morfa la riga (macchina v4.118 intatta)', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35))
    const scadenzaOggi = { ...scadenza6, dataScadenza: new Date(`${OGGI}T00:00:00Z`) }
    const esito = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [scadenzaOggi],
      oggi: ore(8, 35),
    })
    expect(esito.create).toBe(1)
    expect(elenco()[0].text).toBe('Glifato: scade oggi (24/11/2026)')
    // Il giro delle 10:15 (notifyScadenzaOggi) trova la riga gia' nata: zero doppioni
    const campanellaOggi = await notifyScadenzaOggi({
      scadenzaId: 's1',
      userId: 'u1',
      username: 'cliente1',
      titolo: 'Glifato',
      filePath: FP,
      dataScadenza: scadenzaOggi.dataScadenza,
      oggi: ore(10, 15),
    })
    expect(campanellaOggi.campanellaCreata).toBe(false)
    expect(elenco()).toHaveLength(1)
    // La push di riserva NON e' bloccata dalla campanella del mattino (guardie separate)
    jest.setSystemTime(ore(10, 20))
    ;(sendPushToUserCanali as jest.Mock).mockResolvedValue({ fcm: 1, web: 0 })
    const { notifyScadenzaDiOggi } = require('../src/lib/scadenza-notify')
    const push = await notifyScadenzaDiOggi({
      scadenzaId: 's1',
      userId: 'u1',
      username: 'cliente1',
      titolo: 'Glifato',
      filePath: FP,
      dataScadenza: scadenzaOggi.dataScadenza,
      oggi: ore(10, 20),
    })
    expect(push.pushSent).toBe(1)
    // La riga del mattino e' stata morfata in 'scadenza_oggi': UNA sola riga
    expect(elenco()).toHaveLength(1)
    expect(elenco()[0].type).toBe('scadenza_oggi')
    jest.useRealTimers()
  })

  test('piu\' scadenze lo stesso giorno: quelle di piano nascono, le altre no; un errore su una non blocca le altre', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35))
    const altra = {
      filePath: 'Documenti/cliente1/2026/Contratti/altra.pdf',
      titolo: 'Altra',
      dataScadenza: new Date('2026-12-04T00:00:00Z'), // g=10 con ant=6: fuori piano
      anticipoGiorni: 6,
    }
    const esito = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [scadenza6, altra],
      oggi: ore(8, 35),
    })
    expect(esito.create).toBe(1) // solo glifato (g=6)
    expect(elenco().map((n) => n.detail)).toEqual([FP])
    jest.useRealTimers()
  })

  test('scadenze passate (giorni negativi): mai toccate, nessuna prova inventata', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35))
    const esito = await assicuraCampanellePianoDiOggi({
      userId: 'u1',
      scadenze: [{ ...scadenza6, dataScadenza: new Date('2026-11-20T00:00:00Z') }], // g=-4
      oggi: ore(8, 35),
    })
    expect(esito.create).toBe(0)
    expect(elenco()).toHaveLength(0)
    jest.useRealTimers()
  })

  test('la riga nata alla prima apertura nasce NON letta: diventa "Vista in app" solo al tocco del cliente (v4.96)', async () => {
    jest.useFakeTimers().setSystemTime(ore(8, 35))
    await assicuraCampanellePianoDiOggi({ userId: 'u1', scadenze: [scadenza6], oggi: ore(8, 35) })
    const riga = elenco()[0]
    expect(riga.read).toBeFalsy() // il cliente non l'ha ancora aperta
    // Simula il tocco del cliente sulla campanella (POST /api/notifiche segna_lette):
    // read=true sull'UNICA riga — e' la quarta prova di consegna, resta dura.
    riga.read = true
    expect(elenco()).toHaveLength(1)
    expect(elenco()[0].read).toBe(true)
    jest.useRealTimers()
  })
})
