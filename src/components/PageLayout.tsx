import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, matchPath, useLocation } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'
import Button from './Button'
import type { ViewerMotion } from './DeepZoomViewer'

type PageLayoutProps = {
  children: ReactNode
  items: ArchiveItem[] | null
  viewerMotion: { itemId: string; motion: ViewerMotion } | null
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

function PageLayout({ children, items, viewerMotion }: PageLayoutProps) {
  const [initialTheme] = useState(readTheme)
  const [theme, setTheme] = useState<Theme>(initialTheme.theme)
  const [themeError, setThemeError] = useState(initialTheme.error)
  const [menuOpen, setMenuOpen] = useState(false)
  const [viewerBarsHovered, setViewerBarsHovered] = useState(false)
  const frameRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const itemRoute = matchPath('/spreads/:id', pathname)
  const browseRoute = pathname === '/spreads'
  const uploadRoute = pathname === '/upload'
  const item = itemRoute && items?.find((entry) => entry.id === itemRoute.params.id)
  const motion = item && viewerMotion?.itemId === item.id ? viewerMotion.motion : null
  const viewerZoomed = motion?.zoomed ?? false
  const viewerStyle: (CSSProperties & {
    '--viewer-top-inset'?: string
    '--viewer-bottom-inset'?: string
    '--viewer-footer-height'?: string
  }) = motion ? {
    '--viewer-top-inset': `${motion.topInset}px`,
    '--viewer-bottom-inset': `${motion.bottomInset}px`,
    '--viewer-footer-height': `${motion.footerHeight}px`,
  } : {}
  const pageName =
    browseRoute
      ? ''
      : itemRoute
        ? item?.title ?? (items ? 'Page not found' : '')
        : uploadRoute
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

  useEffect(() => {
    if (!viewerZoomed) {
      return
    }

    function handlePointerMove(event: PointerEvent) {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') {
        return
      }
      const headerHeight = headerRef.current?.offsetHeight ?? 0
      const footerHeight =
        frameRef.current?.querySelector<HTMLElement>('.viewer-page .viewer-details')?.offsetHeight ?? 0
      setViewerBarsHovered(
        event.clientY <= headerHeight ||
          event.clientY >= window.innerHeight - footerHeight,
      )
    }

    function handlePointerOut(event: PointerEvent) {
      if (event.relatedTarget === null) {
        setViewerBarsHovered(false)
      }
    }

    window.addEventListener('pointermove', handlePointerMove)
    document.addEventListener('pointerout', handlePointerOut)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      document.removeEventListener('pointerout', handlePointerOut)
      setViewerBarsHovered(false)
    }
  }, [viewerZoomed])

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
    <div
      className={`site-frame${item ? ' site-frame--viewer' : ''}${menuOpen ? ' site-frame--menu-open' : ''}${viewerZoomed ? ' site-frame--viewer-zoomed site-frame--viewer-bars-hidden' : ''}${viewerZoomed && viewerBarsHovered ? ' site-frame--viewer-bars-hovered' : ''}`}
      ref={frameRef}
      style={viewerStyle}
    >
      <header className="site-header" ref={headerRef}>
        <div className={`site-header__inner${itemRoute || browseRoute || uploadRoute ? ' site-header__inner--item' : ''}`}>
          {(itemRoute || browseRoute || uploadRoute) && (
            <span className="button button--quiet site-header__item-title">
              {uploadRoute ? '/upload' : browseRoute ? '/spreads' : (
                <>
                  <Link className="site-header__item-prefix" to="/spreads">/spreads</Link>
                  {`/${pageName.trim().toLowerCase().replace(/\s+/g, '-')}`}
                </>
              )}
            </span>
          )}
          <Link className="site-name" to="/spreads">
            {pageName && !itemRoute && !uploadRoute ? (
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
                  to="/upload"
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
