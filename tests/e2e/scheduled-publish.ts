import { execFileSync } from 'node:child_process'

import { type APIRequestContext, expect } from '@playwright/test'

import { repoRoot } from './compose-project.mjs'
import { composeProject, postgresDb, postgresUser } from './env'

/**
 * Scheduled publishes, as a person queues them with the admin's Schedule publish drawer.
 *
 * REST cannot create `payload-jobs` rows, and the drawer is a server function, so the job is
 * inserted straight into the e2e database with the input shape `payload.jobs.queue` writes from
 * the drawer. Needs the local Docker stack: skip these tests on a remote target.
 */
export const canScheduleJobs = !process.env.PLAYWRIGHT_BASE_URL

/** Queues a schedule (un)publish of a document that is due now, and returns the job ID */
export function schedule(
  type: 'publish' | 'unpublish',
  doc: { relationTo: string; value: number | string },
  user: { relationTo: 'users'; value: number | string },
): number {
  const input = JSON.stringify({
    type,
    doc: { relationTo: doc.relationTo, value: String(doc.value) },
    user,
  })
  const sql = `INSERT INTO payload_jobs (input, task_slug, queue, wait_until) VALUES ('${input.replaceAll("'", "''")}'::jsonb, 'schedulePublish', 'default', now()) RETURNING id`
  const output = execFileSync(
    'docker',
    [
      'compose',
      '-p',
      composeProject,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      postgresUser,
      '-d',
      postgresDb,
      '-qtAc',
      sql,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  )
  return Number(output.trim())
}

/** Runs the due jobs, as the cron does on Railway. `api` must be signed in */
export async function runJobs(api: APIRequestContext) {
  const response = await api.get('/api/payload-jobs/run')
  expect(response.ok(), await response.text()).toBeTruthy()
}

/** The guard's refusal of a draft save on a document with a pending scheduled publish */
export const refusedScheduled = /has a scheduled publish/
