/**
 * v4.98 — traduciEsitoSveglia (pfc-utils, client-safe): IL TRADUTTORE DEI
 * MESSAGGI DEL REGISTRO. Il giro del check salva gli esiti in linguaggio di
 * server ("campanella avvisi creata in app", "push di rete taciuta: sveglia
 * armata dall'app", "il giro tace"): la finestra "Promemoria scadenza" deve
 * mostrarli in italiano umano senza toccare il motore (mossa 1 della
 * semplificazione, richiesta dell'utente: "i messaggi in archivio cliente
 * promemoria sono molto confusionari").
 *
 * I testi qui sotto sono ESATTAMENTE quelli che testoEsitoPreavviso e
 * testoEsitoOggi (sveglie-registro.ts v4.95-v4.97) scrivono nel registro e
 * quelli gia' presenti nella storia degli ultimi 21 giorni: la traduzione
 * deve riconoscere TUTTI, uniti dai separatori " · ", e per qualunque testo
 * non riconosciuto (versioni future, esiti nuovi) restituire l'originale
 * invariato — mai inventare.
 */
import { traduciEsitoSveglia } from '../src/lib/pfc-utils'

describe('traduciEsitoSveglia — i testi veri del registro, uno per uno', () => {
  test('campanelle del piano (g>0): "campanella" diventa "messaggio"', () => {
    expect(traduciEsitoSveglia('campanella avvisi creata in app')).toBe('messaggio arrivato in app')
    expect(traduciEsitoSveglia('campanella avvisi già in app')).toBe('messaggio già arrivato in app')
  })

  test('campanelle del giorno stesso (g=0): "quotidiana" diventa "messaggio del giorno"', () => {
    expect(traduciEsitoSveglia('campanella quotidiana creata in app')).toBe('messaggio del giorno arrivato in app')
    expect(traduciEsitoSveglia('campanella quotidiana già in app')).toBe('messaggio del giorno già arrivato in app')
  })

  test('push di rete dei giorni di piano: consegnata / gia-consegnata / taciuta / fallita', () => {
    expect(traduciEsitoSveglia('push di rete "Scade tra 6 giorni" consegnata (app chiusa)')).toBe('avviso arrivato sul telefono (app chiusa)')
    expect(traduciEsitoSveglia('push di rete già consegnata in un giro precedente: il giro tace')).toBe('avviso già partito in precedenza: nessun avviso doppio')
    expect(traduciEsitoSveglia("push di rete taciuta: sveglia armata dall'app")).toBe('il telefono aveva già avvisato (sveglia 8:30): nessun avviso doppio')
    expect(traduciEsitoSveglia('push di rete non consegnata: il giro riprova')).toBe('avviso non arrivato: il sistema riproverà')
  })

  test('v4.134: il testo NUOVO della push taciuta ("sveglia confermata dal telefono") si traduce come il vecchio', () => {
    // la guardia v4.134 ha cambiato la frase del registro: la storia vecchia
    // ("sveglia armata dall'app") e le voci nuove devono restare leggibili.
    expect(traduciEsitoSveglia('push di rete taciuta: sveglia confermata dal telefono')).toBe('il telefono aveva già avvisato (sveglia 8:30): nessun avviso doppio')
    expect(traduciEsitoSveglia("campanella avvisi creata in app · push di rete taciuta: sveglia confermata dal telefono")).toBe('messaggio arrivato in app · il telefono aveva già avvisato (sveglia 8:30): nessun avviso doppio')
  })

  test('push di riserva del giorno stesso ("Scade OGGI"): le tre voci del giro', () => {
    expect(traduciEsitoSveglia('push "Scade OGGI" consegnata')).toBe('avviso di riserva arrivato sul telefono (app chiusa)')
    expect(traduciEsitoSveglia('push "Scade OGGI" taciuta: sveglia confermata dal telefono')).toBe('il telefono aveva già avvisato (sveglia 8:30): nessun avviso doppio')
    expect(traduciEsitoSveglia('push "Scade OGGI" non consegnata: il giro riprova')).toBe('avviso di riserva non arrivato: il sistema riproverà')
  })

  test('email di cortesia', () => {
    expect(traduciEsitoSveglia('email di cortesia inviata')).toBe('email di cortesia inviata')
  })
})

describe('traduciEsitoSveglia — esiti COMPOSTI del giro (parti unite da " · ")', () => {
  test('giorno di piano con sveglia armata: campanella + push taciuta (il caso reale del 30/11)', () => {
    expect(
      traduciEsitoSveglia("campanella avvisi creata in app · push di rete taciuta: sveglia armata dall'app"),
    ).toBe('messaggio arrivato in app · il telefono aveva già avvisato (sveglia 8:30): nessun avviso doppio')
  })

  test('giorno stesso: campanella quotidiana gia` in app + push "Scade OGGI" consegnata', () => {
    expect(
      traduciEsitoSveglia('campanella quotidiana già in app · push "Scade OGGI" consegnata'),
    ).toBe('messaggio del giorno già arrivato in app · avviso di riserva arrivato sul telefono (app chiusa)')
  })

  test('primo avvio con push consegnata e email di cortesia', () => {
    expect(
      traduciEsitoSveglia('campanella avvisi creata in app · push di rete "Scade tra 10 giorni" consegnata (app chiusa) · email di cortesia inviata'),
    ).toBe('messaggio arrivato in app · avviso arrivato sul telefono (app chiusa) · email di cortesia inviata')
  })

  test('push di rete gia` consegnata in un giro precedente (il giro tace)', () => {
    expect(
      traduciEsitoSveglia('campanella avvisi già in app · push di rete già consegnata in un giro precedente: il giro tace'),
    ).toBe('messaggio già arrivato in app · avviso già partito in precedenza: nessun avviso doppio')
  })
})

describe('traduciEsitoSveglia — robustezza: mai inventare, mai rompere', () => {
  test('testo sconosciuto (versioni future): esce INVARIATO, identico all`input', () => {
    const ignoto = 'esito di una versione futura mai vista prima'
    expect(traduciEsitoSveglia(ignoto)).toBe(ignoto)
  })

  test('pezzo misto: parte riconosciuta + parte ignota — l`ignota resta originale', () => {
    expect(traduciEsitoSveglia('email di cortesia inviata · qualcosa di nuovo del futuro')).toBe(
      'email di cortesia inviata · qualcosa di nuovo del futuro',
    )
  })

  test('stringa vuota e casi limite', () => {
    expect(traduciEsitoSveglia('')).toBe('')
  })

  test('spazi attorno ai pezzi: il trim non rompe la traduzione', () => {
    expect(traduciEsitoSveglia('campanella avvisi creata in app ·  push "Scade OGGI" consegnata')).toBe(
      'messaggio arrivato in app · avviso di riserva arrivato sul telefono (app chiusa)',
    )
  })

  test('il parola chiave "push" in un testo inventato NON si traduce se non e` un esito vero', () => {
    // un pezzo che contiene "push" ma non e` nessun esito del giro: resta originale
    const strano = 'il cliente non ha la push attivata'
    expect(traduciEsitoSveglia(strano)).toBe(strano)
  })
})
