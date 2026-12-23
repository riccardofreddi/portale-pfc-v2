/* eslint-disable @typescript-eslint/no-require-imports */
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Test di integrazione del GIRO COMPLETO del check scadenze
 * (eseguiCheckScadenze) — la rete di sicurezza dei giorni di piano, v4.134.
 *
 * Il caso reale del 21/12/2026 (sveglia delle 8:30 arrivata alle 10:50):
 * la sveglia locale era ARMATA ma il telefono NON aveva confermato
 * l'erogazione (allarme_locale_il assente o vecchio) e la push di rete dei
 * giorni di piano non partiva piu' perche' la guardia ragionava
 * sull'ARMATURA (l'app si era fatta vedere dopo la creazione della
 * scadenza). Da v4.134 la guardia e' la CONFERMA: chi non ha dato prova
 * riceve la rete.
 *
 *  1. 1 giorno prima, sveglia di piano CONFERMATA dal telefono: la push
 *     tace, la campanella c'e', la voce porta push 'taciuta-sveglia';
 *  2. 1 giorno prima, NESSUNA conferma (il caso reale del 21/12/2026): la
 *     push di rete parte e la voce porta push 'consegnata';
 *  3. secondo giro dopo la push consegnata: il campo push della voce resta
 *     'consegnata' (sticky v4.134) anche se l'esito dice "gia' consegnata";
 *  4. giorno stesso con sveglia confermata: la riserva tace e la voce porta
 *     push 'taciuta-sveglia' (chiavetta 4, invariata dalla v4.118);
 *  5. giorno stesso senza conferma, dentro la finestra: la riserva parte
 *     (voce g=0 con push 'consegnata');
 *  6. mattino prima delle 10:00 italiane (giorno di piano): solo
 *     campanella, zero push (i giri manuali del mattino restano a
 *     campanelle).
 *
 * Le date finte sono a fine novembre 2026 (ora solare, Italia UTC+1).
 */
import { eseguiCheckScadenze } from '../src/lib/scadenze-check'
import { db, resetNotifiche } from './mocks/db'
import { sendPushToUserCanali } from '../src/lib/push'

jest.mock('../src/lib/push', () => require('./mocks/push'))
jest.mock('../src/lib/email', () => require('./mocks/email'))

const FP = '2024/Freddi/Documenti/License.pdf'
const USER = { username: 'cliente1', name: 'Cliente Uno', email: null }

/** La riga scadenza del test: scade il 1/12/2026, anticipo 6 -> g=1 e' giorno di piano (6/10/3/1). */
function riga(extra: Record<string, any> = {}) {
  return {
    id: 's1',
    userId: 'u1',
    titolo: 'License',
    filePath: FP,
    dataScadenza: new Date('2026-12-01T12:00:00Z'),
    anticipoGiorni: 6,
    pagata: false,
    notificata: false,
    pushInviata: false,
    emailInviata: false,
    allarmeLocaleIl: null,
    createdAt: new Date('2026-11-20T07:00:00Z'),
    user: USER,
    ...extra,
  }
}

/** Le righe vive del mock: update le tocca davvero (pushInviata, notificata). */
let righe: Array<Record<string, any>> = []

function montaDb(r: Array<Record<string, any>>) {
  righe = r
  ;(db.scadenza.findMany as jest.Mock).mockImplementation(async () =>
    righe.filter((x) => x.pagata === false),
  )
  ;(db.scadenza.update as jest.Mock).mockImplementation(async ({ where, data }: any) => {
    const x = righe.find((row) => row.id === where.id)
    if (!x) throw new Error('record not found')
    Object.assign(x, data)
    return x
  })
  ;(db.fcmToken.count as jest.Mock).mockResolvedValue(0)
  ;(db.pushSubscription.count as jest.Mock).mockResolvedValue(0)
  ;(db.systemSetting.findUnique as jest.Mock).mockResolvedValue(null)
}

/** La voce COMPLETA del registro sveglie scritta dal giro per (file, g). */
function voceCompleta(
  filePath: string,
  g: string
): { il: string; esito: string; push?: string } | undefined {
  const upserts = (db.systemSetting.upsert as jest.Mock).mock.calls as Array<any>
  const chiamata = upserts.filter((c) => c[0]?.where?.key === 'sveglie_scadenze').pop()
  if (!chiamata) return undefined
  const reg = JSON.parse(chiamata[0].update.value)
  return reg[filePath]?.voci?.[g]
}

/** Solo l'esito (testo) della voce del registro per (file, g). */
function voceDi(filePath: string, g: string): string | undefined {
  return voceCompleta(filePath, g)?.esito
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(sendPushToUserCanali as jest.Mock).mockReset()
  resetNotifiche()
  jest.useFakeTimers().setSystemTime(new Date('2026-11-30T09:30:00Z')) // 10:30 it. solare: finestra aperta
})

afterEach(() => {
  jest.useRealTimers()
})

describe('giorno di piano (g=1) con anticipo 6', () => {
  test(
    '1) sveglia di piano CONFERMATA dal telefono: la push tace ' +
      "(guardia v4.134 sulla conferma, non sull'armatura)",
    async () => {
      const s = riga({
        // v4.134: il telefono ha confermato l'avviso di piano di OGGI
        // (preallarme nel vassoio o recupero: allarme_locale_il = 08:35 it.)
        allarmeLocaleIl: new Date('2026-11-30T07:35:00Z'),
      })
      montaDb([s])

      const esito = await eseguiCheckScadenze('test')

      expect(esito.preavvisi).toBe(0)
      expect(sendPushToUserCanali).not.toHaveBeenCalled()
      expect(s.pushInviata).toBe(false)
      expect(s.notificata).toBe(true)
      expect(voceDi(FP, '1')).toBe(
        'campanella avvisi creata in app · push di rete taciuta: sveglia confermata dal telefono'
      )
      expect(voceCompleta(FP, '1')?.push).toBe('taciuta-sveglia')
    }
  )

  test(
    '2) NESSUNA conferma il giorno di piano (il caso reale del 21/12/2026, ' +
      'sveglia arrivata alle 10:50): la push di rete parte',
    async () => {
      const s = riga()
      // nessuna conferma: l'app non e' stata aperta oggi, l'allarme delle
      // 08:30 e' stato perso/rimandato. Prima la guardia taceva perche' l'
      // app era stata aperta DOPO la creazione (sveglia armata): silenzio
      // per tutto il giorno. Ora la rete parte.
      montaDb([s])
      ;(sendPushToUserCanali as jest.Mock).mockResolvedValue({ fcm: 1, web: 0 })

      const esito = await eseguiCheckScadenze('test')

      expect(esito.preavvisi).toBe(1)
      expect(sendPushToUserCanali).toHaveBeenCalledTimes(1)
      expect((sendPushToUserCanali as jest.Mock).mock.calls[0][1].title).toBe('⏰ Scadenza domani')
      // v4.137: le stesse parole dell'app (v4.136) — "domani", senza la data.
      expect((sendPushToUserCanali as jest.Mock).mock.calls[0][1].body).toBe(
        '"License" scade domani. Aprilo dall\'archivio.',
      )
      expect(s.pushInviata).toBe(true)
      expect(voceDi(FP, '1')).toBe(
        'campanella avvisi creata in app · push di rete "Scade tra 1 giorni" consegnata (app chiusa)'
      )
      expect(voceCompleta(FP, '1')?.push).toBe('consegnata')
    }
  )

  test(
    '3) secondo giro dopo la push consegnata: il campo push della voce resta ' +
      '"consegnata" (sticky v4.134)',
    async () => {
      const s = riga()
      montaDb([s])
      ;(sendPushToUserCanali as jest.Mock).mockResolvedValue({ fcm: 1, web: 0 })

      await eseguiCheckScadenze('test prima')

      // il registro scritto dal primo giro "persiste" per il secondo (nel
      // DB reale il systemSetting resta; qui il mock lo restituisce a mano)
      const upserts = (db.systemSetting.upsert as jest.Mock).mock.calls as Array<any>
      const registroPrimoGiro = upserts
        .filter((c) => c[0]?.where?.key === 'sveglie_scadenze')
        .pop()
      expect(registroPrimoGiro).toBeDefined()
      ;(db.systemSetting.findUnique as jest.Mock).mockImplementation(async ({ where }: any) =>
        where?.key === 'sveglie_scadenze'
          ? { value: registroPrimoGiro[0].update.value }
          : null
      )

      await eseguiCheckScadenze('test dopo')

      // la push NON riparte (chiavetta 6: pushInviata=true)...
      expect(sendPushToUserCanali).toHaveBeenCalledTimes(1)
      // ...l'esito del registro racconta il secondo giro...
      expect(voceDi(FP, '1')).toBe(
        'campanella avvisi già in app · push di rete già consegnata in un giro precedente: il giro tace'
      )
      // ...ma la PROVA della consegna di oggi resta, perche' la lista deve
      // dire all'app "la rete ha gia' avvisato oggi" (preavvisoConsegnatoOggi)
      expect(voceCompleta(FP, '1')?.push).toBe('consegnata')
    }
  )
})

describe('giorno stesso (g=0) con la stessa scadenza', () => {
  function rigaOggi(extra: Record<string, any> = {}) {
    return riga({ dataScadenza: new Date('2026-11-30T12:00:00Z'), ...extra })
  }

  test(
    '4) sveglia confermata dal telefono: la riserva tace e la voce porta ' +
      'push taciuta-sveglia',
    async () => {
      const s = rigaOggi({ allarmeLocaleIl: new Date('2026-11-30T07:35:00Z') })
      montaDb([s])

      const esito = await eseguiCheckScadenze('test')

      expect(esito.avvisiOggi).toBe(0)
      expect(sendPushToUserCanali).not.toHaveBeenCalled()
      expect(voceDi(FP, '0')).toBe(
        'campanella quotidiana creata in app · push "Scade OGGI" taciuta: sveglia confermata dal telefono'
      )
      expect(voceCompleta(FP, '0')?.push).toBe('taciuta-sveglia')
    }
  )

  test('5) sveglia non confermata, dentro la finestra: la riserva "Scade OGGI" parte', async () => {
    const s = rigaOggi()
    montaDb([s])
    ;(sendPushToUserCanali as jest.Mock).mockResolvedValue({ fcm: 1, web: 0 })

    const esito = await eseguiCheckScadenze('test')

    expect(esito.avvisiOggi).toBe(1)
    expect(sendPushToUserCanali).toHaveBeenCalledTimes(1)
    expect(s.pushInviata).toBe(true)
    expect(voceDi(FP, '0')).toBe(
      'campanella quotidiana creata in app · push "Scade OGGI" consegnata'
    )
    expect(voceCompleta(FP, '0')?.push).toBe('consegnata')
  })

  test(
    '6) mattino prima delle 10:00 italiane (giorno di piano): solo campanella, ' +
      'zero push',
    async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-30T07:30:00Z')) // 08:30 it.: fuori finestra
      const s = riga()
      montaDb([s])

      const esito = await eseguiCheckScadenze('test')

      expect(esito.preavvisi).toBe(0)
      expect(sendPushToUserCanali).not.toHaveBeenCalled()
      expect(s.notificata).toBe(true)
      expect(voceDi(FP, '1')).toBe('campanella avvisi creata in app')
      expect(voceCompleta(FP, '1')?.push).toBe('none')
    }
  )
})
