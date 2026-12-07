import type React from 'react'

import { getCachedRedirects } from '@/utilities/getRedirects'
import { notFound, redirect } from 'next/navigation'

interface Props {
  disableNotFound?: boolean
  url: string
}

/* This component helps us with SSR based dynamic redirects */
export const PayloadRedirects: React.FC<Props> = async ({ disableNotFound, url }) => {
  const redirects = await getCachedRedirects()()

  const redirectItem = redirects.find((redirect) => redirect.from === url)

  if (redirectItem?.to?.url) {
    redirect(redirectItem.to.url)
  }

  // Redirects are read as an anonymous visitor, so a reference is only populated when the
  // visitor can read its target. An unpublished or deleted target acts like no redirect.
  const reference = redirectItem?.to?.reference
  if (reference && typeof reference.value === 'object' && reference.value?.slug) {
    const prefix = reference.relationTo === 'pages' ? '' : `/${reference.relationTo}`
    redirect(`${prefix}/${reference.value.slug}`)
  }

  if (disableNotFound) return null

  notFound()
}
