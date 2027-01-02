import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import UploadKeys from '@/components/settings/UploadKeys';

/** Opens in a new tab, so an upload key that was just made stays on screen. */
export const SetupGuide = () => <a href="https://github.com/Tamriel-Toolkit/ESO-Trade-Project/blob/main/docs/USER_CROWDSOURCING_GUIDE.md"
  target="_blank" rel="noopener noreferrer">Setup guide<span className="sr-only"> (opens in a new tab)</span></a>;

/** How characters get here, for someone who has none yet. Looks again when they come back from the game. */
export default function AddCharacters({ onReturn }) {
  useEffect(() => {
    window.addEventListener('focus', onReturn);
    return () => window.removeEventListener('focus', onReturn);
  }, [onReturn]);

  return <section className="add-characters" aria-labelledby="add-characters-title">
    <h2 id="add-characters-title">Add your characters</h2>
    <p>They come from the game, with the gear they wear. Only you can see them.</p>
    <ol className="steps">
      <li><h3>Install the addon</h3><p>Copy ESOTrade into your AddOns folder and turn it on. It works on PC and Mac. <SetupGuide /></p></li>
      <li><h3>Make an upload key</h3><div><UploadKeys plain /></div></li>
      <li><h3>Start the uploader</h3><p>Give it your key and leave it running on your PC.</p></li>
      <li><h3>Play a character</h3><p>Then log out or type /reloadui. The game only saves the file then. Come back here and your characters show up.</p></li>
    </ol>
    <p>No addon? You can still <Link to="/builds">pick a build</Link> and shop for every piece.</p>
  </section>;
}
