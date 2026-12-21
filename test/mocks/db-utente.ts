/**
 * v4.133 - DB finto per i test di sessione: la rotta /api/auth/me chiede
 * findUnique e trova sempre l'utente di prova 'mario'.
 */

export const utenteProva = {
  id: 'utente-1',
  username: 'mario',
  name: 'Mario Rossi',
  role: 'client' as 'client' | 'admin',
  exemptMaintenance: false,
  passwordHash: 'pbkdf2_sha256$100000$00$00',
}

export const db = {
  user: {
    findUnique: async () => utenteProva,
  },
}
