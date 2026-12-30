/**
 * v4.99 — Il canale Android su cui il server consegna le push FCM,
 * scelto PER TELEFONO.
 *
 * Perche' esiste questo file: a app CHIUSA (o in background) il suono di
 * una push FCM lo decide SOLO il canale Android indicato nel messaggio, e
 * le impostazioni di un canale sono CONGELATE alla sua prima creazione
 * (Android ignora ogni modifica successiva: vedi v4.126 nell'app). Il
 * server indicava SEMPRE 'pfc-alerts-v2' ("Avvisi del portale"): su un
 * telefono dove quel canale e' nato/finito diverso (versione vecchia
 * dell'app o toccato a mano in Impostazioni) ogni push del server — la
 * notifica di prova e quelle vere — arriva muta o non compare affatto,
 * mentre l'app aggiornata mostra le SUE notifiche locali (sveglie 08:30,
 * avvisi a app aperta, Prova suono) sul canale NUOVO 'pfc-alerts-v3'
 * ("Avvisi e sveglie del telefono") che suona garantito. Da qui il
 * sintomo del 13/12: "prova suono" in campanella funziona, la "notifica
 * di prova" in Impostazioni no: sono due prove diverse, e la seconda
 * finiva sul canale rotto di quel telefono.
 *
 * Perche' NON si cambia il canale per tutti: i telefoni con l'app NON
 * aggiornata non hanno 'pfc-alerts-v3' e le loro push cadrebbero nel
 * canale di riserva di Firebase, quasi mute. SOLUZIONE (l'app parla, il
 * server ascolta, ZERO modifiche allo schema del database): alla
 * registrazione (POST /api/push/fcm) l'app aggiornata dichiara il proprio
 * canale (campo "canaleAvvisi"); il server lo annota nel campo gia'
 * esistente "device" con il suffisso "/av3" (es. "Android/av3") e a ogni
 * invio consegna la push sul canale giusto PER TOKEN: canale nuovo per i
 * telefoni aggiornati, 'pfc-alerts-v2' per tutti gli altri, che
 * continuano ESATTAMENTE come oggi.
 *
 * File PURO (nessun import): importabile dai test senza mock.
 */

/** Il canale usato finora da OGNI push FCM del server (dalla v4.0):
 *  resta il predefinito per tutti i telefoni che non dichiarano il
 *  canale nuovo. */
export const CANALE_PUSH_PREDEFINITO = 'pfc-alerts-v2'

/** Il canale nuovo v4.126 dell'app ("Avvisi e sveglie del telefono"):
 *  importanza alta, vibrazione, suono ESPLICITO scritti a processo
 *  avviato. Usato per i telefoni che lo dichiarano alla registrazione.
 *  v4.139: resta per i telefoni ancora sulla v4.136/1.88.37 (uno:
 *  quello dell'utente, finche' non installa la v4.138). */
export const CANALE_PUSH_AVVISI_V3 = 'pfc-alerts-v3'

/** v4.138 — Il canale NUOVO dell'app aggiornata (quarta generazione,
 *  "Avvisi e sveglie del telefono"): nasce dal caso reale del 24/12/2026
 *  (sveglia delle 08:30 arrivata PUNTUALE ma MUTA, primo mattino dopo
 *  l'aggiornamento 1.88.37). L'app v4.138 lo dichiara alla
 *  registrazione e il telefono lo crea da zero a ogni aggiornamento
 *  (CanaliRinnovatiReceiver, MY_PACKAGE_REPLACED): le push FCM del
 *  server per i telefoni aggiornati passano QUI. */
export const CANALE_PUSH_AVVISI_V4 = 'pfc-alerts-v4'

/** Il valore ESATTO che l'app aggiornata manda in "canaleAvvisi".
 *  Qualsiasi altro valore viene ignorato (i telefoni vecchi non mandano
 *  niente): la lista bianca e' volutamente corta, un valore imprevisto
 *  non puo' cambiare il comportamento di nessuno. v4.139: la lista ha
 *  DUE valori (v4 = app aggiornata, v3 = app di transizione). */
export const CANALE_DICHIARATO_V3 = 'pfc-alerts-v3'
export const CANALE_DICHIARATO_V4 = 'pfc-alerts-v4'

/** I suffissi che marcano, nel campo "device", un telefono aggiornato.
 *  v4.139: prima '/av3' (v4.126-v4.137), ora '/av4' (dalla v4.138). */
const SEGNO_CANALE_V3 = '/av3'
const SEGNO_CANALE_V4 = '/av4'

/**
 * Il canale Android per la push FCM di un telefono, letto dal campo
 * "device" salvato alla registrazione: "Android/av4" = canale nuovo v4
 * (dalla v4.138), "Android/av3" = canale v3 (app 1.88.37, finche' non
 * installa la v4.138), QUALUNQUE altra cosa (compreso null/undefined/
 * assente dei telefoni vecchi e dei dispositivi registrati prima della
 * v4.99) = canale di sempre. Deterministico e difeso: mai un valore
 * estraneo, mai un canale che il telefono non ha dichiarato.
 */
export function canalePushPerDispositivo(device?: string | null): string {
  const d = typeof device === 'string' ? device.trim() : ''
  if (d.endsWith(SEGNO_CANALE_V4)) {
    return CANALE_PUSH_AVVISI_V4
  }
  if (d.endsWith(SEGNO_CANALE_V3)) {
    return CANALE_PUSH_AVVISI_V3
  }
  return CANALE_PUSH_PREDEFINITO
}

/**
 * Il valore da salvare in "device" alla registrazione: base ("Android"
 * o "iOS", come le app lo mandano da sempre) + il segno del canale SE
 * l'app ha dichiarato esattamente 'pfc-alerts-v4' (v4.138) o
 * 'pfc-alerts-v3' (v4.126-v4.137). Idempotente: il segno gia' presente
 * NON si duplica e un telefono che cambia canale (es. si aggiorna dalla
 * v3 alla v4) si riscrive PULITO (mai "Android/av3/av4"). Difeso: base
 * vuoto/assente/strano = "Android" (il valore che l'app manda di fatto
 * a ogni registrazione).
 */
export function dispositivoConCanale(
  device?: string | null,
  canaleAvvisi?: unknown,
): string {
  const grezzo = typeof device === 'string' ? device.trim() : ''
  const base = grezzo || 'Android'
  // Un segno gia' presente si toglie (QUALSIASI segno noto): cosi' un
  // telefono che cambia canale da una versione all'altra si riscrive
  // da zero e nessuna ri-registrazione produce segni doppi.
  const pulito = base.endsWith(SEGNO_CANALE_V4)
    ? base.slice(0, -SEGNO_CANALE_V4.length)
    : base.endsWith(SEGNO_CANALE_V3)
      ? base.slice(0, -SEGNO_CANALE_V3.length)
      : base
  if (canaleAvvisi === CANALE_DICHIARATO_V4) {
    return `${pulito}${SEGNO_CANALE_V4}`
  }
  if (canaleAvvisi === CANALE_DICHIARATO_V3) {
    return `${pulito}${SEGNO_CANALE_V3}`
  }
  return pulito
}
