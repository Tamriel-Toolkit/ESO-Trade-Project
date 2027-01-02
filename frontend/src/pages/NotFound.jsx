import { Link } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useTitle } from '../hooks/useTitle';
import Missing from '../components/Missing';

export default function NotFound() {
  useTitle('Page not found');
  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container">
      <Missing title="Page not found" text={<>Search for an item, or see <Link to="/builds">builds</Link> and <Link to="/marketplace">prices</Link>.</>} />
    </main>
  </div>;
}
