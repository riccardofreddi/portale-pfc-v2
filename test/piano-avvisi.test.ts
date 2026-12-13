/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * v4.100 — MOSSA 2: IL CAPO UNICO (pianoAvvisiDiOggi) — la tabella dei 5
 * giorni diventa codice inchiodato. La funzione e' PURA (niente database,
 * nessun orologio nascosto: giorno e minuti arrivano dai parametri), quindi
 * ogni cella della tabella si verifica direttamente.
 *
 * Giornata di riferimento: 26/10/2026 ore 10:30 italiane (09:30 UTC, dopo il
 * cambio orario, come le altre suite). La finestra push (10:00 it.) e'
 * APERTA; la controparte "mattino" e' 08:30 italiane (finestra chiusa).
 */
import { pianoAvvisiDiOggi } from '../src/lib/scadenza-notify'

jest.mock('../src/lib/push', () => require('./mocks/push'))
jest.mock('../src/lib/email', () => require('./mocks/email'))

const OGGI = new Date('2026-10-26T09:30:00Z') // 10:30 it.: finestra aperta
const MATTINO = new Date('2026-10-26T07:30:00Z') // 08:30 it.: finestra chiusa
const scadIl = (iso: string) => new Date(`${iso}T00:00:00Z`)

// Scadenza il 29/10 con anticipo 3: da OGGI e' g=3, piano [3,1].
const base = { dataScadenza: scadIl('2026-10-29'), anticipoGiorni: 3 }

describe('pianoAvvisiDiOggi — la tabella dei 5 giorni', () => {
  test('g > anticipo: fuori finestra, nessun canale', () => {
    const p = pianoAvvisiDiOggi({ ...base, dataScadenza: scadIl('2026-10-30') }, OGGI) // g=4
    expect(p.g).toBe(4)
    expect(p.inFinestra).toBe(false)
    expect(p.campanellaViaGiro).toBe('no')
    expect(p.pushDiRete).toBe('mai')
    expect(p.emailDiCortesia).toBe('mai')
  })

  test('giorno di piano (g=3, ant=3): campanella se-manca anche se notificata, push da-inviare, email fuori-critico (g>2)', () => {
    const p = pianoAvvisiDiOggi({ ...base, notificata: true, emailCliente: 'c@test.it' }, OGGI)
    expect(p.inFinestra).toBe(true)
    expect(p.eGiornoDiPiano).toBe(true)
    expect(p.eGiornoDiSveglia).toBe(true)
    expect(p.campanellaViaGiro).toBe('se-manca') // giorno di piano: la campanella esce comunque
    expect(p.pushDiRete).toBe('da-inviare')
    expect(p.emailDiCortesia).toBe('fuori-critico')
  })

  test('giorno di piano al mattino (finestra chiusa): push fuori-finestra, la sveglia 8:30 ha il suo spazio', () => {
    const p = pianoAvvisiDiOggi({ ...base, notificata: true }, MATTINO)
    expect(p.pushDiRete).toBe('fuori-finestra')
  })

  test('giorno di piano con la push gia consegnata: gia-consegnata (il giro tace), campanella del giorno comunque', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, notificata: true, pushInviata: true, emailCliente: 'c@test.it' },
      OGGI,
    )
    expect(p.pushDiRete).toBe('gia-consegnata')
    expect(p.campanellaViaGiro).toBe('se-manca')
  })

  test('giorno intermedio (g=2, ant=3): campanella solo al primo avvio, push mai, email da-inviare (critico g<=2)', () => {
    const primo = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-28'), emailCliente: 'c@test.it' },
      OGGI,
    ) // g=2
    expect(primo.eGiornoDiPiano).toBe(false)
    expect(primo.eGiornoDiSveglia).toBe(false)
    expect(primo.campanellaViaGiro).toBe('se-manca') // notificata assente = primo avvio
    expect(primo.pushDiRete).toBe('mai')
    expect(primo.emailDiCortesia).toBe('da-inviare')
    // gia' notificata: la campanella del giro tace (chiavetta 1), l'email
    // guarda solo la SUA chiavetta
    const gia = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-28'), notificata: true, emailCliente: 'c@test.it' },
      OGGI,
    )
    expect(gia.campanellaViaGiro).toBe('no')
    expect(gia.emailDiCortesia).toBe('da-inviare')
  })

  test('giorno intermedio con la push gia consegnata: gia-consegnata anche fuori piano (il ramo del giro la zittisce)', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-28'), notificata: true, pushInviata: true },
      OGGI,
    ) // g=2
    expect(p.pushDiRete).toBe('gia-consegnata')
  })

  test('giorno stesso (g=0): campanella dal ramo dedicato, riserva-oggi, email MAI (v4.63)', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-26'), notificata: true, emailCliente: 'c@test.it' },
      OGGI,
    )
    expect(p.eGiornoStesso).toBe(true)
    expect(p.eGiornoDiSveglia).toBe(true)
    expect(p.campanellaViaGiro).toBe('no') // la campanella la crea notifyScadenzaOggi nel ramo dedicato
    expect(p.pushDiRete).toBe('riserva-oggi')
    expect(p.emailDiCortesia).toBe('giorno-stesso')
  })

  test('giorno stesso con la sveglia confermata OGGI: la riserva tace (chiavetta 4)', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-26'), allarmeLocaleIl: new Date('2026-10-26T07:35:00Z') },
      OGGI,
    )
    expect(p.pushDiRete).toBe('tace-sveglia-confermata')
  })

  test('giorno stesso, sveglia confermata, anche al mattino: la conferma batte la finestra', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-26'), allarmeLocaleIl: new Date('2026-10-26T07:35:00Z') },
      MATTINO,
    )
    expect(p.pushDiRete).toBe('tace-sveglia-confermata')
  })

  test('giorno stesso con la sveglia confermata IERI: la conferma vale solo per il suo giorno, riserva-oggi', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-26'), allarmeLocaleIl: new Date('2026-10-25T09:00:00Z') },
      OGGI,
    )
    expect(p.pushDiRete).toBe('riserva-oggi')
  })

  test('giorno stesso al mattino senza conferma: fuori-finestra (la sveglia deve ancora parlare)', () => {
    const p = pianoAvvisiDiOggi({ ...base, dataScadenza: scadIl('2026-10-26') }, MATTINO)
    expect(p.pushDiRete).toBe('fuori-finestra')
  })

  test('giorno stesso: la chiavetta pushInviata NON blocca la riserva (le sue guardie sono le campanelle, chiavette 5-6)', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-26'), pushInviata: true },
      OGGI,
    )
    expect(p.pushDiRete).toBe('riserva-oggi')
  })

  test('pagata: fuori da tutto anche nel giorno stesso', () => {
    const p = pianoAvvisiDiOggi({ ...base, dataScadenza: scadIl('2026-10-26'), pagata: true }, OGGI)
    expect(p.inFinestra).toBe(false)
    expect(p.campanellaViaGiro).toBe('no')
    expect(p.pushDiRete).toBe('mai')
    expect(p.emailDiCortesia).toBe('mai')
  })

  test('email: senza indirizzo (o solo spazi) -> senza-indirizzo; gia inviata -> gia-inviata', () => {
    // Giorno critico (g=1, ant=3): la decisione arriva fino all'indirizzo
    const senza = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-27'), emailCliente: null },
      OGGI,
    )
    expect(senza.emailDiCortesia).toBe('senza-indirizzo')
    const spazi = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-27'), emailCliente: '   ' },
      OGGI,
    )
    expect(spazi.emailDiCortesia).toBe('senza-indirizzo')
    const gia = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-27'), emailCliente: 'c@test.it', emailInviata: true },
      OGGI,
    )
    expect(gia.emailDiCortesia).toBe('gia-inviata')
  })

  test('email entro i 2 giorni finali (g=1): da-inviare — poi l esecutore controlla i canali push (v4.83)', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-27'), emailCliente: 'C@TEST.IT' },
      OGGI,
    ) // g=1
    expect(p.emailDiCortesia).toBe('da-inviare')
  })

  test('passata (g<0): inFinestra TRUE come da regola storica di isScadenzaImminente (le vie upload/admin la vedono, il cron la esclude con la query) — push mai, campanella solo primo avvio', () => {
    const p = pianoAvvisiDiOggi(
      { ...base, dataScadenza: scadIl('2026-10-25'), notificata: true, emailCliente: 'c@test.it' },
      OGGI,
    ) // g=-1
    expect(p.g).toBe(-1)
    expect(p.inFinestra).toBe(true)
    expect(p.eGiornoDiSveglia).toBe(false)
    expect(p.campanellaViaGiro).toBe('no') // notificata e g<0 non e' giorno di piano
    expect(p.pushDiRete).toBe('mai')
    expect(p.emailDiCortesia).toBe('da-inviare') // critico g<=2: comportamento storico inchiodato, non cambiato
    const primo = pianoAvvisiDiOggi({ ...base, dataScadenza: scadIl('2026-10-25') }, OGGI)
    expect(primo.campanellaViaGiro).toBe('se-manca') // primo avvio: come la via upload/admin di sempre
  })

  test('anticipo assente = 10 come sempre; piano [10,3,1] e giorni intermedi riconosciuti', () => {
    const g10 = pianoAvvisiDiOggi({ dataScadenza: scadIl('2026-11-05') }, OGGI)
    expect(g10.inFinestra).toBe(true)
    expect(g10.eGiornoDiPiano).toBe(true)
    const g9 = pianoAvvisiDiOggi({ dataScadenza: scadIl('2026-11-04') }, OGGI)
    expect(g9.eGiornoDiPiano).toBe(false)
    expect(g9.campanellaViaGiro).toBe('se-manca') // primoAvvio
    const g1 = pianoAvvisiDiOggi({ dataScadenza: scadIl('2026-10-27') }, OGGI)
    expect(g1.eGiornoDiPiano).toBe(true)
  })

  test('anticipo 1: piano solo [1] — il giorno stesso resta fuori dal piano', () => {
    const p = pianoAvvisiDiOggi({ dataScadenza: scadIl('2026-10-27'), anticipoGiorni: 1 }, OGGI)
    expect(p.eGiornoDiPiano).toBe(true)
    const zero = pianoAvvisiDiOggi({ dataScadenza: scadIl('2026-10-26'), anticipoGiorni: 1 }, OGGI)
    expect(zero.eGiornoDiPiano).toBe(false)
    expect(zero.eGiornoStesso).toBe(true)
    expect(zero.eGiornoDiSveglia).toBe(true)
  })

  test('anticipo 6 (il caso reale del 24/11): piano [6,3,1] e g=6 e giorno di piano', () => {
    const p = pianoAvvisiDiOggi(
      { dataScadenza: scadIl('2026-11-01'), anticipoGiorni: 6 },
      new Date('2026-10-26T09:30:00Z'),
    ) // g=6
    expect(p.eGiornoDiPiano).toBe(true)
    expect(p.campanellaViaGiro).toBe('se-manca')
  })

  test('isScadenzaImminente e la stessa regola del capo (una sola verita)', () => {
    const { isScadenzaImminente } = require('../src/lib/scadenza-notify')
    expect(isScadenzaImminente(scadIl('2026-10-29'), 3, false, OGGI)).toBe(true)
    expect(isScadenzaImminente(scadIl('2026-10-30'), 3, false, OGGI)).toBe(false)
    expect(isScadenzaImminente(scadIl('2026-10-29'), 3, true, OGGI)).toBe(false)
    expect(isScadenzaImminente(scadIl('2026-10-25'), 3, false, OGGI)).toBe(true) // passata: regola storica
  })
})
