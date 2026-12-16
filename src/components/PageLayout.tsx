import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'

type PageLayoutProps = {
  children: ReactNode
}

function PageLayout({ children }: PageLayoutProps) {
  return (
    <div className="site-frame">
      <header className="site-header">
        <div className="site-header__inner">
          <Link className="site-name" to="/">
            Retrospreads
          </Link>
          <nav aria-label="Main navigation" className="site-nav">
            <NavLink
              className={({ isActive }) =>
                isActive ? 'site-nav__link is-active' : 'site-nav__link'
              }
              end
              to="/"
            >
              Explorer
            </NavLink>
            <NavLink
              className={({ isActive }) =>
                isActive ? 'site-nav__link is-active' : 'site-nav__link'
              }
              to="/onboard"
            >
              Onboarder
            </NavLink>
            <NavLink
              className={({ isActive }) =>
                isActive ? 'site-nav__link is-active' : 'site-nav__link'
              }
              to="/about"
            >
              About
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="page-main">{children}</main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <span>© {new Date().getFullYear()} Retrospreads</span>
        </div>
      </footer>
    </div>
  )
}

export default PageLayout
