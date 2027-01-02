import { Link } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useTitle } from '../hooks/useTitle';

const STEPS = [
  ['Install the addon', <>Copy the ESOTrade addon into your AddOns folder and turn it on. <a href="https://github.com/Tamriel-Toolkit/ESO-Trade-Project/blob/main/docs/USER_CROWDSOURCING_GUIDE.md">Setup guide</a></>],
  ['Visit guild traders', 'Search or browse any guild trader. The addon saves the listings you see.'],
  ['Save the file', 'Type /reloadui or log out. The game only writes the file then.'],
  ['Send it', 'Make an upload key in Settings and keep the uploader running on your PC.'],
];

export default function Contribute() {
  useTitle('Share listings');
  return <div className="exchange-page"><Navbar />
    <main className="exchange-container text-page share-page">
      <h1>Share listings</h1>
      <p>Every price here comes from a player who visited a guild trader. It works on PC/Mac North America.</p>
      <div className="share-columns">
        <ol>{STEPS.map(([title, text]) => <li key={title}><h2>{title}</h2><p>{text}</p></li>)}</ol>
        <aside aria-labelledby="share-sent"><h2 id="share-sent">What gets sent</h2>
          <dl>
            <dt>Trader listings</dt><dd>Item, price, guild and place. Everyone can see them.</dd>
            <dt>Your characters</dt><dd>Gear and trait research. Only you can see them.</dd>
          </dl>
          <p>You don’t need the addon to <Link to="/marketplace">search prices</Link>.</p></aside>
      </div>
    </main>
  </div>;
}
