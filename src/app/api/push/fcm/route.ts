/**
 * POST /api/push/fcm
 *   body: { token, device?, canaleAvvisi? }
 *   - Registra (o aggiorna) un token FCM per l'utente loggato (app nativa v3).
 *   - v4.99: l'app aggiornata dichiara in "canaleAvvisi" il canale Android
 *     che ha creato; il server lo annota nel campo gia'
 *     esistente "device" ('Android/av3', fcm-canali.ts) SENZA toccare lo
 *     schema del database: da quel momento ogni push FCM per questo
 *     telefono (di prova e vere) parte sul canale che sa suonare. Valori
 *     estranei o assenti (telefoni vecchi) = dispositivo come sempre.
 *   - v4.139: la lista bianca ha DUE valori: 'pfc-alerts-v4' (app dalla
 *     v4.138, il canale che nasce ricreato a ogni aggiornamento) e
 *     'pfc-alerts-v3' (app 1.88.37, finche' non installa la v4.138).
 *
 * DELETE /api/push/fcm
 *   body: { token }
 *   - Rimuove il token (logout / disinstallazione app).
 *
 * MODULO ADDITIVO: non interferisce con /api/push/subscribe (Web Push v2).
 */

import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { dispositivoConCanale } from '@/lib/fcm-canali'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const session = await getSession()
    if (!session) {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 })
    }

    const body = await req.json()
    const token: string | undefined = body?.token
    const device: string | undefined = body?.device
    // v4.99: la dichiarazione del canale dell'app aggiornata (vedi header).
    // unknown di proposito: dispositivoConCanale accetta qualunque cosa e
    // annotta il segno SOLO per i valori esatti 'pfc-alerts-v4' (v4.139,
    // app dalla v4.138) e 'pfc-alerts-v3' (v4.126-v4.137).
    const canaleAvvisi: unknown = body?.canaleAvvisi
    const deviceFinale = dispositivoConCanale(device, canaleAvvisi)

    if (!token) {
      return NextResponse.json({ error: 'token obbligatorio' }, { status: 400 })
    }

    const user = await db.user.findUnique({
      where: { username: session.sub },
      select: { id: true },
    })
    if (!user) {
      return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 })
    }

    await db.fcmToken.upsert({
      where: { token },
      create: { token, device: deviceFinale, userId: user.id },
      update: { device: deviceFinale, userId: user.id },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[FCM subscribe] errore:', err)
    return NextResponse.json({ error: 'Errore server' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession()
    if (!session) {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    const token: string | undefined = body?.token
    if (!token) {
      return NextResponse.json({ error: 'token obbligatorio' }, { status: 400 })
    }

    await db.fcmToken.deleteMany({ where: { token } })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[FCM unsubscribe] errore:', err)
    return NextResponse.json({ error: 'Errore server' }, { status: 500 })
  }
}
