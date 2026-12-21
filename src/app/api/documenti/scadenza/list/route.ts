/**
 * /api/documenti/scadenza/list
 * GET - restituisce le scadenze del cliente loggato (solo quelle non ancora
 * passate). Usato dal banner "Scadenze imminenti" nell'area cliente e
 * dall'app (sync sveglie, ?giorni=90).
 *
 * v4.97 — oltre a restituire la lista, assicura le CAMPANELLE DEL PIANO di
 * oggi (giorni anticipo/10/3/1 + giorno stesso): la riga in campanella nasce
 * alla PRIMA apertura dell'app, non al giro del cron delle 10:15 — prima,
 * chi entrava in app tra le 08:30 (sveglia) e le 10:15 (giro) trovava la
 * campanella vuota nonostante l'avviso sul telefono. Stessa guardia del
 * giro (una riga al giorno per file), nessuna push/email da qui,
 * best-effort (vedi assicuraCampanellePianoDiOggi in scadenza-notify.ts).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { giorniMancanti, assicuraCampanellePianoDiOggi } from '@/lib/scadenza-notify'
import { giorniDiPreavviso } from '@/lib/pfc-utils'
import {
  leggiRegistroSveglie,
  pushPreavvisoConsegnataOggi,
  type RegistroSveglie,
} from '@/lib/sveglie-registro'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })

  const user = await db.user.findUnique({ where: { username: session.sub }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 })

  const oggi = new Date()
  // v4.76 - Inizio della giornata (00:00 del fuso del server, come fa il cron
  // in check/route.ts). Prima qui si usava l'istante pieno (new Date()): le
  // scadenze sono salvate a mezzanotte UTC, quindi la scadenza USCIVA dalla
  // lista alle 02:00 italiane del GIORNO STESSO: il banner "scade OGGI"
  // spariva proprio il giorno della scadenza, la sync dell'app tra le 02:00
  // e le 08:30 cancellava la sveglia delle 08:30 senza riarmarla e il
  // recupero "avviso immediato" della v4.75 non poteva mai scattare.
  // Con l'inizio giornata la scadenza resta visibile per tutto il suo giorno.
  const inizioOggi = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate())
  const scadenze = await db.scadenza.findMany({
    where: {
      userId: user.id,
      pagata: false,
      dataScadenza: { gte: inizioOggi },
    },
    orderBy: { dataScadenza: 'asc' },
  })

  // v4.118 — Finestra della lista. Default (senza parametro): solo le
  // scadenze dentro il periodo di preavviso di ognuna, il comportamento
  // storico del banner "Scadenze imminenti" del web (nessun cliente vede
  // niente di nuovo). Con ?giorni=N (l'app RN passa 90) la lista si
  // allarga a N giorni: l'app arma le sveglie locali delle 08:30 per
  // TUTTE le scadenze conosciute, non solo per quelle della finestra di
  // preavviso — se il cliente non apre l'app per due settimane, gli
  // allarmi delle scadenze successive restano programmati lo stesso
  // (punto 4 della verifica del 25/10/2026). La forma della risposta non
  // cambia: cambia solo quante righe entrano.
  const giorniParam = Number(req.nextUrl.searchParams.get('giorni'))
  const giorniLista =
    Number.isInteger(giorniParam) && giorniParam > 0 && giorniParam <= 366
      ? giorniParam
      : null

  // Solo scadenze nel periodo di preavviso (banner "Scadenze imminenti"),
  // oppure nelle N giorni chiesti dall'app (?giorni=90).
  const imminenti = scadenze.filter((s) => {
    const giorni = giorniMancanti(s.dataScadenza, oggi)
    return giorniLista != null ? giorni <= giorniLista : giorni <= s.anticipoGiorni
  })

  // v4.97 — LE CAMPANELLE DEL PIANO NASCONO QUI, ALLA PRIMA APERTURA
  // DELL'APP (caso reale 24/11/2026: sveglia "Scade tra 6 giorni" alle
  // 08:30 perfetta, ma entrando in app la campanella era vuota perche' la
  // riga la scriveva solo il giro del cron alle 10:15). Per ogni scadenza
  // il cui oggi e' un giorno di piano (anticipo/10/3/1) o il giorno stesso,
  // assicura la riga con la stessa guardia del giro (una al giorno per
  // file): il cliente entra, e nel giro di un secondo la campanella ha il
  // messaggio da cliccare. Best-effort: non puo' rompere la lista.
  await assicuraCampanellePianoDiOggi({
    userId: user.id,
    scadenze: imminenti,
    oggi,
  }).catch(() => {})

  // v4.81 — LA LISTA DICE SE LA PUSH "SCADE OGGI" È GIÀ STATA CONSEGNATA.
  // L'app, aprendosi DOPO le 08:30, non deve ripetere l'avviso locale di
  // recupero quando l'utente ha già ricevuto (e magari svazzato via) la
  // push di riserva: era il doppione garantito per chi svuota il vassoio
  // al mattino. Il segno è la campanella 'scadenza_oggi' di OGGI (scritta
  // solo DOPO una push accettata, v4.78c — i pending 'scadenza_oggi_pending'
  // NON contano: push ancora in volo o morta). Solo le scadenze del giorno
  // stesso sono rilevanti: una query sola, e solo se ce ne sono.
  const inizioDomani = new Date(inizioOggi.getTime() + 24 * 60 * 60 * 1000)
  const scadenzeDiOggi = imminenti.filter(
    (s) => s.dataScadenza >= inizioOggi && s.dataScadenza < inizioDomani
  )
  let dettagliConPushOggi = new Set<string>()
  if (scadenzeDiOggi.length > 0) {
    const segni = await db.notification.findMany({
      where: {
        userId: user.id,
        type: 'scadenza_oggi',
        detail: { in: scadenzeDiOggi.map((s) => s.filePath) },
        ts: { gte: inizioOggi },
      },
      select: { detail: true },
    })
    dettagliConPushOggi = new Set(segni.map((n) => n.detail))
  }

  // v4.134 — LA LISTA DICE ANCHE SE LA PUSH DI RETE DEI GIORNI DI PIANO
  // ("Scade tra N giorni", i preallarmi 10/3/1/anticipo) e' gia' stata
  // consegnata OGGI. Il segno vive nel registro sveglie (voce (file, g)
  // con push 'consegnata' di oggi): la push di rete dei giorni di piano
  // non scrive righe in campanella, quindi il registro e' l'unico posto
  // dove il fatto resta scritto. L'app usa il campo per NON ripetere il
  // recupero locale quando la rete ha gia' avvisato (il doppione
  // "push alle 10:05 + recupero alle 10:30" del preallarme perso):
  // stesso ruolo di pushInviataOggi per il giorno stesso (v4.121).
  // App vecchie ignorano il campo; server vecchi senza campo = recupero
  // come sempre (mai il silenzio per un campo mancante).
  const scadenzePianoDiOggi = imminenti.filter((s) => {
    const g = giorniMancanti(s.dataScadenza, oggi)
    return g > 0 && giorniDiPreavviso(s.anticipoGiorni).includes(g)
  })
  let registro: RegistroSveglie = {}
  if (scadenzePianoDiOggi.length > 0) {
    registro = await leggiRegistroSveglie().catch(() => ({}))
  }
  const preavvisiConsegnati = new Set<string>()
  for (const s of scadenzePianoDiOggi) {
    const g = giorniMancanti(s.dataScadenza, oggi)
    if (pushPreavvisoConsegnataOggi(registro, s.filePath, g, inizioOggi)) {
      preavvisiConsegnati.add(s.filePath)
    }
  }

  return NextResponse.json({
    scadenze: imminenti.map((s) => ({
      id: s.id,
      titolo: s.titolo,
      filePath: s.filePath,
      dataScadenza: s.dataScadenza,
      anticipoGiorni: s.anticipoGiorni,
      pagata: s.pagata,
      // v4.81: campo nuovo; le app vecchie lo ignorano da sole.
      pushInviataOggi: dettagliConPushOggi.has(s.filePath),
      // v4.134: la push di rete dei giorni di piano e' gia' stata consegnata
      // oggi? (registro sveglie; false per il giorno stesso e i giorni non
      // di piano, dove il campo non ha significato).
      preavvisoConsegnatoOggi: preavvisiConsegnati.has(s.filePath),
    })),
  })
}
