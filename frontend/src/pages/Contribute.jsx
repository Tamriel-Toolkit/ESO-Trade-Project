import { Link } from 'react-router-dom';
import Navbar from '../components/ui/navbar';

export default function Contribute() {
  return <div className="exchange-page"><Navbar />
    <main className="exchange-container text-page">
      <h1>Share listings</h1>
      <p>The ESOTrade addon saves the listings you see at a guild trader. They then show up here for everyone. It works on PC/Mac North America.</p>
      <ol>
        <li>Install and enable the ESOTrade addon.</li>
        <li>Search or browse any guild trader in game.</li>
        <li>Type /reloadui or log out, so the game saves the file.</li>
        <li>Keep the uploader running on your PC. It sends the file for you.</li>
      </ol>
      <p>You don’t need the addon to <Link to="/marketplace">search listings</Link>.</p>
      <p><a href="https://github.com/Tamriel-Toolkit/ESO-Trade-Project/blob/main/docs/USER_CROWDSOURCING_GUIDE.md">Setup guide</a></p>
    </main>
  </div>;
}
