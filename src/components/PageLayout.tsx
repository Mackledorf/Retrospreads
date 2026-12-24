import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, useLocation, useMatch } from 'react-router-dom'
import { findItemByRoute } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMotion } from './DeepZoomViewer'

type PageLayoutProps = {
  children: ReactNode
  items: ArchiveItem[] | null
  viewerMotion: { itemId: string; motion: ViewerMotion } | null
  mobileViewerFullscreen: boolean
  deleteMode: boolean
  editMode: boolean
  mapMode: boolean
  sourceMode: boolean
  deleteDisabled: boolean
  onToggleDelete: () => void
  onToggleEdit: () => void
  onToggleMap: () => void
  onToggleSource: () => void
}

function PageLayout({ children, items, viewerMotion, mobileViewerFullscreen, deleteMode, editMode, mapMode, sourceMode, deleteDisabled, onToggleDelete, onToggleEdit, onToggleMap, onToggleSource }: PageLayoutProps) {
  const [viewerBarsHovered, setViewerBarsHovered] = useState(false)
  const frameRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const itemRoute = useMatch('/spreads/:id')
  const browseRoute = pathname === '/spreads'
  const uploadRoute = pathname === '/upload'
  const item = itemRoute && items && findItemByRoute(items, itemRoute.params.id)
  const motion = item && viewerMotion?.itemId === (item.source?.id ?? item.id) ? viewerMotion.motion : null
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
        ? item?.topic ?? (items ? 'Page not found' : '')
        : uploadRoute
          ? 'Upload'
          : 'Page not found'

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

  return (
    <div
      className={`site-frame${item ? ' site-frame--viewer' : ''}${viewerZoomed ? ' site-frame--viewer-zoomed site-frame--viewer-bars-hidden' : ''}${viewerZoomed && viewerBarsHovered ? ' site-frame--viewer-bars-hovered' : ''}${mobileViewerFullscreen && item ? ' site-frame--viewer-fullscreen' : ''}`}
      ref={frameRef}
      style={viewerStyle}
    >
      <header className="site-header" ref={headerRef}>
        <div className={`site-header__inner${itemRoute || browseRoute || uploadRoute ? ' site-header__inner--item' : ''}`}>
          {(itemRoute || browseRoute || uploadRoute) && (
            uploadRoute ? (
              <div className="site-header__upload-title">
                <span className="button button--quiet site-header__item-title">/upload</span>
                {import.meta.env.DEV && (
                  <button
                    aria-pressed={mapMode}
                    className={`button button--quiet site-header__map${mapMode ? ' site-header__map--active' : ''}`}
                    disabled={deleteDisabled}
                    onClick={onToggleMap}
                    type="button"
                  >
                    map
                  </button>
                )}
              </div>
            ) : (
              <span className="button button--quiet site-header__item-title">
                {browseRoute ? '/spreads' : (
                  <>
                    <Link className="site-header__item-prefix" to="/spreads">/spreads</Link>
                    {`/${pageName.trim().toLowerCase().replace(/\s+/g, '-')}`}
                  </>
                )}
              </span>
            )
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
          <div className="site-header__actions">
            {import.meta.env.DEV && uploadRoute && (
              <button
                aria-pressed={sourceMode}
                className="button button--quiet site-header__source"
                disabled={deleteDisabled || mapMode}
                onClick={onToggleSource}
                type="button"
              >
                source
              </button>
            )}
            {import.meta.env.DEV && uploadRoute && (
              <button
                aria-pressed={editMode}
                className="button button--quiet site-header__edit"
                disabled={deleteDisabled || mapMode}
                onClick={onToggleEdit}
                type="button"
              >
                edit
              </button>
            )}
            {import.meta.env.DEV && uploadRoute && (
              <button
                aria-pressed={deleteMode}
                className={`button button--quiet site-header__delete${deleteMode ? ' site-header__delete--active' : ''}`}
                disabled={deleteDisabled || mapMode}
                onClick={onToggleDelete}
                type="button"
              >
                delete
              </button>
            )}
            {import.meta.env.DEV && !uploadRoute && (
              <Link className="button button--quiet site-header__upload" to="/upload">
                upload
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="page-main">
        {children}
      </main>
    </div>
  )
}

export default PageLayout
