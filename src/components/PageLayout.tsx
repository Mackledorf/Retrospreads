import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, matchPath, useLocation } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'
import Button from './Button'

type PageLayoutProps = {
  children: ReactNode
  items: ArchiveItem[] | null
}

type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'retrospreads.theme'

function readTheme(): { theme: Theme; error: string | null } {
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (savedTheme === null || savedTheme === 'light' || savedTheme === 'dark') {
      return { theme: savedTheme ?? 'light', error: null }
    }

    return { theme: 'light', error: 'Saved appearance preference is invalid.' }
  } catch {
    return { theme: 'light', error: 'Appearance preference could not be loaded.' }
  }
}

function PageLayout({ children, items }: PageLayoutProps) {
  const [initialTheme] = useState(readTheme)
  const [theme, setTheme] = useState<Theme>(initialTheme.theme)
  const [themeError, setThemeError] = useState(initialTheme.error)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const itemRoute = matchPath('/items/:id', pathname)
  const browseRoute = pathname === '/'
  const item = itemRoute && items?.find((entry) => entry.id === itemRoute.params.id)
  const pageName =
    pathname === '/'
      ? ''
      : itemRoute
        ? item?.title ?? (items ? 'Page not found' : '')
        : pathname === '/onboard'
          ? 'Upload'
          : 'Page not found'

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (!menuOpen) {
      return
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [menuOpen])

  function toggleTheme() {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
      setThemeError(null)
    } catch {
      setThemeError('Appearance preference could not be saved.')
    }
  }

  return (
    <div className={`site-frame${menuOpen ? ' site-frame--menu-open' : ''}`}>
      <header className="site-header">
        <div className={`site-header__inner${itemRoute || browseRoute ? ' site-header__inner--item' : ''}`}>
          {(itemRoute || browseRoute) && (
            <span className="button button--quiet site-header__item-title">
              {browseRoute ? '/spreads' : (
                <>
                  <span className="site-header__item-prefix">/spreads</span>
                  {`/${pageName.trim().toLowerCase().replace(/\s+/g, '-')}`}
                </>
              )}
            </span>
          )}
          <Link className="site-name" to="/">
            {pageName && !itemRoute ? (
              <>
                <span className="site-name__home">
                  <span>Retrospreads</span>/
                </span>
                <span>{pageName.trim().replace(/\s+/g, '-')}</span>
              </>
            ) : (
              'Retrospreads'
            )}
          </Link>
          <div className={`site-header__actions${menuOpen ? ' site-header__actions--open' : ''}`} ref={menuRef}>
            <Button
              ref={menuButtonRef}
              aria-controls="site-menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              variant="quiet"
            >
              menu
            </Button>
            {menuOpen && (
              <nav aria-label="Site menu" className="site-menu" id="site-menu">
                <Button
                  onClick={toggleTheme}
                  variant="quiet"
                >
                  {theme === 'light' ? 'dark mode' : 'light mode'}
                </Button>
                <Link
                  className="button button--quiet"
                  onClick={() => setMenuOpen(false)}
                  to="/onboard"
                >
                  upload
                </Link>
              </nav>
            )}
          </div>
        </div>
      </header>
      <main className="page-main">
        {themeError && <p role="alert">{themeError}</p>}
        {children}
      </main>
    </div>
  )
}

export default PageLayout
