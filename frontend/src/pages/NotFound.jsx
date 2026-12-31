import { Link } from 'react-router-dom';
import Navbar from '../components/ui/navbar';

export default function NotFound() {
  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container text-page">
      <h1>Page not found</h1>
      <p><Link to="/marketplace">Search listings</Link> or <Link to="/">go to the home page</Link>.</p>
    </main>
  </div>;
}
