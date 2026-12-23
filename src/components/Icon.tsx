import type { ReactNode } from 'react'

export type IconName =
  | 'gallery'
  | 'list'
  | 'columns-1'
  | 'columns-2'
  | 'columns-3'
  | 'columns-4'
  | 'columns-6'
  | 'columns-8'
  | 'rows-small'
  | 'rows-medium'
  | 'rows-large'
  | 'rows-larger'
  | 'zoom-in'
  | 'zoom-out'
  | 'reset'
  | 'sun'
  | 'moon'
  | 'menu'
  | 'upload'
  | 'rotate-clockwise'
  | 'rotate-counterclockwise'
  | 'fullscreen'
  | 'fullscreen-exit'

const iconContent: Record<IconName, ReactNode> = {
  gallery: (
    <>
      <rect x="1" y="1" width="6" height="6" />
      <rect x="9" y="1" width="6" height="6" />
      <rect x="1" y="9" width="6" height="6" />
      <rect x="9" y="9" width="6" height="6" />
    </>
  ),
  list: (
    <>
      <path d="M1 3h2M6 3h9M1 8h2M6 8h9M1 13h2M6 13h9" />
    </>
  ),
  'columns-1': <rect x="1" y="2" width="14" height="12" />,
  'columns-2': (
    <>
      <rect x="1" y="2" width="14" height="12" />
      <path d="M8 2v12" />
    </>
  ),
  'columns-3': (
    <>
      <rect x="1" y="2" width="14" height="12" />
      <path d="M5.67 2v12M10.33 2v12" />
    </>
  ),
  'columns-4': (
    <>
      <rect x="1" y="2" width="14" height="12" />
      <path d="M4.5 2v12M8 2v12M11.5 2v12" />
    </>
  ),
  'columns-6': (
    <>
      <rect x="1" y="2" width="14" height="12" />
      <path d="M3.33 2v12M5.67 2v12M8 2v12M10.33 2v12M12.67 2v12" style={{ strokeWidth: 'var(--line-width)' }} />
    </>
  ),
  'columns-8': (
    <>
      <rect x="1" y="2" width="14" height="12" />
      <path d="M2.75 2v12M4.5 2v12M6.25 2v12M8 2v12M9.75 2v12M11.5 2v12M13.25 2v12" style={{ strokeWidth: 'var(--line-width)' }} />
    </>
  ),
  'rows-small': (
    <>
      <path d="M1 2h14M1 6h14M1 10h14M1 14h14" />
    </>
  ),
  'rows-medium': (
    <>
      <path d="M1 3h14M1 8h14M1 13h14" />
    </>
  ),
  'rows-large': (
    <>
      <path d="M1 5h14M1 11h14" />
    </>
  ),
  'rows-larger': <path d="M1 8h14" />,
  'zoom-in': <path d="M8 2v12M2 8h12" />,
  'zoom-out': <path d="M2 8h12" />,
  reset: <path d="M2 6a6 6 0 1 1 1 6M2 2v4h4" />,
  sun: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1v1M8 14v1M1 8h1M14 8h1M3 3l.7.7M12.3 12.3l.7.7M13 3l-.7.7M3.7 12.3l-.7.7" />
    </>
  ),
  moon: <path d="M13.5 10.1A6 6 0 0 1 5.9 2.5a6 6 0 1 0 7.6 7.6Z" />,
  menu: <path d="M1 4h14M1 8h14M1 12h14" />,
  upload: <path d="M8 11V1M4 5l4-4 4 4M2 11v4h12v-4" />,
  'rotate-clockwise': <path d="M13 6a5.5 5.5 0 1 0 .1 4M13 2v4H9" />,
  'rotate-counterclockwise': <path d="M3 6a5.5 5.5 0 1 1-.1 4M3 2v4h4" />,
  fullscreen: <path d="M1 6V1h5M10 1h5v5M15 10v5h-5M6 15H1v-5" />,
  'fullscreen-exit': <path d="M6 1v5H1M10 15v-5h5M10 1v5h5M6 15v-5H1" />,
}

function Icon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      fill="none"
      focusable="false"
      stroke="currentColor"
      viewBox="0 0 16 16"
    >
      {iconContent[name]}
    </svg>
  )
}

export default Icon
