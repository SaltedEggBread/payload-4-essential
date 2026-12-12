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
 * types, so opening a search link (or going back to one) keeps its query. Each visit's first change
 * pushes a history entry and later ones replace it, so back skips typing pauses and returns to the
 * opened search (see GLOSSARY.md).
 */
export const Search: React.FC = () => {
  const router = useRouter()
  const query = useSearchParams().get('q') ?? ''
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The last query this box navigated to, so its own navigations don't overwrite what the
  // visitor has typed since
  const lastNavigatedQuery = useRef(query)
  // Whether this visit has pushed its history entry yet; later changes replace that entry
  const pushedThisVisit = useRef(false)

  // The visitor arrived on this query without typing here: show it, and start a new visit so the
  // next change pushes rather than overwriting this entry
  const openSearch = (opened: string) => {
    lastNavigatedQuery.current = opened
    pushedThisVisit.current = false
    clearTimeout(timer.current)
    if (inputRef.current) inputRef.current.value = opened
  }

  // A link changed `?q=`
  useEffect(() => {
    if (query !== lastNavigatedQuery.current) openSearch(query)
  }, [query])

  // Back/forward, caught here as well because it can land on the query the box last navigated to,
  // which leaves `query` unchanged (typing back to the opened search leaves such an entry)
  useEffect(() => {
    const onPopState = () => openSearch(new URLSearchParams(window.location.search).get('q') ?? '')
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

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
              if (pushedThisVisit.current) {
                router.replace(searchURL(value))
              } else {
                pushedThisVisit.current = true
                router.push(searchURL(value))
              }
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
