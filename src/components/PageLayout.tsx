import type { ReactNode } from 'react'
import { Link, matchPath, useLocation } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'

type PageLayoutProps = {
  children: ReactNode
  items: ArchiveItem[] | null
}

function PageLayout({ children, items }: PageLayoutProps) {
  const { pathname } = useLocation()
  const itemRoute = matchPath('/items/:id', pathname)
  const item = itemRoute && items?.find((entry) => entry.id === itemRoute.params.id)
  const pageName =
    pathname === '/'
      ? ''
      : itemRoute
        ? item?.title ?? (items ? 'Page not found' : '')
        : pathname === '/onboard'
          ? 'Upload'
          : 'Page not found'

  return (
    <div className="site-frame">
      <header className="site-header">
        <div className="site-header__inner">
          <Link className="site-name" to="/">
            {pageName ? (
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
          <Link className="button button--quiet site-upload" to="/onboard">
            Upload
          </Link>
        </div>
      </header>
      <main className="page-main">{children}</main>
    </div>
  )
}

export default PageLayout
