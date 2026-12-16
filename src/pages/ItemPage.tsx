import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'
import NotFoundPage from './NotFoundPage'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

type ItemPageProps = {
  items: ArchiveItem[]
}

function ItemPage({ items }: ItemPageProps) {
  const { id } = useParams()
  const item = items.find((archiveItem) => archiveItem.id === id)

  if (!item) {
    return <NotFoundPage />
  }

  return (
    <section className="viewer-page">
      <Link className="button button--quiet viewer-back" to="/">
        Back to Explorer
      </Link>
      <div className="viewer-layout">
        <Suspense
          fallback={
            <div className="viewer-canvas viewer-canvas--loading" role="status">
              Loading scan
            </div>
          }
        >
          <DeepZoomViewer
            imagePath={item.imagePath}
            tileSource={item.tileSource}
            tileConfig={item.tileConfig}
            title={item.title}
          />
        </Suspense>
        <aside aria-labelledby="viewer-title" className="viewer-details">
          <h1 id="viewer-title">{item.title}</h1>
          <dl className="viewer-metadata">
            <div>
              <dt>Date</dt>
              <dd>
                <time dateTime={item.date}>{item.date}</time>
              </dd>
            </div>
            <div>
              <dt>Description</dt>
              <dd>{item.description}</dd>
            </div>
            {item.widthInches !== undefined &&
              item.heightInches !== undefined && (
                <div>
                  <dt>Size</dt>
                  <dd>
                    {item.widthInches.toFixed(2)} ×{' '}
                    {item.heightInches.toFixed(2)} in
                  </dd>
                </div>
              )}
            <div>
              <dt>Tags</dt>
              <dd>
                <ul className="tag-list">
                  {item.tags.map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </section>
  )
}

export default ItemPage
