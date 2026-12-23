/**
 * Notifiche promemoria scadenze: campanella in-app + Web Push (anche a client
 * non loggato, gestita dal Service Worker). Usato da upload, gestione clienti
 * e cron giornaliero.
 *
 * v4.100 — MOSSA 2 DELLA SEMPLIFICAZIONE: UN SOLO CAPO PER LE DECISIONI
 * (l'utente del 2/12: "la logica delle notifiche e' molto contorta, possiamo
 * semplificare tutto" — mossa 1 v4.98 la vetrina admin, mossa 2 qui il
 * motore). Fino alla v4.99 le decisioni "chi avviso oggi?" erano sparse in
 * quattro funzioni (notifyScadenzaImminente, notifyScadenzaOggi,
 * notifyScadenzaDiOggi, notifyPreavvisoDiOggi) e nel giro del cron: la stessa
 * verita' scritta in piu' posti (giorniMancanti calcolato quattro volte, la
 * regola dei giorni di piano ripetuta in tre, la scelta dei canali in due).
 * Da oggi LE DECISIONI VIVONO IN UNA SOLA FUNZIONE PURA, pianoAvvisiDiOggi
 * ("cosa manca di consegnare oggi per questa scadenza?"), con LA TABELLA DEI
 * 5 GIORNI tutta in una vista; le quattro funzioni e il giro del cron
 * diventano ESECUTORI: leggono la decisione e fanno scritture e invii, zero
 * giudizi propri. Comportamento esterno BYTE-IDENTICO (v. il blocco del capo
 * piu' sotto).
 *
 * v4.75b — file identico alla v4.63 (consegna per canale v4.58, niente push
 * il giorno stesso v4.62, niente email il giorno stesso v4.63) + IN CODA la
 * nuova push dedicata "Scade OGGI" (notifyScadenzaDiOggi) che il cron usa
 * il giorno della scadenza quando il preavviso e' gia' stato consegnato:
 * e' la rete di sicurezza per l'allarme locale 8:30 perso dall'Android
 * (caso reale 24/9/2026). Tutto il resto non e' toccato.
 *
 * v4.118 — IL GIORNO STESSO FUNZIONA DAVVERO, UN AVVISO ALLA VOLTA:
 *  - la push "Scade OGGI" parte SOLO dentro la finestra dopo le 08:35 ora
 *    italiana (FINESTRA_PUSH_OGGI_MINUTI + oraItaliaMinuti): la sveglia
 *    locale delle 08:30 ha sempre il campo libero, la push entra come
 *    riserva dopo di lei, non piu' "quando capitava" (21/9/2026: 14:38);
 *  - parte anche se il preavviso non e' mai stato consegnato (prima il
 *    ramo del cron richiedeva notificata && pushInviata: chi non aveva
 *    ricevuto il preavviso non riceveva NIENTE il giorno stesso);
 *  - il telefono puo' CONFERMARE l'allarme locale (POST
 *    /api/documenti/scadenza/allarme-confermato, colonna
 *    scadenze.allarme_locale_il): con la conferma di oggi la push di
 *    riserva tace — un avviso solo, mai il doppione;
 *  - le guardie campanella e push sono SEPARATE: prima "campanella creata
 *    oggi" bloccava anche la push (verifica del 25/10/2026);
 *  - le push portano ora &documento= nel deep-link: toccandole l'app si
 *    apre direttamente sul file in scadenza (come le sveglie locali dalla
 *    v4.6), non solo sulla cartella.
 *
 * v4.83 — UN SOLO PREAVVISO. La push "⏰ Scadenza imminente" del server
 * (notifyScadenzaImminente) e' STATA TOLTA: era nata prima delle sveglie
 * locali, ma dalla v4.119 l'app arma da sola le sveglie "Scade tra N giorni"
 * alle 08:30 (anticipo dello studio + 10/3/1, programmate fino a 90 giorni),
 * quindi il mattino del primo giorno di finestra l'utente riceveva DUE
 * avvisi a ~90 minuti di distanza: la push del server ~07:00 (cron Vercel
 * 06:00 UTC) e la sveglia locale 08:30 (caso reale 16/11/2026, cliente
 * Freddi). Da oggi il preavviso sul telefono e' SOLO la sveglia locale; il
 * server resta con la campanella in-app e, per chi non ha canali push,
 * l'email di cortesia. Il GIORNO STESSO non cambia: sveglia locale 08:30 +
 * push di riserva "Scade OGGI" dopo le 08:35 solo se l'allarme non e'
 * stato confermato (v4.118-4.124, intoccato).
 *
 * v4.84 — RETE DI SICUREZZA DEL PREAVVISO (caso reale 9/11/2026, cliente
 * Freddi): il documento in scadenza il 13/11 con anticipo 4 giorni e'
 * arrivato l'8/11 alle 18:30, con l'app chiusa da due giorni. La sveglia
 * locale "Scade tra 4 giorni" del 9/11 alle 08:30 non e' MAI stata armata
 * (la sync che arma le sveglie gira solo a app aperta) e dalla v4.83 il
 * server non pusha piu' in anticipo: silenzio totale, solo la campanella
 * alla prima apertura. Ma il preavviso DEVE funzionare anche se l'app non
 * viene aperta per giorni o mesi. Da oggi il server rimanda la push
 * "⏰ Scade tra N giorni" (stesso testo della sveglia locale, deep-link al
 * documento) MA SOLO quando la sveglia locale NON PUO' esistere: l'app non
 * e' stata riaperta dopo la creazione della scadenza (l'app ripresenta il
 * token FCM a ogni apertura/ritorno in primo piano v4.51, quindi il max
 * di fcm_tokens.updated_at e' l'ultima apertura certa; vedi
 * notifyPreavvisoDiOggi). Chi apre l'app ha la sveglia armata e resta
 * coperto da lei — un solo avviso, mai il doppione (principio v4.83).
 * La push parte dentro la stessa finestra del giorno stesso (v4.87: dopo
 * le 10:00 italiane), una sola volta per scadenza
 * (flag pushInviata, il significato storico v4.58) e con lo stesso tag
 * della sveglia locale del preallarme ("pfc-scad-<id>-p<N>"): anche nel
 * caso limite entrambe finiscono nella stessa riga del vassoio, non
 * affiancate.
 *
 * v4.87 — LA RISERVA "SCADE OGGI" PARLA PIU' TARDI, PER NON RADDOPPIARE
 * (caso reale 13-14/11/2026, doppia notifica alle 08:30 e alle 09:30): il
 * giro del cron alle 08:45 mandava la push "Scade OGGI" PRIMA che il
 * telefono avesse potuto confermare l'allarme locale — la conferma
 * (allarme_locale_il) esiste solo a app aperta, e Google consegna la push
 * al primo uso del telefono (~09:30): doppione sistematico per chi aveva
 * la sveglia ma non apre l'app prima delle 08:45. Da oggi la finestra si
 * sposta alle 10:00 italiane (FINESTRA_PUSH_OGGI_MINUTI) e il cron Vercel
 * alle 09:15 UTC (10:15 it. solare / 11:15 it. legale): chi apre l'app
 * la mattina conferma PRIMA del giro e la push tace; chi non l'ha mai
 * aperta (sveglia persa, telefono morto) riceve comunque la riserva —
 * mai il silenzio, principio v4.118 intoccato.
 */
import { db } from './db'
import { sendPushToUserCanali } from './push'
import { sendEmail } from './email'
import { giorniDiPreavviso } from './pfc-utils'

/**
 * v4.87 — Finestra della push "Scade OGGI": la push del giorno stesso parte
 * SOLO a partire dalle 10:00 ora italiana (Europe/Rome). Prima era 08:35
 * (v4.118): il giro delle 08:45 sparava la push prima che il telefono
 * potesse confermare l'allarme locale (la conferma esiste solo a app
 * aperta) e chi aveva la sveglia riceveva anche la push ~09:30. Con la
 * finestra alle 10:00 il giro del cron (09:15 UTC = 10:15 it. solare)
 * trova la conferma di chi ha usato l'app la mattina, e un giro manuale
 * del mattino resta a campanelle. La sveglia locale 08:30 ha SEMPRE il
 * campo libero: la push entra solo dopo, come riserva.
 */
export const FINESTRA_PUSH_OGGI_MINUTI = 10 * 60 // 10:00

/**
 * v4.78c — Lease dello slot push "Scade OGGI": se un pending 'scadenza_oggi'
 * e' piu' giovane di cosi', un altro giro sta pushando ORA e tacciamo. Un
 * pending piu' vecchio e' un giro morto (crash tra presa e chiusura): lo
 * slot si riprende e la push riparte. 10 minuti e' ben sotto la distanza
 * tra i giri possibili (cron 10:15 + eventuali manuali) e ben sopra la
 * durata di un giro (maxDuration 60s).
 */
export const LEASE_PUSH_OGGI_MINUTI = 10

/**
 * Minuti trascorsi da mezzanotte secondo l'OROLOGIO ITALIANO (Europe/Rome).
 * Il server vive in UTC: su Vercel new Date().getHours() e' l'ora UTC, che
 * cambia con l'ora legale (08:35 it. solare = 07:35 UTC, legale = 06:35).
 * Intl con timeZone rende la finestra corretta tutto l'anno, senza
 * librerie esterne.
 */
export function oraItaliaMinuti(oggi: Date = new Date()): number {
  const parti = new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(oggi)
  const ore = Number(parti.find((p) => p.type === 'hour')?.value ?? '0')
  const minuti = Number(parti.find((p) => p.type === 'minute')?.value ?? '0')
  return ore * 60 + minuti
}

export function giorniMancanti(data: Date, oggi: Date): number {
  const msAlGiorno = 24 * 60 * 60 * 1000
  const d1 = Math.floor(data.getTime() / msAlGiorno)
  const d0 = Math.floor(oggi.getTime() / msAlGiorno)
  return d1 - d0
}

// ==========================================================================
// v4.100 — MOSSA 2: IL CAPO UNICO DELLE DECISIONI ("cosa manca di consegnare
// oggi per questa scadenza?"). Puro: niente database, nessun orologio
// nascosto (giorno e minuti arrivano dai parametri), le chiavette-flag
// (notificata, pushInviata, emailInviata, allarme_locale_il) arrivano gia'
// lette. Le chiavette del DATABASE (campanella al giorno, slot push,
// canali push esistenti) restano negli esecutori: sono fatti che una
// funzione pura non puo' vedere.
//
// LA TABELLA DEI 5 GIORNI (regole identiche a prima, ora leggibili in una
// sola vista — la colonna push vale per il GIRO delle 10:15; le vie
// upload/admin non pushano MAI e l'apertura app crea solo la campanella):
//
//   giorno                       campanella      sveglia 8:30  push di rete                     email di cortesia
//   ---------------------------  --------------  ------------  -------------------------------  --------------------------
//   g > anticipo                 no              no            no                               no
//   giorno di piano              una al giorno   SUONA         "Scade tra N giorni" dopo le     entro i 2 giorni finali,
//   (anticipo/10/3/1)            (guardia al                   10:00, UNA per scadenza, SOLO    SOLO senza canali push,
//                                giorno)                       se il telefono non ha confermato mai il giorno stesso
//                                                              la sveglia di oggi (chiavetta 4,
//                                                              v4.134: prima l'armatura)
//   giorno intermedio            solo alla       no            no                               come sopra (entro i 2
//   (0 < g < ant, non piano)     prima volta                                                    giorni finali)
//                                (chiavetta 1)
//   giorno stesso (g=0)          una al giorno   SUONA         riserva "Scade OGGI" dopo le     MAI (v4.63)
//                                (guardia al                   10:00, solo se la sveglia non
//                                giorno)                       ha confermato (chiavetta 4)
//   passata (g<0)                via upload/     no            no                               regola storica "critico
//                                admin solo al                                                  <= 2" intatta: il
//                                primo avvio                                                    comportamento e' di
//                                                                                               sempre, i test lo
//                                                                                               inchiodano
//
//   pagata: fuori da tutto (inFinestra false, nessun canale).
//
// LE CHIAVETTE ANTI-DOPPIONI RESTANO ESATTEMENTE DOVE SONO (invariate):
//  1. scadenze.notificata        -> la campanella dei giorni intermedi esce solo alla prima occorrenza
//  2. scadenze.pushInviata       -> una sola push di rete per scadenza (consegnata = il giro tace)
//  3. scadenze.emailInviata      -> una sola email di cortesia per scadenza
//  4. scadenze.allarme_locale_il -> la sveglia confermata dal telefono: la riserva "Scade OGGI" tace
//  5. guardia campanella-al-giorno (assicuraCampanellaGiornaliera: una riga per file per giorno)
//  6. slot della push "Scade OGGI" (scadenza -> scadenza_oggi_pending -> scadenza_oggi, lease 10 min, v4.78c)
//  7. guardia sveglia-confermata dei giorni di piano (v4.134: la stessa chiavetta 4 di oggi fa tacere
//     anche la push "Scade tra N giorni"; prima l'armatura max fcm_tokens.updated_at > createdAt,
//     falsa quando Android rimanda la sveglia di ore: caso 21/12/2026 sveglia arrivata alle 10:50)
//
// COMPORTAMENTO ESTERNO BYTE-IDENTICO alla v4.99: stessi test (110/110),
// stessi testi del registro sveglie, stesse scritture, stesse push — cambia
// SOLO DOVE vive la decisione.
//
// v4.134 — CAMBIA UNA DECISIONE: la push di rete dei giorni di piano tace
// sulla CONFERMA della sveglia di oggi (chiavette 4/7), non sull'armatura:
// chi non ha avuto l'avviso riceve la rete (il caso reale del 21/12/2026,
// sveglia delle 8:30 arrivata alle 10:50).
// ==========================================================================

/** I parametri del capo: la scadenza, il giorno e le chiavette-flag gia' lette. */
export type ParametriPiano = {
  dataScadenza: Date
  /** Anticipo scelto dallo studio (default 10 come sempre: giorniDiPreavviso difende i valori strani). */
  anticipoGiorni?: number
  pagata?: boolean
  /** Chiavetta 1: la riga scadenze ha gia' notificata=true? (assente = primo avvio) */
  notificata?: boolean
  /** Chiavetta 2: una push di rete e' gia' stata consegnata per questa scadenza? */
  pushInviata?: boolean
  /** Chiavetta 3: l'email di cortesia e' gia' partita? */
  emailInviata?: boolean
  /** Chiavetta 4: quando il telefono ha confermato l'allarme locale (assente = mai). */
  allarmeLocaleIl?: Date | string | null
  /** Minuti da mezzanotte ora italiana (default: oraItaliaMinuti(oggi) — la stessa citta' del giro). */
  oraItalia?: number
  /** Email del cliente, grezza: il capo la normalizza (trim + minuscole) come l'esecutore. */
  emailCliente?: string | null
}

/** La decisione del capo per UNA scadenza in UN giorno: canale per canale. */
export type PianoDelGiorno = {
  /** Giorni alla scadenza (negativo = passata), lo stesso numero di giorniMancanti. */
  g: number
  /** Il piano lavora questa scadenza oggi: non pagata e g <= anticipo. Le passate restano dentro come da regola storica di isScadenzaImminente (il cron le esclude con la query, l'apertura app le salta). */
  inFinestra: boolean
  /** Uno dei giorni di piano (anticipo/10/3/1): la sveglia 8:30 suona. g=0 NON e' un giorno di piano. */
  eGiornoDiPiano: boolean
  /** Oggi scade (g = 0). */
  eGiornoStesso: boolean
  /** Il telefono parla oggi (giorno di piano o giorno stesso): campanella garantita in app. */
  eGiornoDiSveglia: boolean
  /** Campanella del GIRO via notifyScadenzaImminente: 'se-manca' = primo avvio o giorno di piano (la guardia al giorno e' nell'esecutore); 'no' = questa via non la tocca (il giorno stesso la crea il ramo dedicato, notifyScadenzaOggi). forceNotifica dell'admin resta nella mano dell'esecutore, prima di tutto. */
  campanellaViaGiro: 'se-manca' | 'no'
  /** Push di rete oggi: 'riserva-oggi' = g=0, finestra aperta (>= 10:00 it.), sveglia non confermata -> il giro chiama notifyScadenzaDiOggi; 'tace-sveglia-confermata' = chiavetta 4 di oggi; 'fuori-finestra' = e' il giorno (piano o stesso) ma manca ancora la finestra delle 10:00; 'da-inviare' = giorno di piano, chiavetta 2 a false, finestra aperta -> il giro chiama notifyPreavvisoDiOggi (che ricontrolla la conferma della sveglia di oggi, chiavetta 7, v4.134); 'gia-consegnata' = chiavetta 2 a true (giorni precedenti); 'mai' = giorni intermedi, passate, fuori finestra. */
  pushDiRete:
    | 'riserva-oggi'
    | 'tace-sveglia-confermata'
    | 'fuori-finestra'
    | 'da-inviare'
    | 'gia-consegnata'
    | 'mai'
  /** Email di cortesia: 'da-inviare' = non e' il giorno stesso, entro i 2 giorni (o oltre: regola storica), indirizzo presente, chiavetta 3 a false -> l'esecutore controlla i canali push (solo chi non ne ha la riceve, v4.83); 'giorno-stesso' = MAI (v4.63); 'fuori-critico' = non siamo nei 2 giorni; 'gia-inviata' = chiavetta 3; 'senza-indirizzo' = il cliente non ha email; 'mai' = fuori finestra/pagata. */
  emailDiCortesia:
    | 'da-inviare'
    | 'giorno-stesso'
    | 'fuori-critico'
    | 'gia-inviata'
    | 'senza-indirizzo'
    | 'mai'
}

export function pianoAvvisiDiOggi(p: ParametriPiano, oggi: Date): PianoDelGiorno {
  const g = giorniMancanti(p.dataScadenza, oggi)
  const anticipo = p.anticipoGiorni ?? 10
  const giorniPiano = giorniDiPreavviso(anticipo)
  const eGiornoStesso = g === 0
  const eGiornoDiPiano = giorniPiano.includes(g)
  const eGiornoDiSveglia = eGiornoStesso || eGiornoDiPiano
  const pagata = p.pagata === true
  // La regola storica di isScadenzaImminente: non pagata e g <= anticipo,
  // senza guardia sul segno (le passate restano in finestra per le vie
  // upload/admin: il cron le esclude con la query, l'apertura app le salta).
  const inFinestra = !pagata && g <= anticipo

  // Campanella del giro: primo avvio (chiavetta 1) o giorno di piano. Il
  // giorno stesso il giro passa dal ramo dedicato: qui 'no' significa "non
  // in questa via", non "mai campanella".
  const campanellaViaGiro: PianoDelGiorno['campanellaViaGiro'] =
    inFinestra && (!(p.notificata ?? false) || eGiornoDiPiano) ? 'se-manca' : 'no'

  // Push di rete: la finestra e' la stessa del giorno stesso (v4.87: dopo
  // le 10:00 italiane la sveglia 8:30 ha avuto il suo spazio).
  const ora = p.oraItalia ?? oraItaliaMinuti(oggi)
  const finestraAperta = ora >= FINESTRA_PUSH_OGGI_MINUTI
  const svegliaIl = p.allarmeLocaleIl ? new Date(p.allarmeLocaleIl) : null
  const inizioGiornata = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate())
  const svegliaConfermataOggi = svegliaIl != null && svegliaIl >= inizioGiornata
  const pushInviata = (p.pushInviata ?? false) === true
  let pushDiRete: PianoDelGiorno['pushDiRete']
  if (!inFinestra || g < 0) {
    pushDiRete = 'mai'
  } else if (eGiornoStesso) {
    // Il giorno stesso la chiavetta 2 non guarda: la riserva ha le guardie
    // proprie (chiavette 5-6, dentro notifyScadenzaDiOggi).
    pushDiRete = svegliaConfermataOggi
      ? 'tace-sveglia-confermata'
      : finestraAperta
        ? 'riserva-oggi'
        : 'fuori-finestra'
  } else if (pushInviata) {
    pushDiRete = 'gia-consegnata'
  } else if (eGiornoDiPiano) {
    pushDiRete = finestraAperta ? 'da-inviare' : 'fuori-finestra'
  } else {
    pushDiRete = 'mai'
  }

  // Email di cortesia: la regola v4.83/v4.63 senza cambiamenti (chiavetta 3
  // qui; i canali push nell'esecutore).
  const a = p.emailCliente?.trim().toLowerCase() || null
  const emailInviata = (p.emailInviata ?? false) === true
  let emailDiCortesia: PianoDelGiorno['emailDiCortesia']
  if (!inFinestra) {
    emailDiCortesia = 'mai'
  } else if (eGiornoStesso) {
    emailDiCortesia = 'giorno-stesso'
  } else if (g > 2) {
    emailDiCortesia = 'fuori-critico'
  } else if (emailInviata) {
    emailDiCortesia = 'gia-inviata'
  } else if (!a) {
    emailDiCortesia = 'senza-indirizzo'
  } else {
    emailDiCortesia = 'da-inviare'
  }

  return {
    g,
    inFinestra,
    eGiornoDiPiano,
    eGiornoStesso,
    eGiornoDiSveglia,
    campanellaViaGiro,
    pushDiRete,
    emailDiCortesia,
  }
}

/** v4.100 — la vecchia guardia d'ingresso, ora una via del capo: stessa regola di sempre (non pagata e g <= anticipo), un solo posto dove vive. */
export function isScadenzaImminente(
  dataScadenza: Date,
  anticipoGiorni: number,
  pagata: boolean,
  oggi = new Date()
): boolean {
  return pianoAvvisiDiOggi({ dataScadenza, anticipoGiorni, pagata }, oggi).inFinestra
}

/**
 * v4.96 — UNA CAMPANELLA AL GIORNO PER FILE: la campanella in app del
 * piano avvisi (richiesta dell'utente del 20/11/2026: "ogni notifica
 * arriva anche in campanella"). Se per questo utente e questo documento
 * non esiste NESSUNA campanella creata OGGI (ne' 'scadenza', ne'
 * 'scadenza_oggi', ne' 'scadenza_oggi_pending': i tre tipi che il piano
 * puo' produrre in giornata, v4.118), la crea; se esiste gia' tace e
 * dice che era in app. Idempotente: cron + chance di riserva + giri
 * manuali sovrapposti = sempre UNA riga al giorno, mai il doppione.
 * L'inizio giornata e' mezzanotte UTC del server (come le guardie
 * v4.118 di notifyScadenzaOggi/notifyScadenzaDiOggi: stessa citta',
 * stessa mezzanotte per tutto il piano campanelle).
 */
export async function assicuraCampanellaGiornaliera(params: {
  userId: string
  filePath: string
  text: string
  oggi: Date
}): Promise<{ creata: boolean }> {
  const inizioGiornata = new Date(
    params.oggi.getFullYear(),
    params.oggi.getMonth(),
    params.oggi.getDate()
  )
  const giaOggi = await db.notification.findFirst({
    where: {
      userId: params.userId,
      detail: params.filePath,
      ts: { gte: inizioGiornata },
      OR: [{ type: 'scadenza_oggi' }, { type: 'scadenza_oggi_pending' }, { type: 'scadenza' }],
    },
  })
  if (giaOggi) return { creata: false }
  await db.notification.create({
    data: {
      userId: params.userId,
      type: 'scadenza',
      text: params.text,
      detail: params.filePath,
    },
  })
  return { creata: true }
}

/**
 * v4.97 — LE CAMPANELLE DEL PIANO NASCONO ALLA PRIMA APERTURA DELL'APP,
 * NON AL GIRO DELLE 10:15 (caso reale 24/11/2026, scadenza del 30/11 con
 * anticipo 6: sveglia "Scade tra 6 giorni" alle 08:30 perfetta, ma
 * entrando in app subito dopo la campanella era VUOTA — la riga la creava
 * il giro del cron alle 10:15: un buco di un'ora e tre quarti in cui il
 * telefono mostrava l'avviso e l'app sembrava non aver ricevuto nulla).
 * La v4.96 aveva corretto QUALE giorni hanno la campanella (tutti i giorni
 * del piano), non QUANDO nasce: qui nasce quando il cliente guarda.
 *
 * Chiamata da /api/documenti/scadenza/list (l'endpoint che l'app contatta
 * a OGNI apertura e la web usa per il banner): per ogni scadenza attiva
 * il cui OGGI e' un giorno di piano (anticipo/10/3/1) oppure il giorno
 * stesso, assicura la riga in campanella con la STESSA guardia del giro
 * (assicuraCampanellaGiornaliera: una sola riga al giorno per file, stessa
 * mezzanotte, idempotente con giri e aperture sovrapposte). Testo identico
 * a quello della sveglia/push (buildScadenzaNotificaText: "scade tra N
 * giorni" / "scade oggi"). Nessuna push e nessuna email da qui: l'avviso
 * di rete resta compito del giro (sveglia armata = il telefono ha gia'
 * parlato; chi non ha sveglie e non apre l'app ha il giro delle 10:15 e
 * le sue reti). Best-effort: un errore su un file non blocca gli altri
 * e non puo' rompere la risposta della lista.
 *
 * Coerenza con la macchina v4.118 del giorno stesso: la riga creata qui
 * di mattino e' type 'scadenza', che NON blocca la push di riserva (le
 * guardie sono separate) e alla push accettata viene morfata in
 * 'scadenza_oggi' (presa dello slot, v4.78c) — una sola riga a fine
 * giornata, come sempre. Il giro delle 10:15 la racconta come "gia' in
 * app": vero, e' nata alla prima apertura.
 */
export async function assicuraCampanellePianoDiOggi(params: {
  userId: string
  scadenze: Array<{
    filePath: string
    titolo: string
    dataScadenza: Date
    anticipoGiorni: number
  }>
  oggi?: Date
}): Promise<{ create: number; filePaths: string[] }> {
  const oggi = params.oggi ?? new Date()
  const filePaths: string[] = []
  for (const s of params.scadenze) {
    try {
      // v4.100 — la decisione la prende il capo: parla il telefono oggi?
      // (giorno di piano o giorno stesso: la stessa regola di prima, giorni
      // negativi e giorni fuori piano esclusi come sempre).
      const piano = pianoAvvisiDiOggi(
        { dataScadenza: s.dataScadenza, anticipoGiorni: s.anticipoGiorni },
        oggi,
      )
      if (!piano.eGiornoDiSveglia) continue
      const { creata } = await assicuraCampanellaGiornaliera({
        userId: params.userId,
        filePath: s.filePath,
        text: buildScadenzaNotificaText(s.titolo, s.dataScadenza, oggi),
        oggi,
      })
      if (creata) filePaths.push(s.filePath)
    } catch {
      // best-effort: la lista deve arrivare sempre
    }
  }
  return { create: filePaths.length, filePaths }
}

export function buildScadenzaNotificaText(titolo: string, dataScadenza: Date, oggi = new Date()): string {
  const giorni = giorniMancanti(dataScadenza, oggi)
  const quando = giorni <= 0 ? 'scade oggi' : `scade tra ${giorni} ${giorni === 1 ? 'giorno' : 'giorni'}`
  return `${titolo}: ${quando} (${dataScadenza.toLocaleDateString('it-IT')})`
}

/**
 * URL deep-link per aprire l'archivio sulla cartella del documento in
 * scadenza.
 * v4.118 — entra anche &documento= (tutto cio' che segue anno/cartella,
 * "nome.pdf" o "Sotto/nome.pdf" per le sottocartelle): toccando la push
 * l'app si apre DIRETTAMENTE sul documento in scadenza, non solo sulla
 * cartella. Stessa costruzione di partiFilePath dell'app (v4.6): il
 * risolutore dell'Archivio riconosce il parametro da li'. Percorso non
 * riconoscibile = fallback alla sola cartella (comportamento vecchio).
 */
export function scadenzaPushUrl(filePath: string): string {
  const parts = filePath.split('/')
  const anno = parts[2]
  const cartella = parts[3]
  const documento = parts.slice(4).join('/')
  if (anno && cartella && documento) {
    return (
      `/?tab=archivio&anno=${encodeURIComponent(anno)}` +
      `&cartella=${encodeURIComponent(cartella)}` +
      `&documento=${encodeURIComponent(documento)}`
    )
  }
  if (anno && cartella) {
    return `/?tab=archivio&anno=${encodeURIComponent(anno)}&cartella=${encodeURIComponent(cartella)}`
  }
  return '/?tab=archivio'
}

export async function notifyScadenzaImminente(params: {
  scadenzaId: string
  userId: string
  username: string
  titolo: string
  filePath: string
  dataScadenza: Date
  anticipoGiorni?: number
  pagata?: boolean
  /** Se true, forza la (ri)creazione della notifica campanella anche se gia presente. */
  forceNotifica?: boolean
  oggi?: Date
  /** Email del cliente (da User.email). Se presente e il cliente NON ha canali push, manda fallback email (v4.83). */
  emailCliente?: string | null
}): Promise<{ notified: boolean; pushSent: number; emailSent: boolean; campanellaCreata: boolean }> {
  const oggi = params.oggi ?? new Date()
  const anticipo = params.anticipoGiorni ?? 10
  const pagata = params.pagata ?? false

  if (!isScadenzaImminente(params.dataScadenza, anticipo, pagata, oggi)) {
    return { notified: false, pushSent: 0, emailSent: false, campanellaCreata: false }
  }

  const text = buildScadenzaNotificaText(params.titolo, params.dataScadenza, oggi)

  // v4.96 — LA CAMPANELLA IN APP NASCE OGNI GIORNO DI PIANO. Fino alla
  // v4.95 la creavamo UNA SOLA VOLTA per scadenza (guardia sul flag
  // notificata, scritto al primo avvio e mai piu' ripulito): il primo
  // giorno di finestra scriveva la riga in campanella e poi i giorni 3
  // e 1 (e ogni altro giorno di piano con la push gia' consegnata)
  // restavano SENZA riga: l'avviso vero era la sveglia/push del telefono,
  // ma nella campanella in app non c'era nulla da cliccare e il titolare
  // leggeva "il messaggio non e' arrivato" (caso reale 20/11/2026,
  // Glifato). Da oggi la regola e' quella chiesta dall'utente: OGNI
  // avviso del piano arriva ANCHE in campanella — una riga al giorno per
  // file (guardia interna alla helper assicuraCampanellaGiornaliera,
  // idempotente con giri sovrapposti). Il primo avvio resta sempre
  // coperto (anche i giorni intermedi tipo g=2 di una scadenza entrata
  // in ritardo), forceNotifica (admin ri-salva la scadenza) continua a
  // riaccendere il badge ricreando la riga. Il flag notificata resta
  // scritto piu' avanti (servono le guardie esterne del giro).
  // v4.100 — UNA SOLA LETTURA delle chiavette-flag della riga (prima erano
  // due: notificata qui, pushInviata/emailInviata piu' avanti; e' la STESSA
  // riga e nel mezzo non passa nessuna scrittura: stessi valori, una query
  // in meno).
  const stato = await db.scadenza.findUnique({
    where: { id: params.scadenzaId },
    select: { notificata: true, pushInviata: true, emailInviata: true },
  })

  // v4.100 — IL CAPO, secondo verbo (lette le chiavette): cosa manca di
  // consegnare oggi per questa scadenza? (campanella del giro, push di rete,
  // email di cortesia — canale per canale, la tabella dei 5 giorni)
  const piano = pianoAvvisiDiOggi(
    {
      dataScadenza: params.dataScadenza,
      anticipoGiorni: anticipo,
      pagata,
      notificata: stato?.notificata === true,
      pushInviata: stato?.pushInviata === true,
      emailInviata: stato?.emailInviata === true,
      emailCliente: params.emailCliente,
    },
    oggi,
  )
  // v4.95: il giro registra la sveglia con la frase giusta ("creata" vs
  // "già in app"): il fatto è se ADESSO la campanella nasce o esisteva già.
  let campanellaCreata = false
  if (params.forceNotifica) {
    await db.notification.create({
      data: {
        userId: params.userId,
        type: 'scadenza',
        text,
        detail: params.filePath,
      },
    })
    campanellaCreata = true
  } else if (piano.campanellaViaGiro === 'se-manca') {
    campanellaCreata = (
      await assicuraCampanellaGiornaliera({
        userId: params.userId,
        filePath: params.filePath,
        text,
        oggi,
      })
    ).creata
  }

  // v4.83 — NIENTE PUSH DI PREAVVISO. Fino alla v4.82 qui il server mandava
  // la push "⏰ Scadenza imminente" la prima volta che la scadenza entrava
  // nella finestra di anticipo (con ritento quotidiano finche' non
  // consegnata, v4.58): era l'unico preavviso PRIMA che esistessero le
  // sveglie locali. Dalla v4.119 pero' l'app arma da sola le sveglie
  // "Scade tra N giorni" alle 08:30, quindi il mattino del primo giorno di
  // finestra l'utente riceveva DUE avvisi a ~90 minuti di distanza: la push
  // del server ~07:00 (cron Vercel 06:00 UTC, oppure la chance di riserva
  // GitHub 06:05) e la sveglia locale 08:30 — caso reale 16/11/2026,
  // cliente Freddi: "Scadenza imminente" a ora sconosciuta + "Scade tra 10
  // giorni" alle 08:30. La coppia del GIORNO stesso era gia' stata
  // deduplicata in v4.118-4.124 (feedback allarme_locale_il + finestra
  // 08:35); questa era l'ultima coppia rimasta. Da oggi il preavviso sul
  // telefono e' SOLO la sveglia locale delle 08:30; il server resta con la
  // campanella in-app (creata sopra) e, per chi non ha canali push,
  // l'email di cortesia (piu' avanti). Chi non apre mai l'app non ha le
  // sveglie armate, ma ha la campanella al primo accesso e la rete del
  // giorno stesso intatta.
  // v4.62/v4.118 — il giorno stesso questa via (upload / admin imposta la
  // scadenza) non manda push MAI: il promemoria del giorno X e' la sveglia
  // LOCALE delle 8:30, e la push di riserva "Scade OGGI" esiste da un'altra
  // via (notifyScadenzaDiOggi, chiamata dal ramo dedicato del cron SOLO
  // dentro la finestra delle 10:00 italiane e SOLO se il telefono non ha
  // confermato l'allarme locale). Qui resta solo la campanella: la decisione
  // la presa il capo (eGiornoStesso), la guardia pushInviata resta qui.
  if (piano.eGiornoStesso && !stato?.pushInviata) {
    console.log(
      '[SCADENZA] scade oggi:',
      params.titolo,
      '- niente push su questa via: avvisa la sveglia locale delle 8:30'
    )
    // v4.63 - campanella "scade oggi" ANCHE per le scadenze la cui push
    // non e' mai stata consegnata su tutti i canali: prima restavano escluse
    // dalla seconda query del cron (che chiede pushInviata=true) e la loro
    // campanella restava ferma al vecchio testo "scade tra N giorni". La
    // guardia interna a notifyScadenzaOggi (una campanella al giorno per
    // file) rende tutto idempotente anche con piu' sveglie parallele.
    await notifyScadenzaOggi({
      scadenzaId: params.scadenzaId,
      userId: params.userId,
      username: params.username,
      titolo: params.titolo,
      filePath: params.filePath,
      dataScadenza: params.dataScadenza,
      oggi,
    }).catch(() => {})
  }

  // Email di cortesia — v4.83: SOLO per i clienti che non hanno NESSUN
  // canale push (zero token FCM e zero subscription web = nessuna via
  // push esiste per raggiungerli). Prima il criterio era "la push non e'
  // stata consegnata" (pushSent === 0): con la push di preavviso tolta
  // quel criterio sarebbe risultato vero per TUTTI e ogni cliente con
  // l'app avrebbe ricevuto anche l'email (nuovo rumore). Il telefono di
  // chi ha l'app e' coperto dalle sveglie locali "Scade tra N giorni"
  // alle 08:30; l'email resta la rete per chi non ha (piu') l'app.
  // Parte AL MASSIMO UNA VOLTA per scadenza (emailInviata), solo negli
  // ultimi 2 giorni prima della scadenza, MAI nel giorno stesso (v4.63:
  // un'email la mattina stessa era percepita come secondo promemoria).
  // v4.100 — la decisione email la presa il capo (emailDiCortesia
  // 'da-inviare': non e' il giorno stesso, siamo entro i 2 giorni finali o
  // oltre come da regola storica, indirizzo presente, mai partita). Qui
  // resta la chiavetta dei canali push: solo chi non ne ha riceve
  // l'email (v4.83).
  let emailSent = false
  const emailCliente = params.emailCliente?.trim().toLowerCase() || null
  if (piano.emailDiCortesia === 'da-inviare') {
    const [canaliFcm, canaliWeb] = await Promise.all([
      db.fcmToken.count({ where: { userId: params.userId } }),
      db.pushSubscription.count({ where: { userId: params.userId } }),
    ])
    if (emailCliente && canaliFcm === 0 && canaliWeb === 0) {
      emailSent = await sendEmail({
        to: emailCliente,
        subject: 'Promemoria scadenza',
        text:
          `Gentile cliente,\n\n` +
          `Le ricordiamo che risulta in scadenza il documento:\n  ${params.titolo}\n` +
          `${text}\n\n` +
          `Può consultarlo nell'area riservata del portale.\n\n` +
          `Cordiali saluti,\nLo Studio`,
        html:
          `<p>Gentile cliente,</p>` +
          `<p>Le ricordiamo che risulta in scadenza il documento <strong>${params.titolo}</strong>.</p>` +
          `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` +
          `<p>Può consultarlo nell'area riservata del portale.</p>` +
          `<p>Cordiali saluti,<br><strong>Lo Studio</strong></p>`,
      })
    }
  }

  await db.scadenza.update({
    where: { id: params.scadenzaId },
    data: {
      notificata: true,
      // v4.83 — pushInviata NON si tocca piu': la push di preavviso non
      // esiste piu', il valore storico resta com'e' (per le scadenze vecchie
      // e' true e il ramo del cron le salta subito: comportamento ok).
      emailInviata: emailSent ? true : (stato?.emailInviata ?? false),
    },
  })

  return { notified: true, pushSent: 0, emailSent, campanellaCreata }
}

/**
 * Promemoria dell'ULTIMO GIORNO ("scade oggi") — SOLO CAMPANELLA (v4.62).
 * Il giorno stesso della scadenza il cliente e' avvisato dalla sveglia
 * locale dell'app (8:30): qui creiamo solo la campanella silenziosa (badge
 * nella campana, zero rumore), cosi' il giorno resta visibile anche dentro
 * l'app. Niente push e niente email: erano loro i doppioni del pomeriggio.
 * Parte anche se la scadenza e' gia' stata notificata nei giorni
 * precedenti, ma AL MASSIMO UNA VOLTA AL GIORNO: la guardia e' la ricerca
 * di una campanella creata OGGI per lo stesso file, cosi' resta unico
 * anche se piu' sveglie (cron Vercel + sveglia di riserva) buscano insieme.
 * v4.96: la guardia e il create vivono in assicuraCampanellaGiornaliera
 * (la stessa helper dei giorni di piano) e il ritorno dice se la riga e'
 * nata adesso o esisteva gia' (il registro di giro la racconta giusta).
 * v4.100: ESECUTORE della campanella del giorno stesso — la decisione
 * "tocca a oggi?" la prende il capo pianoAvvisiDiOggi; qui restano solo le
 * guardie (chiavetta 5: una riga per file per giorno) e la scrittura.
 */
export async function notifyScadenzaOggi(params: {
  scadenzaId: string
  userId: string
  username: string
  titolo: string
  filePath: string
  dataScadenza: Date
  oggi?: Date
}): Promise<{ notified: boolean; pushSent: number; emailSent: boolean; campanellaCreata: boolean }> {
  const oggi = params.oggi ?? new Date()
  const text = buildScadenzaNotificaText(params.titolo, params.dataScadenza, oggi)

  const { creata: campanellaCreata } = await assicuraCampanellaGiornaliera({
    userId: params.userId,
    filePath: params.filePath,
    text,
    oggi,
  })

  // v4.62 — Qui finisce il lavoro del server il giorno stesso: solo la
  // campanella qui sopra. La push "Scadenza OGGI" e l'email di fallback
  // che stavano qui sono state TOLTE: la push raddoppiava la sveglia 8:30
  // dell'app (a volte con ore di ritardo, quando la sveglia di riserva su
  // GitHub arrivava nel pomeriggio) e l'email sembrava un secondo
  // promemoria. I clienti senza app sono gia' coperti dal primo avviso:
  // push di anticipo nei giorni prima + email di fallback entro i 2 giorni
  // finali. Il ritorno resta compatibile: pushSent 0, emailSent false,
  // notified = la campanella e' nata adesso (come le vecchie semantiche).
  return { notified: campanellaCreata, pushSent: 0, emailSent: false, campanellaCreata }
}

/**
 * PUSH DEDICATA "Scade OGGI" per il GIORNO della scadenza (v4.75b, rifatta
 * v4.118). Prima (v4.62-4.63) il server qui taceva del tutto e tutto
 * dipendeva dall'allarme locale delle 08:30 del telefono, che Android
 * puo' perdere in risparmio batteria: e' il caso reale del 24/9/2026
 * ("Scade OGGI" mai arrivato nonostante il preavviso del giorno prima).
 *
 * v4.118 — QUANDO parte (deciso dal ramo del giorno stesso in
 * /api/scadenze/check, che e' l'unico chiamante):
 *   1. finestra aperta: dopo le 08:35 ora italiana (la sveglia locale
 *      delle 08:30 ha avuto il suo spazio);
 *   2. il telefono NON ha confermato l'allarme locale (allarme_locale_il
 *      di oggi): se l'utente ha avuto la sveglia, la push tace;
 *   3. la push non e' gia' stata consegnata oggi (guardia qui sotto).
 * NON serve piu' che il preavviso sia stato consegnato (il vecchio
 * requisito notificata && pushInviata del cron e' stato tolto: chi non
 * aveva ricevuto il preavviso non riceveva NIENTE il giorno stesso).
 *
 * DUE GUARDIE SEPARATE (prima una sola, e morsicava la push: la campanella
 * silenziosa creata la mattina bloccava anche la push successiva):
 *  - guardia PUSH: esiste la campanella 'scadenza_oggi' di oggi? Viene
 *    scritta solo alla CHIUSURA della push, quindi e' il segno "la push di
 *    oggi e' gia' partita" e la chance successiva tace. La campanella
 *    'scadenza' del mattino da sola NON conta (non blocca la push).
 *  - UNA campanella sola per file e giorno: la dedupe finale tiene la piu'
 *    recente (zero rumore in campana).
 *
 * v4.78c — PRESA ATOMICA DELLO SLOT (chiude la race tra chance sovrapposte).
 * Prima il segno si scriveva DOPO la push: due giri sovrapposti leggevano
 * entrambi "segno assente" e sparavano entrambi. Ora lo slot si prende PRIMA
 * con updateMany condizionato sul type attuale: la campanella 'scadenza' del
 * mattino diventa 'scadenza_oggi_pending' SOLO nel giro che vince (chi
 * arriva secondo trova il type gia' cambiato, count=0, tace). Stati:
 *   'scadenza' (campanella mattino) -> 'scadenza_oggi_pending' (slot preso,
 *   push in volo, lease 10 min) -> 'scadenza_oggi' (push accettata).
 * Se la push NON parte, il pending torna 'scadenza': la chance dopo ritenta
 * (rete di sicurezza intatta). Se un giro muore a meta' (pending stale), la
 * chance dopo lo riprende e ripusha: MAI il silenzio, al peggio un doppione
 * (principio v4.118). Il doppio create a vuoto resta l'unico buco residuo:
 * richiede cron del mattino morto E chance sovrapposte, e il tag FCM
 * identico fa sostituire la seconda notifica alla prima nel vassoio.
 *
 * Niente email il giorno stesso (principio v4.63 confermato): questa
 * funzione non tocca l'email. Tag FCM "pfc-scad-<id>" (v4.81: allineato
 * all'identifier della sveglia locale dell'app, così la push può
 * sostituirla nel vassoio; è distinto dal tag del preavviso
 * "pfc-scadenza-<id>": i due avvisi di giorni diversi non si
 * sovrascrivono mai).
 * v4.100: ESECUTORE della riserva "Scade OGGI" — la decisione "tocca a
 * oggi?" la prende il capo (pushDiRete 'riserva-oggi'); qui resta la
 * macchina a stati dello slot (chiavette 5-6), intoccata dal 24/9/2026.
 */
export async function notifyScadenzaDiOggi(params: {
  scadenzaId: string
  userId: string
  username: string
  titolo: string
  filePath: string
  dataScadenza: Date
  oggi?: Date
}): Promise<{ pushSent: number }> {
  const oggi = params.oggi ?? new Date()
  const inizioGiornata = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate())

  // v4.118 — GUARDIA PUSH (separata dalla campanella): la campanella
  // 'scadenza_oggi' nasce solo alla CHIUSURA di una push accettata, quindi
  // e' lei il segno "push di oggi gia' partita". La campanella 'scadenza'
  // creata dalla finestra del mattino non deve bloccare la push.
  const giaPushOggi = await db.notification.findFirst({
    where: {
      userId: params.userId,
      type: 'scadenza_oggi',
      detail: params.filePath,
      ts: { gte: inizioGiornata },
    },
  })
  if (giaPushOggi) return { pushSent: 0 }

  const dataIt = params.dataScadenza.toLocaleDateString('it-IT')
  const text = `${params.titolo}: scade OGGI (${dataIt})`

  // v4.78c — PRESA ATOMICA DELLO SLOT (prima della push, non dopo). Un solo
  // updateMany condizionato sul type attuale: tra giri concorrenti count=1
  // per UNO solo, gli altri trovano il type gia' cambiato e tacciono.
  const adesso = new Date()
  const presa = await db.notification.updateMany({
    where: {
      userId: params.userId,
      detail: params.filePath,
      ts: { gte: inizioGiornata },
      type: 'scadenza',
    },
    data: { type: 'scadenza_oggi_pending', text, ts: adesso },
  })

  if (presa.count === 0) {
    // Nessuna campanella del mattino da promuovere: o non esiste (cron del
    // mattino morto), o un giro concorrente ha GIA' preso lo slot (la sua
    // campanella ora e' 'scadenza_oggi_pending').
    const pendente = await db.notification.findFirst({
      where: {
        userId: params.userId,
        detail: params.filePath,
        ts: { gte: inizioGiornata },
        type: 'scadenza_oggi_pending',
      },
      orderBy: { ts: 'desc' },
    })
    if (pendente) {
      const fresco =
        adesso.getTime() - pendente.ts.getTime() < LEASE_PUSH_OGGI_MINUTI * 60 * 1000
      if (fresco) {
        // Un altro giro sta pushando ORA: tacciamo.
        return { pushSent: 0 }
      }
      // Pending STALE: il giro che l'aveva preso e' morto prima di chiudere
      // (crash tra presa e chiusura). Riprendiamo lo slot con update
      // ATOMICO: il where richiede che il lease sia ANCORA scaduto, cosi'
      // tra due giri che lo riprendono insieme count=1 per UNO solo (chi
      // arriva secondo trova il ts gia' rinnovato e tace).
      const sogliaStale = new Date(adesso.getTime() - LEASE_PUSH_OGGI_MINUTI * 60 * 1000)
      const ripresa = await db.notification.updateMany({
        where: {
          userId: params.userId,
          detail: params.filePath,
          type: 'scadenza_oggi_pending',
          ts: { gte: inizioGiornata, lt: sogliaStale },
        },
        data: { ts: adesso },
      })
      if (ripresa.count === 0) return { pushSent: 0 }
    } else {
      // Cron del mattino morto: creiamo noi il pending. Due giri
      // concorrenti possono crearlo insieme (l'unica corsa non atomicabile
      // senza vincolo UNIQUE sul DB): succede SOLO se manca la campanella del
      // mattino E le chance si sovrappongono, e il tag FCM identico fa
      // sostituire la seconda notifica alla prima nel vassoio Android.
      await db.notification.create({
        data: {
          userId: params.userId,
          type: 'scadenza_oggi_pending',
          text,
          detail: params.filePath,
        },
      })
    }
  }

  // v4.119 (audit) — ID della campanella per il data della push. Nello slot
  // v4.78c il pending È la campanella finale: alla chiusura diventa
  // 'scadenza_oggi' restando la STESSA riga, quindi il suo id è stabile e
  // il pulsante "Segna come letto" dell'app segna la notifica giusta.
  const pendingId = (
    await db.notification.findFirst({
      where: {
        userId: params.userId,
        detail: params.filePath,
        ts: { gte: inizioGiornata },
        type: 'scadenza_oggi_pending',
      },
      orderBy: { ts: 'desc' },
      select: { id: true },
    })
  )?.id ?? null

  const esito = await sendPushToUserCanali(params.username, {
    // v4.137 — le stesse parole dell'app (v4.136): "Scadenza oggi" senza la
    // data nel corpo. La data resta nel testo della campanella qui sotto:
    // in una lista serve, in una sveglia no (l'utente del 23/12/2026).
    title: '⏰ Scadenza oggi',
    body: `"${params.titolo}" scade OGGI. Aprilo dall'archivio.`,
    url: scadenzaPushUrl(params.filePath),
    // v4.81 — TAG ALLINEATO ALLA SVEGLIA LOCALE. L'app (expo-notifications,
    // verificato su ExpoPresentationDelegate.kt 0.29) posta le sue notifiche
    // locali con tag = identifier e id numerico 0 (costante interna): la
    // sveglia del giorno stesso usa identifier "pfc-scad-<id>". Con lo
    // STESSO tag, se il display FCM usa anch'esso id 0 la push può
    // SOSTITUIRE la sveglia nel vassoio invece di affiancarla (chi aveva
    // l'allarme davanti non vede due righe "Scade OGGI" per lo stesso
    // file). Se l'id di display non coincide, non accade nulla di nuovo:
    // le push con lo stesso tag si sostituiscono tra loro, com'era già col
    // vecchio tag. Comportamento mai peggiore; la verifica vera è sul
    // telefono (sveglia visibile + app chiusa + push dopo le 08:35).
    tag: 'pfc-scad-' + params.scadenzaId,
    data: {
      testo: text,
      tipo: 'scadenza_oggi',
      // v4.119 (audit): id campanella (pulsante chirurgico) + scadenzaId
      // (regola unica lato telefono: la sveglia locale delle 08:30 si
      // tacita quando questa push arriva a app aperta).
      ...(pendingId ? { id: pendingId } : {}),
      scadenzaId: params.scadenzaId,
    },
  }).catch((e) => {
    console.error('[SCADENZA-OGGI] push errore:', e)
    return { fcm: 0, web: 0 }
  })
  const pushSent = esito.fcm + esito.web

  // v4.78c — CHIUSURA o RILASCIO dello slot.
  if (pushSent > 0) {
    // CHIUSURA: tutti i pending del giorno diventano il segno finale
    // 'scadenza_oggi' = "push di oggi accettata". La chance dopo tace.
    await db.notification.updateMany({
      where: {
        userId: params.userId,
        detail: params.filePath,
        ts: { gte: inizioGiornata },
        type: 'scadenza_oggi_pending',
      },
      data: { type: 'scadenza_oggi' },
    })
    // UNA campanella sola per file e giorno (v4.78b): se sono sopravvissuti
    // gemelli (forceNotifica admin / doppio create), teniamo la piu' recente
    // e ripuliamo le altre. Nota: si puo' arrivare qui con piu' segni anche
    // senza gemelli (una push + una creata tra presa e chiusura).
    const segni = await db.notification.findMany({
      where: {
        userId: params.userId,
        detail: params.filePath,
        ts: { gte: inizioGiornata },
        type: 'scadenza_oggi',
      },
      orderBy: { ts: 'desc' },
    })
    if (segni.length > 1) {
      await db.notification
        .deleteMany({ where: { id: { in: segni.slice(1).map((n) => n.id) } } })
        .catch(() => {})
    }
    // v4.89 — push accettata => pushInviata = true (significato storico v4.58:
    // "una push su questa scadenza e' arrivata davvero"). Prima la flag non
    // veniva MAI scritta su questa via: per i clienti con l'app (a cui il
    // server tace per design, la sveglia 08:30 fa da avviso) e per chi
    // riceveva solo la riserva del giorno stesso, la pillola dell'archivio
    // admin restava "in attesa" anche a notifica consegnata. Nessun effetto
    // collaterale: le letture della flag (salto del preavviso "notificata &&
    // pushInviata" nel cron, guardia scadeOggi di notifyScadenzaImminente)
    // riguardano i giorni PRIMA della scadenza, e qui siamo nel giorno stesso.
    await db.scadenza
      .update({ where: { id: params.scadenzaId }, data: { pushInviata: true } })
      .catch(() => {})
  } else {
    // RILASCIO: la push non e' stata accettata da nessun canale. Il pending
    // torna campanella del mattino ('scadenza', testo standard): la chance
    // dopo ritenta, la rete di sicurezza v4.75 resta intatta.
    await db.notification.updateMany({
      where: {
        userId: params.userId,
        detail: params.filePath,
        ts: { gte: inizioGiornata },
        type: 'scadenza_oggi_pending',
      },
      data: {
        type: 'scadenza',
        text: buildScadenzaNotificaText(params.titolo, params.dataScadenza, oggi),
      },
    })
  }

  return { pushSent }
}

// v4.90 — la regola dei giorni di preavviso vive ora in pfc-utils
// (client-safe): la finestra "Promemoria scadenza" dell'admin disegna il
// piano avvisi con la STESSA funzione del server — una sola regola in tutto
// il progetto. Il re-export mantiene la vecchia via d'import del cron
// (check/route.ts continua a prenderla da qui). Percorso RELATIVO (v4.91):
// l'alias '@/...' non esiste per jest (i test del check importano questo
// file direttamente) e dalla v4.90 la suite scadenza-oggi non partiva piu'.
export { giorniDiPreavviso } from './pfc-utils'

/**
 * v4.84 — PUSH "Scade tra N giorni" DEL SERVER: la rete di sicurezza del
 * preavviso quando il telefono NON ha dato prova di aver avvisato.
 *
 * PERCHE' ESISTE (caso Freddi 9/11/2026): la sveglia locale "Scade tra N
 * giorni" delle 08:30 viene armata SOLAMENTE dalla sync dell'app (a ogni
 * apertura l'app scarica la lista scadenze a 90 giorni e programma tutti i
 * preallarmi futuri, v4.118/v4.124). Un documento caricato mentre l'app e'
 * chiusa (sera, weekend, settimane intere) NON ha nessuna sveglia armata
 * fino alla prossima apertura: se l'apertura arriva dopo il giorno di
 * preavviso, l'avviso e' perso per sempre.
 *
 * v4.134 — LA GUARDIA CAMBIA DA "SVEGLIA ARMATA" A "SVEGLIA CONFERMATA"
 * (caso reale del 21/12/2026: la sveglia delle 08:30 e' arrivata alle
 * 10:50). Fino alla v4.133 la push di rete taceva quando l'app era stata
 * aperta DOPO la creazione della scadenza (guardia sul max di
 * fcm_tokens.updated_at > createdAt): ragionava sull'ARMATURA, ma un
 * allarme armato puo' NON SCATTARE — Android (soprattutto gli skin tipo
 * realme/vivo con restrizioni batteria, v4.130-v4.131) puo' rimandare
 * l'allarme di ore, e il server restava zitto per tutto il giorno: nessun
 * avviso di rete nei giorni di piano, nessun recupero (la sync che
 * riparerebbe gira solo a app aperta). Da oggi il telefono confessa QUANDO
 * l'avviso del piano e' stato EROGATO: l'app, alla sync (a ogni apertura),
 * trova il preallarme scattato nel vassoio o lo recupera al volo (v4.134
 * lato app) e chiama POST /api/documenti/scadenza/allarme-confermato —
 * scadenze.allarme_locale_il = oggi. SOLO quella prova fa tacere la push:
 *   - sveglia scattata e utente ha aperto l'app -> conferma -> push tace
 *     (un avviso solo, come sempre);
 *   - sveglia scattata ma app mai aperta -> nessuna conferma -> push di
 *     rete alle 10:05/10:15 (il doppione possibile e' lo stesso che il
 *     giorno stesso accetta dalla v4.87: "mai il silenzio, al peggio un
 *     doppione", principio v4.118);
 *   - sveglia persa/rimandata (il caso del 21/12) -> la push arriva come
 *     la rete che mancava, e a app aperta il recupero locale segna erogato
 *     senza ripeterlo (campo preavvisoConsegnatoOggi della lista).
 * Il doppio segno resta ONE-VERSO: una sola push di rete per scadenza
 * (flag pushInviata, chiavetta 6): la prima push accettata spegne le
 * successive (il giorno stesso ha la sua rete dedicata intatta).
 *
 * QUANDO la chiama il cron (/api/scadenze/check): il giorno e' uno dei
 * giorni di preavviso (giorniDiPreavviso) e l'ora italiana e' dentro la
 * finestra (v4.87: dopo le 10:00 italiane, FINESTRA_PUSH_OGGI_MINUTI).
 * I giri Vercel 09:05, 09:15 e 09:35 UTC (10:05/10:15/10:35 it. solare;
 * v4.135: le due chance di riserva stanno nei crons di vercel.json, dove
 * CRON_SECRET viaggia da solo con le chiamate cron - il workflow
 * scadenze-riserva.yml di v4.134 e' uscito dal repo) sono dentro e
 * portano la push; i giri manuali del mattino restano a campanelle.
 *
 * UNA SOLA VOLTA PER SCADENZA: push consegnata (fcm+web > 0) ->
 * scadenze.push_inviata = true: la guardia "notificata && pushInviata"
 * del capo saltera' questa scadenza nei giorni successivi. Push NON
 * consegnata -> flag non scritto -> la chance dopo (o il giorno di
 * preavviso successivo, col testo aggiornato "Scade tra M giorni")
 * ritenta: mai il silenzio.
 *
 * Il payload e' un NOTIFICATION message (titolo+corpo+canale per token,
 * fcm-canali.ts): lo mostra Google Play services anche a app chiusa da
 * mesi, senza eseguire codice dell'app. Tag identico all'identifier della
 * sveglia locale del preallarme ("pfc-scad-<id>-p<N>", v4.119): nel caso
 * limite in cui anche la sveglia fosse in vassoio, la push la SOSTITUISCE
 * invece di affiancarsi. data.tipo resta 'scadenza' (riconosciuta dal
 * client v4.124: il tocco apre il documento in deep-link).
 * v4.100: ESECUTORE della push di rete "Scade tra N giorni" — la decisione
 * la prende il capo (pushDiRete 'da-inviare'); qui resta la guardia
 * sveglia-confermata (chiavetta 4/7: allarme_locale_il di oggi, v4.134).
 */
export async function notifyPreavvisoDiOggi(params: {
  scadenzaId: string
  userId: string
  username: string
  titolo: string
  filePath: string
  dataScadenza: Date
  giorniPrima: number
  /** il telefono ha confermato l'avviso di piano di OGGI (allarme_locale_il >= mezzanotte di oggi) */
  allarmeConfermatoOggi?: boolean
  oggi?: Date
}): Promise<{ pushSent: number; motivo: 'sveglia-confermata' | 'inviata' | 'fallita' }> {
  if (params.allarmeConfermatoOggi === true) {
    console.log(
      '[SCADENZA-PREAVVISO] sveglia di oggi confermata dal telefono: push tace per',
      params.titolo,
    )
    return { pushSent: 0, motivo: 'sveglia-confermata' }
  }

  const dataIt = params.dataScadenza.toLocaleDateString('it-IT')
  const giorni = params.giorniPrima
  // v4.137 — le stesse parole dell'app (v4.136): il preallarme del giorno
  // prima dice "Scadenza domani" senza la data; quelli piu' lontani dicono
  // "Scadenza tra N giorni" e nel corpo la data resta (a 10 giorni
  // "domani" non basta).
  const esito = await sendPushToUserCanali(params.username, {
    title: giorni === 1 ? '⏰ Scadenza domani' : `⏰ Scadenza tra ${giorni} giorni`,
    body:
      giorni === 1
        ? `"${params.titolo}" scade domani. Aprilo dall'archivio.`
        : `"${params.titolo}" scade tra ${giorni} giorni (il ${dataIt}). Aprilo dall'archivio.`,
    url: scadenzaPushUrl(params.filePath),
    tag: `pfc-scad-${params.scadenzaId}-p${giorni}`,
    data: {
      tipo: 'scadenza',
      scadenzaId: params.scadenzaId,
      giorniPrima: String(giorni),
    },
  }).catch((e) => {
    console.error('[SCADENZA-PREAVVISO] push errore:', e)
    return { fcm: 0, web: 0 }
  })
  const pushSent = esito.fcm + esito.web

  if (pushSent > 0) {
    await db.scadenza
      .update({ where: { id: params.scadenzaId }, data: { pushInviata: true } })
      .catch(() => {})
  }

  console.log(
    `[SCADENZA-PREAVVISO] "${params.titolo}": push "Scade tra ${giorni} giorni" ` +
      `${pushSent > 0 ? 'inviata' : 'NON consegnata'} (fcm=${esito.fcm} web=${esito.web})`,
  )
  return { pushSent, motivo: pushSent > 0 ? 'inviata' : 'fallita' }
}
