import { type APIRequestContext, expect } from '@playwright/test'

import { adminEmail, adminName, adminPassword } from './env'

/**
 * Signs the admin in on `request`, so its cookie carries the session. On a fresh database
 * (a spec running alone, without app.spec.ts) it onboards the admin through first-register
 * first, which also signs them in.
 */
export async function signInAsAdmin(request: APIRequestContext): Promise<void> {
  const login = await request.post('/api/users/login', {
    data: { email: adminEmail, password: adminPassword },
  })
  if (login.ok()) return

  const first = await request.post('/api/users/first-register', {
    data: { email: adminEmail, name: adminName, password: adminPassword },
  })
  expect(
    first.ok(),
    `admin onboarding: login answered ${login.status()} and first-register answered ${first.status()}`,
  ).toBeTruthy()
}

/** A Lexical rich text value holding one paragraph */
export const paragraph = (text: string) => ({
  root: {
    type: 'root',
    direction: null,
    format: '',
    indent: 0,
    version: 1,
    children: [
      {
        type: 'paragraph',
        direction: null,
        format: '',
        indent: 0,
        textFormat: 0,
        textStyle: '',
        version: 1,
        children: [
          { type: 'text', detail: 0, format: 0, mode: 'normal', style: '', text, version: 1 },
        ],
      },
    ],
  },
})
