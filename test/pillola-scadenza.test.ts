/**
 * v4.93-v4.98 — pillolaScadenza (pfc-utils, client-safe): LO STATO DELL'AVVISO
 * IN UNA SOLA FUNZIONE, usata identica dalla pillola della LISTA archivio e
 * dalla finestra "Promemoria scadenza". Prima le due viste avevano logiche
 * separate e il 17/11/2026 la lista diceva "in attesa" mentre la finestra
 * diceva "Avviso di oggi: sveglia 8:30" per la STESSA scadenza (caso reale
 * Glifato: sveglia suonata alle 8:30, giro delle 10:49 con notificata=true,
 * lista cieca al piano). Da qui in poi una sola verita'.
 *
 * v4.98 — LA VETRINA DIVENTA LEGGIBILE (mossa 1 della semplificazione):
 * le sette etichette tecniche diventano TRE parole ("✅ Visto dal cliente" /
 * "✅ Avviso arrivato" / "⏳ Avvisi in corso") + i due grigi ("In programma" /
 * "⚠ Da controllare"). La frase "Prova al 100%" esce dalla vetrina: il verde
 * DICE la prova con parole normali, l'amber dice cosa succedera' e non promette
 * niente (principio v4.94 intatto). La storia tecnica resta nel registro e
 * nella finestra, tradotta da traduciEsitoSveglia (traduci-esito.test.ts).
 *
 * Date costruite col costruttore locale (come stato-avvisi-piano.test.ts):
 * test deterministico su qualunque fuso.
 */
import { pillolaScadenza } from '../src/lib/pfc-utils'

// La scadenza del caso reale: Certificato P.IVA Glifato_v2, 20/11/2026,
// anticipo 3 -> piano 17/11 (3 giorni prima), 19/11 (1), 20/11 (giorno stesso).
const SCADENZA = new Date(2026, 10, 20)
const ANTICIPO = 3

const mattino17dopoSveglia = new Date(2026, 10, 17, 9, 0) // 17/11 ore 9:00 (il caso reale dell'utente)
const mattino17primaSveglia = new Date(2026, 10, 17, 7, 50) // 17/11 ore 7:50
const mezzo18 = new Date(2026, 10, 18, 12, 0) // 18/11: tra i giorni 3 e 1 del piano
const pomeriggio15 = new Date(2026, 10, 15, 15, 0) // 15/11: prima del primo giorno di piano
const mattino20 = new Date(2026, 10, 20, 9, 0) // 20/11 ore 9:00: giorno stesso
const mattino21 = new Date(2026, 10, 21, 9, 0) // 21/11: scadenza passata
const futuro12 = new Date(2026, 11, 1, 12, 0) // 01/12: oltre la scadenza (passata)

const base = {
  dataScadenza: SCADENZA,
  anticipoGiorni: ANTICIPO,
  notificata: false,
  pushInviata: false,
  emailInviata: false,
  allarmeLocaleIl: null,
}

describe('pillolaScadenza — caso reale Glifato (scadenza 20/11/2026, anticipo 3)', () => {
  test('17/11 ore 9:00, sveglia suonata, giro non ancora passato: AMBER "Avvisi in corso" con la sveglia scattata (niente piu` "in attesa" bugiarda)', () => {
    const p = pillolaScadenza({ ...base, notificata: true }, mattino17dopoSveglia)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.etichetta).toBe('⏳ Avvisi in corso')
    expect(p.riga).toContain('giorno di avviso')
    expect(p.riga).toContain('scattata')
    expect(p.riga).toContain('8:30')
    // principio v4.94 intatto: l'amber non promette la prova
    expect(p.riga).not.toContain('arrivato')
    expect(p.riga).not.toContain('visto')
  })

  test('17/11 ore 7:50 (prima della sveglia): amber, la riga dice che suonera` alle 8:30', () => {
    const p = pillolaScadenza({ ...base }, mattino17primaSveglia)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.riga).toContain('suonerà')
    expect(p.riga).toContain('8:30')
    expect(p.riga).not.toContain('arrivato')
  })

  test('18/11 (tra due giorni di piano): amber "Avvisi in corso" con il prossimo avviso 19/11', () => {
    const p = pillolaScadenza({ ...base, notificata: true }, mezzo18)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.etichetta).toBe('⏳ Avvisi in corso')
    expect(p.riga).toContain('Prossimo avviso')
    expect(p.riga).toContain('19/11/2026')
    expect(p.riga).toContain('1 giorno prima')
    expect(p.riga).not.toContain('arrivato')
  })

  test('20/11 (giorno stesso): la riga dice che e` il giorno della scadenza con la sveglia delle 8:30', () => {
    const p = pillolaScadenza({ ...base }, mattino20)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.riga).toContain('giorno della scadenza')
    expect(p.riga).toContain('8:30')
    expect(p.riga).not.toContain('arrivato')
  })

  test('21/11 senza prova: grigio "⚠ Da controllare" che dice cosa fare, NESSUNA pillola in lista', () => {
    const p = pillolaScadenza({ ...base, notificata: true }, mattino21)!
    expect(p.tono).toBe('grigio')
    expect(p.lista).toBe('')
    expect(p.etichetta).toBe('⚠ Da controllare')
    expect(p.riga).toContain('chiedi al cliente')
    // i grigi non promettono prove (principio v4.94)
    expect(p.riga).not.toContain('arrivato')
    expect(p.riga).not.toContain('visto')
  })

  test('prova di consegna: VERDE "Avviso arrivato" con la prova push', () => {
    const p = pillolaScadenza({ ...base, pushInviata: true }, mattino17dopoSveglia)!
    expect(p.tono).toBe('verde')
    expect(p.lista).toBe('✓ arrivato')
    expect(p.etichetta).toBe('✅ Avviso arrivato')
    expect(p.riga).toContain('arrivato')
    expect(p.riga).toContain('telefono')
  })

  test('prova di consegna: sveglia confermata dall`app -> VERDE "Avviso arrivato" con la data', () => {
    const p = pillolaScadenza({ ...base, allarmeLocaleIl: '2026-11-20T08:31:00.000Z' }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Avviso arrivato')
    expect(p.riga).toContain('sveglia')
    expect(p.riga).toContain('scattata')
  })

  test('email sola -> VERDE "Avviso arrivato" via email (cliente senza canali push)', () => {
    const p = pillolaScadenza({ ...base, emailInviata: true }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Avviso arrivato')
    expect(p.riga).toContain('email')
  })

  test('futuro prima del piano (15/11): grigio "In programma" che dice QUANDO scatta il primo avviso, lista senza pillola', () => {
    const p = pillolaScadenza({ ...base }, pomeriggio15)!
    expect(p.tono).toBe('grigio')
    expect(p.lista).toBe('')
    expect(p.etichetta).toBe('In programma')
    expect(p.riga).toContain('Nessun avviso ancora partito')
    expect(p.riga).toContain('17/11/2026')
    expect(p.riga).toContain('3 giorni prima')
    expect(p.riga).not.toContain('arrivato')
  })

  test('avvio registrato (notificata) fuori dal piano e non ancora in corso: amber "Avvisi in corso" con il primo avviso futuro', () => {
    // Caso limite: il giro ha gia` notificato (campanella) e poi la data/anticipo
    // e` stato modificato — la scadenza ora e` 30/11 con piano 27/29/30/11, oggi
    // e` 18/11: nessun giorno di piano ancora trascorso, ma l'avvio e` registrato.
    const p = pillolaScadenza({ ...base, dataScadenza: new Date(2026, 10, 30), notificata: true }, mezzo18)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.etichetta).toBe('⏳ Avvisi in corso')
    expect(p.riga).toContain('piano avvisi è attivo')
  })

  test('anticipo 0 (non valido): difesa NaN come l`app -> default 10, piano 10/3/1', () => {
    // scadenza 20/11 con anticipo "0" = non valido: il piano diventa 10/3/1 e
    // il 18/11 un giorno di piano (17/11) e` gia` passato -> avviso in corso.
    const p = pillolaScadenza({ ...base, anticipoGiorni: 0, notificata: true }, mezzo18)!
    expect(p.tono).toBe('amber')
    expect(p.lista).toBe('⏳ avvisi in corso')
    expect(p.riga).toContain('19/11/2026')
  })

  test('data non valida -> null (admin sta scrivendo, niente pillola)', () => {
    expect(pillolaScadenza({ ...base, dataScadenza: new Date(NaN) }, mattino17dopoSveglia)).toBeNull()
  })

  test('v4.98 — la certezza si legge senza gergo: OGNI amber dice la sveglia (scattata/suonera`/scatta) e NON dice arrivato/visto, OGNI verde dice arrivato o visto', () => {
    const amb: Array<[string, Date, Record<string, unknown>, Date]> = [
      ['oggi piano, sveglia scattata', SCADENZA, {}, mattino17dopoSveglia],
      ['oggi piano, prima della sveglia', SCADENZA, {}, mattino17primaSveglia],
      ['giorno stesso, scattata', SCADENZA, {}, mattino20],
      ['avviso in corso', SCADENZA, { notificata: true }, mezzo18],
      ['piano attivo, fuori piano', new Date(2026, 10, 30), { notificata: true }, mezzo18],
    ]
    for (const [desc, scad, flags, adesso] of amb) {
      const p = pillolaScadenza({ ...base, dataScadenza: scad, ...flags }, adesso)!
      expect(`${desc} -> ${p.tono}`).toBe(`${desc} -> amber`)
      // dice cosa fara' l'avviso (sveglia o prossimo avviso) senza promettere la prova
      expect(`${desc} -> ${p.riga.includes('sveglia') || p.riga.includes('avviso')}`).toBe(`${desc} -> true`)
      expect(`${desc} -> ${p.riga}`).not.toContain('arrivato')
      expect(`${desc} -> ${p.riga}`).not.toContain('visto')
    }
    const verdi: Array<[string, Record<string, unknown>]> = [
      ['push', { pushInviata: true }],
      ['sveglia confermata', { allarmeLocaleIl: '2026-11-20T08:31:00.000Z' }],
      ['email', { emailInviata: true }],
    ]
    for (const [desc, flags] of verdi) {
      const p = pillolaScadenza({ ...base, ...flags }, mattino20)!
      expect(`${desc} -> ${p.tono}`).toBe(`${desc} -> verde`)
      expect(p.etichetta.startsWith('✅')).toBe(true)
      // il verde DICE la prova con parole normali: arrivato / visto / scattata / partito
      expect(`${desc} -> ${p.riga.includes('arrivato') || p.riga.includes('visto') || p.riga.includes('scattata') || p.riga.includes('partito')}`).toBe(`${desc} -> true`)
    }
  })

  test('v4.98 — i grigi non promettono prove: Da controllare e In programma non dicono arrivato/visto', () => {
    const passata = pillolaScadenza({ ...base, notificata: true }, mattino21)!
    expect(passata.riga).not.toContain('arrivato')
    expect(passata.riga).not.toContain('visto')
    const futura = pillolaScadenza({ ...base }, pomeriggio15)!
    expect(futura.riga).not.toContain('arrivato')
    expect(futura.riga).not.toContain('visto')
  })

  test('la lista e la finestra ricevono la STESSA verita` (stessa funzione, due formati)', () => {
    const a = pillolaScadenza({ ...base, notificata: true }, mattino17dopoSveglia)!
    const b = pillolaScadenza({ ...base, notificata: true }, mattino17dopoSveglia)!
    // deterministica: due chiamate, stesso risultato
    expect(a.lista).toBe(b.lista)
    expect(a.etichetta).toBe(b.etichetta)
    // e nel caso reale il tono e` lo stesso per lista e finestra (amber)
    expect(a.tono).toBe(b.tono)
  })

  test('12/12/2026 (oltre la scadenza): grigio Da controllare, riga breve', () => {
    const p = pillolaScadenza({ ...base }, futuro12)!
    expect(p.tono).toBe('grigio')
    expect(p.etichetta).toBe('⚠ Da controllare')
    expect(p.riga.length).toBeLessThan(140)
  })
})

describe('pillolaScadenza — v4.95 la quarta prova, v4.98 le parole: visto batte arrivato', () => {
  test('campanellaLetta sola -> VERDE "Visto dal cliente" (l`avviso e` arrivato E visto)', () => {
    const p = pillolaScadenza({ ...base, campanellaLetta: true }, mattino17dopoSveglia)!
    expect(`campanellaLetta sola -> ${p.tono}`).toBe('campanellaLetta sola -> verde')
    expect(p.etichetta).toBe('✅ Visto dal cliente')
    expect(p.lista).toBe('✓ visto dal cliente')
    expect(p.riga).toContain('visto')
  })

  test('precedenza v4.98: la campanella aperta (VISTO) batte la push (ARRIVATO) — la prova piu` forte comanda', () => {
    const p = pillolaScadenza({ ...base, pushInviata: true, campanellaLetta: true }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Visto dal cliente')
    expect(p.lista).toBe('✓ visto dal cliente')
  })

  test('precedenza: sveglia confermata + campanella letta -> Visto dal cliente', () => {
    const p = pillolaScadenza({ ...base, allarmeLocaleIl: '2026-11-20T08:31:00.000Z', campanellaLetta: true }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Visto dal cliente')
  })

  test('precedenza: campanella letta batte l`email', () => {
    const p = pillolaScadenza({ ...base, emailInviata: true, campanellaLetta: true }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Visto dal cliente')
  })

  test('push e sveglia insieme (senza campanella) -> Avviso arrivato, la push racconta la consegna', () => {
    const p = pillolaScadenza({ ...base, pushInviata: true, allarmeLocaleIl: '2026-11-20T08:31:00.000Z' }, mattino20)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Avviso arrivato')
    expect(p.riga).toContain('arrivato')
  })

  test('scadenza passata con campanella letta -> VERDE Visto dal cliente (la prova vale anche per le passate)', () => {
    const p = pillolaScadenza({ ...base, campanellaLetta: true }, mattino21)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Visto dal cliente')
  })

  test('scadenza passata con push -> VERDE Avviso arrivato (prova written, niente "Da controllare")', () => {
    const p = pillolaScadenza({ ...base, pushInviata: true }, mattino21)!
    expect(p.tono).toBe('verde')
    expect(p.etichetta).toBe('✅ Avviso arrivato')
  })

  test('senza campanellaLetta tutto resta come prima (le righe amber non cambiano)', () => {
    const p = pillolaScadenza({ ...base, notificata: true }, mattino17dopoSveglia)!
    expect(p.tono).toBe('amber')
    expect(p.riga).toContain('scattata')
  })
})
