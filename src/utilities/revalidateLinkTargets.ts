import { revalidateTag } from 'next/cache'

/**
 * The header, footer and redirects are cached as an anonymous visitor sees them, so a link or
 * redirect to a page or post is only kept while its target is public. The page and post hooks
 * call this on every save that involves a published version and on every delete, which covers
 * publishing, unpublishing, renaming and deleting.
 */
export const revalidateLinkTargets = () => {
  revalidateTag('global_header', 'max')
  revalidateTag('global_footer', 'max')
  revalidateTag('redirects', 'max')
}
