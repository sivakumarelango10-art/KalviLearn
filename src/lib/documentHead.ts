import { buildHead } from '@/config/seo'

interface RouterLike {
  state: RouterState
  subscribe: (listener: (state: RouterState) => void) => () => void
}
interface RouterState {
  location: { pathname: string }
  matches: Array<{ route: { path?: string } }>
}

function applyHead({ location, matches }: RouterState): void {
  const notFound = matches[matches.length - 1]?.route.path === '*'
  document.head.querySelectorAll('[data-seo]').forEach((element) => element.remove())
  for (const { tag, attrs, text } of buildHead(location.pathname, { notFound })) {
    const element = document.createElement(tag)
    element.setAttribute('data-seo', '')
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value)
    if (text) element.textContent = text
    document.head.appendChild(element)
  }
}

/** Updates the head on every path change. Pages that set their own document.title do so afterwards and still win. */
export function syncDocumentHead(router: RouterLike): void {
  let currentPath = router.state.location.pathname
  applyHead(router.state)
  router.subscribe((state) => {
    if (state.location.pathname === currentPath) return
    currentPath = state.location.pathname
    applyHead(state)
  })
}
