import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'

function NotFoundPage() {
  const navigate = useNavigate()

  return (
    <section className="not-found">
      <h1 className="visually-hidden">Page not found</h1>
      <Button onClick={() => navigate('/spreads')}>Browse</Button>
    </section>
  )
}

export default NotFoundPage
