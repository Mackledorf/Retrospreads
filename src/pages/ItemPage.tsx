import { useParams } from 'react-router-dom'
import NotFoundPage from './NotFoundPage'
import { items } from '../data/items'

function ItemPage() {
  const { id } = useParams()
  const item = items.find((archiveItem) => archiveItem.id === id)

  if (!item) {
    return <NotFoundPage />
  }

  return (
    <article className="detail-layout">
      <img
        alt={item.title}
        className="detail-image"
        src={item.imagePath}
      />
      <div className="detail-copy">
        <h1 id="item-title">{item.title}</h1>
        <dl aria-labelledby="item-title" className="metadata-list">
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
      </div>
    </article>
  )
}

export default ItemPage
