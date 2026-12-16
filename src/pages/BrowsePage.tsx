import ImageGrid from '../components/ImageGrid'
import { items } from '../data/items'

function BrowsePage() {
  return (
    <>
      <section className="page-heading">
        <h1>Browse</h1>
      </section>
      <ImageGrid items={items} />
    </>
  )
}

export default BrowsePage
