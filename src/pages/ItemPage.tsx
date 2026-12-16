import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import NotFoundPage from './NotFoundPage'
import { items } from '../data/items'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

function ItemPage() {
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
