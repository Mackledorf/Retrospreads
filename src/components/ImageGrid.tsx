import { Link } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'
import Card from './Card'

type ImageGridProps = {
  items: ArchiveItem[]
}

function ImageGrid({ items }: ImageGridProps) {
  return (
    <div className="image-grid">
      {items.map((item) => (
        <Card key={item.id}>
          <Link className="scan-card__link" to={`/items/${item.id}`}>
            <img
              alt={item.title}
              className="scan-card__image"
              loading="lazy"
              src={item.imagePath}
            />
            <div className="scan-card__body">
              <h2 className="scan-card__title">{item.title}</h2>
              <time className="scan-card__date" dateTime={item.date}>
                {item.date}
              </time>
            </div>
          </Link>
        </Card>
      ))}
    </div>
  )
}

export default ImageGrid
