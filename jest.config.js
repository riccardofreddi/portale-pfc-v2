/** jest con ts-jest: i test importano src/lib/scadenza-notify.ts
 *  con db/push/email sostituiti da mock (moduleNameMapper). */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  moduleNameMapper: {
    '^\\./db$': '<rootDir>/test/mocks/db.ts',
    '^\\./push$': '<rootDir>/test/mocks/push.ts',
    '^\\./email$': '<rootDir>/test/mocks/email.ts',
    // v4.133: i test possono importare le ROTTE (che usano gli import
    // '@/...'), es. test/sessione-180.test.ts chiama GET di /api/auth/me.
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transform: {
    // v4.133: anche i .js (non solo i .ts): serve a trasformare in
    // CommonJS 'jose' (usato da src/lib/auth per firmare/verificare i
    // token di sessione), che dalla v6 e' distribuito SOLO in ESM e che
    // jest in preset ts-jest non sa richiedere da solo.
    '^.+\\.[jt]sx?$': [
      'ts-jest',
      {
        tsconfig: {
          module: 'commonjs',
          moduleResolution: 'node',
          esModuleInterop: true,
          target: 'es2020',
          strict: true,
          skipLibCheck: true,
          allowJs: true,
        },
      },
    ],
  },
  // v4.133: tutti i pacchetti in node_modules restano non trasformati,
  // TRANNE 'jose' (ESM-only, vedi sopra): deve passare per ts-jest.
  transformIgnorePatterns: ['/node_modules/(?!(jose)/)'],
}
