import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { segnaCampanellaLettaNelRegistro } from '@/lib/sveglie-registro'

export const dynamic = 'force-dynamic'

// v4.82: le voci di notifica nate prima della correzione portano un
// carattere di sostituzione U+FFFD nel testo ("caricato i<FFFD>p..."):
// corruzione nata con v4.77-web nella riga del singolare. Le voci VECCHIE
// gia' in database guariscono a tempo di lettura, senza migrazioni:
// il caso noto "i<FFFD>p" torna "in ", ogni altro FFFD residuo si toglie.
function ripulisciTestoNotifica(text: string): string {
  return text.replace('i\uFFFDp', 'in ').replace(/\uFFFD/g, '')
}

// v4.96 — PROVA "VISTA IN APP" DURABLE AL TOCCO. L'app cancella le
// notifiche lette alla chiusura del pannello ("pulisci lette", progetto
// v4.5): la lettura registrata solo dal giro del giorno dopo poteva
// sparire prima di essere scritta. Da oggi il TOCCO del cliente scrive
// subito letta=true nel registro sveglie (system_settings, chiave
// sveglie_scadenze), che nessuna pulizia dell'app tocca: la pillola verde
// "Vista in app" della finestra Promemoria resta vera per sempre
// (finche' la scadenza vive nel registro, 21 giorni dopo la scadenza).
// Best-effort: un errore del registro non blocca mai la segna_lette.
const TIPI_CAMPANELLA = ['scadenza', 'scadenza_oggi']
async function provaVistaInApp(dopo: () => Promise<unknown>): Promise<void> {
  try {
    await dopo()
  } catch {
    // il registro non puo' rompere la risposta
  }
}

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })

  // Usa relazione Prisma: una sola query invece di findUnique + findMany
  const notifiche = await db.notification.findMany({
    where: { user: { username: session.sub } },
    orderBy: { ts: 'desc' },
  })

  return NextResponse.json({
    notifiche: notifiche.map((n) => ({
      id: n.id,
      type: n.type,
      text: ripulisciTestoNotifica(n.text),
      detail: n.detail,
      ts: n.ts,
      read: n.read,
      year: n.year,
      folder: n.folder,
    })),
  })
}

export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const action = searchParams.get('action')
  const id = searchParams.get('id') // ID singola notifica per segna letta

  // Una sola lookup utente riusata per tutte le azioni
  const user = await db.user.findUnique({ where: { username: session.sub }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 })

  if (action === 'segna_lette') {
    // Filtro opzionale per tipo (es. ?tipi=messaggio,richiesta_upload): permette di
    // segnare come lette SOLO certe notifiche senza azzerare avvisi/documenti.
    const tipi = searchParams.get('tipi')?.split(',').filter(Boolean) ?? null
    const year = searchParams.get('year')
    const folder = searchParams.get('folder')
    if (id) {
      await db.notification.updateMany({ where: { id, userId: user.id }, data: { read: true } })
      // v4.96 — se la riga toccata era la campanella di una scadenza,
      // la prova entra nel registro sveglie ADESSO (durable).
      const riga = await db.notification.findFirst({
        where: { id, userId: user.id, type: { in: TIPI_CAMPANELLA } },
        select: { detail: true },
      })
      if (riga?.detail)
        await provaVistaInApp(() => segnaCampanellaLettaNelRegistro(riga.detail as string))
    } else {
      // v4.96 — le campanelle scadenze che quest'azione sta per marcare:
      // le dettagliamo PRIMA (dopo updateMany sarebbero tutte read e qui
      // serve la lista di quelle che PASSANO da non-lette a lette), con
      // GLI STESSI filtri dell'updateMany (tipi/year/folder): se il filtro
      // esclude le scadenze, nessuna prova inventata.
      const rilevanti = tipi ? TIPI_CAMPANELLA.filter((t) => tipi.includes(t)) : TIPI_CAMPANELLA
      const campanelle =
        rilevanti.length > 0
          ? await db.notification.findMany({
              where: {
                userId: user.id,
                read: false,
                type: { in: rilevanti },
                ...(year ? { year } : {}),
                ...(folder ? { folder } : {}),
              },
              select: { detail: true },
            })
          : []
      await db.notification.updateMany({
        where: {
          userId: user.id,
          read: false,
          ...(tipi ? { type: { in: tipi } } : {}),
          ...(year ? { year } : {}),
          ...(folder ? { folder } : {}),
        },
        data: { read: true },
      })
      const percorsi = Array.from(new Set(campanelle.map((n) => n.detail).filter(Boolean)))
      for (const p of percorsi)
        await provaVistaInApp(() => segnaCampanellaLettaNelRegistro(p as string))
    }
    return NextResponse.json({ ok: true })
  }
  if (action === 'pulisci_lette') {
    await db.notification.deleteMany({ where: { userId: user.id, read: true } })
    return NextResponse.json({ ok: true })
  }
  if (action === 'pulisci_tutte') {
    await db.notification.deleteMany({ where: { userId: user.id } })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Azione non supportata' }, { status: 400 })
}
