'use client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import React, { useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

const debounceMs = 200

const searchURL = (query: string) =>
  query ? `/search?${new URLSearchParams({ q: query })}` : '/search'

/**
 * The search box on /search. It starts from the URL's `?q=` and navigates only when the visitor
 * types, so opening a search link (or going back to one) keeps its query.
 */
export const Search: React.FC = () => {
  const router = useRouter()
  const query = useSearchParams().get('q') ?? ''
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The last query this box navigated to, so its own navigations don't overwrite what the
  // visitor has typed since
  const lastNavigatedQuery = useRef(query)

  // The URL changed without the visitor typing here (back/forward, a link): show its query
  useEffect(() => {
    if (query === lastNavigatedQuery.current) return
    lastNavigatedQuery.current = query
    clearTimeout(timer.current)
    if (inputRef.current) inputRef.current.value = query
  }, [query])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
        }}
      >
        <Label htmlFor="search" className="sr-only">
          Search
        </Label>
        <Input
          id="search"
          ref={inputRef}
          defaultValue={query}
          onChange={(event) => {
            const value = event.target.value
            clearTimeout(timer.current)
            timer.current = setTimeout(() => {
              if (value === lastNavigatedQuery.current) return
              lastNavigatedQuery.current = value
              router.push(searchURL(value))
            }, debounceMs)
          }}
          placeholder="Search"
        />
        <button type="submit" className="sr-only">
          submit
        </button>
      </form>
    </div>
  )
}
