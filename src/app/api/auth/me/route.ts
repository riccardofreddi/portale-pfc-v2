import { NextResponse } from 'next/server'
import {
  getSession, creaSessione, setSessionCookie, sessioneDaRinnovare,
} from '@/lib/auth'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ user: null })

  const user = await db.user.findUnique({ where: { username: session.sub } })
  if (!user) return NextResponse.json({ user: null })

  // v4.133 - RINNOVO della sessione (sliding session). Prima il token
  // nasceva al login e moriva a scadenza fissa (7 giorni): chi non
  // apriva l'app per una settimana trovava il login a ogni riapertura,
  // e con la sessione morta non giravano piu' dati freschi ne' polling.
  // Ora, se il token e' VALIDO ma vecchio di almeno un giorno, la
  // risposta porta nel cookie un token NUOVO (durata piena: 180 giorni,
  // vedi auth.ts) e la scadenza scorre a ogni uso. Il client nativo
  // salva il cookie nuovo dalla risposta di /me (client.ts v4.133); il
  // browser lo salva da solo con lo standard Set-Cookie.
  // I dati del token nuovo vengono dal DB di ADESSO, non dal vecchio
  // token: se name o role sono cambiati nel frattempo, il token
  // rinnovato li riflette (niente ruoli vecchi congelati per mesi).
  // Con sessione SCADUTA il rinnovo non avviene mai: qui sopra
  // getSession() ha gia' risposto user:null.
  if (sessioneDaRinnovare(session.iat)) {
    const jwt = await creaSessione({
      username: user.username,
      name: user.name,
      role: user.role === 'admin' ? 'admin' : 'client',
    })
    await setSessionCookie(jwt)
  }

  return NextResponse.json({
    user: {
      username: user.username,
      name: user.name,
      role: user.role === 'admin' ? 'admin' : 'client',
      exemptMaintenance: user.exemptMaintenance,
    },
  })
}
