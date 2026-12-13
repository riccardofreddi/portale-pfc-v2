/**
 * v4.99 — Il canale Android delle push FCM scelto PER TELEFONO
 * (fcm-canali.ts, file puro senza import: nessun mock necessario).
 *
 * Storia: il server consegnava OGNI push sul canale 'pfc-alerts-v2', che
 * su alcuni telefoni e' nato congelato diverso (muto o spento): la
 * "notifica di prova" di Impostazioni non arrivava sentita/visibile mentre
 * la "Prova suono" della campanella (locale, canale nuovo v4.126) suonava.
 * Ora l'app aggiornata dichiara 'pfc-alerts-v3' alla registrazione e il
 * server consegna le sue push sul canale nuovo; i telefoni vecchi restano
 * ESATTAMENTE come sempre.
 *
 * Le due funzioni sono le DUE META' del patto app-server:
 * - dispositivoConCanale: come il server ANNOTA la dichiarazione
 *   (scrittura del campo "device" alla registrazione);
 * - canalePushPerDispositivo: come il server LA LEGGE a ogni invio.
 */
import {
  canalePushPerDispositivo,
  dispositivoConCanale,
  CANALE_PUSH_PREDEFINITO,
  CANALE_PUSH_AVVISI_V3,
  CANALE_DICHIARATO_V3,
} from '../src/lib/fcm-canali'

describe('canalePushPerDispositivo (lettura a ogni invio)', () => {
  it('telefono vecchio senza device (null): canale di sempre', () => {
    expect(canalePushPerDispositivo(null)).toBe(CANALE_PUSH_PREDEFINITO)
  })

  it('telefono vecchio con device assente (undefined): canale di sempre', () => {
    expect(canalePushPerDispositivo(undefined)).toBe(CANALE_PUSH_PREDEFINITO)
  })

  it('device vuoto: canale di sempre', () => {
    expect(canalePushPerDispositivo('')).toBe(CANALE_PUSH_PREDEFINITO)
  })

  it('registrazioni precedenti alla v4.99 ("Android", "iOS"): canale di sempre', () => {
    expect(canalePushPerDispositivo('Android')).toBe(CANALE_PUSH_PREDEFINITO)
    expect(canalePushPerDispositivo('iOS')).toBe(CANALE_PUSH_PREDEFINITO)
  })

  it('telefono aggiornato Android: canale nuovo', () => {
    expect(canalePushPerDispositivo('Android/av3')).toBe(CANALE_PUSH_AVVISI_V3)
  })

  it('telefono aggiornato iOS: canale nuovo', () => {
    expect(canalePushPerDispositivo('iOS/av3')).toBe(CANALE_PUSH_AVVISI_V3)
  })

  it('valori quasi-uguali NON passano: niente sorprese', () => {
    // senza lo slash il segno non c'e'
    expect(canalePushPerDispositivo('Androidav3')).toBe(CANALE_PUSH_PREDEFINITO)
    // il segno vale SOLO in coda
    expect(canalePushPerDispositivo('Android/av3/extra')).toBe(
      CANALE_PUSH_PREDEFINITO,
    )
    // maiuscolo diverso: il segno lo scrive solo il server
    expect(canalePushPerDispositivo('Android/AV3')).toBe(
      CANALE_PUSH_PREDEFINITO,
    )
  })

  it('spazi intorno tollerati (difesa: lo segno lo scrive il server, ma non si sa mai)', () => {
    expect(canalePushPerDispositivo(' Android/av3 ')).toBe(
      CANALE_PUSH_AVVISI_V3,
    )
  })
})

describe('dispositivoConCanale (scrittura alla registrazione)', () => {
  it('app aggiornata Android: base + segno', () => {
    expect(dispositivoConCanale('Android', CANALE_DICHIARATO_V3)).toBe(
      'Android/av3',
    )
  })

  it('app aggiornata iOS: base + segno', () => {
    expect(dispositivoConCanale('iOS', CANALE_DICHIARATO_V3)).toBe('iOS/av3')
  })

  it('telefono vecchio (niente canaleAvvisi): base invariato', () => {
    expect(dispositivoConCanale('Android', undefined)).toBe('Android')
    expect(dispositivoConCanale('Android')).toBe('Android')
    expect(dispositivoConCanale('Android', null)).toBe('Android')
  })

  it('valori estranei in canaleAvvisi IGNORATI (lista bianca di uno solo)', () => {
    expect(dispositivoConCanale('Android', 'pfc-alerts-v2')).toBe('Android')
    expect(dispositivoConCanale('Android', 'pfc-alerts-v3 ')).toBe('Android')
    expect(dispositivoConCanale('Android', 42)).toBe('Android')
    expect(dispositivoConCanale('Android', {})).toBe('Android')
    expect(dispositivoConCanale('Android', 'AV3')).toBe('Android')
  })

  it('base assente/vuota/strana: resta "Android" (come le app mandano di fatto)', () => {
    expect(dispositivoConCanale(undefined, CANALE_DICHIARATO_V3)).toBe(
      'Android/av3',
    )
    expect(dispositivoConCanale(null, CANALE_DICHIARATO_V3)).toBe('Android/av3')
    expect(dispositivoConCanale('', CANALE_DICHIARATO_V3)).toBe('Android/av3')
    expect(dispositivoConCanale('  ', CANALE_DICHIARATO_V3)).toBe('Android/av3')
    expect(dispositivoConCanale('')).toBe('Android')
  })

  it('IDEMPOTENTE: ri-registrazioni non duplicano mai il segno', () => {
    expect(dispositivoConCanale('Android/av3', CANALE_DICHIARATO_V3)).toBe(
      'Android/av3',
    )
    // e una registrazione SENZA dichiarazione ripulisce (l'app non l'ha
    // dichiarata: il server non la inventa)
    expect(dispositivoConCanale('Android/av3', undefined)).toBe('Android')
  })

  it('spazi nel base tollerati e ripuliti', () => {
    expect(dispositivoConCanale(' Android ', CANALE_DICHIARATO_V3)).toBe(
      'Android/av3',
    )
  })
})

describe('round-trip app -> server -> invio', () => {
  it('telefono aggiornato: dichiarato, annotato, consegnato sul canale nuovo', () => {
    const device = dispositivoConCanale('Android', CANALE_DICHIARATO_V3)
    expect(canalePushPerDispositivo(device)).toBe(CANALE_PUSH_AVVISI_V3)
    // e una ri-registrazione (stesso giro) non cambia niente
    const diNuevo = dispositivoConCanale(device, CANALE_DICHIARATO_V3)
    expect(diNuevo).toBe(device)
    expect(canalePushPerDispositivo(diNuevo)).toBe(CANALE_PUSH_AVVISI_V3)
  })

  it('telefono vecchio: niente dichiarazione, canale di sempre (zero cambiamenti)', () => {
    const device = dispositivoConCanale('Android')
    expect(device).toBe('Android')
    expect(canalePushPerDispositivo(device)).toBe(CANALE_PUSH_PREDEFINITO)
  })

  it('i tre canali esportati sono i valori vivi attesi (difesa da refusi)', () => {
    expect(CANALE_PUSH_PREDEFINITO).toBe('pfc-alerts-v2')
    expect(CANALE_PUSH_AVVISI_V3).toBe('pfc-alerts-v3')
    expect(CANALE_DICHIARATO_V3).toBe('pfc-alerts-v3')
  })
})
