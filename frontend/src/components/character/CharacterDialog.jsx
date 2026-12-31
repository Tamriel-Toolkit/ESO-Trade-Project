import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { fetchCharacterProfile } from "@/api/api";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { countSets, gearTrait } from "@/lib/gear";
import { characterFacts } from "@/lib/characters";
import { GearList } from "./GearList";

export function CharacterDialog({ id, onClose }) {
  const dialog = useDialogFocus(true, onClose);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    fetchCharacterProfile(id).then(result => {
      if (!active) return;
      if (result?.success) setProfile(result);
      else setError(result?.error || "Check your connection and try again.");
    });
    return () => { active = false; };
  }, [id, attempt]);

  const slots = profile?.slots || [];
  const worn = slots.filter(slot => slot.item);
  const sets = countSets(slots);
  const traits = {};
  for (const { item } of worn) {
    const trait = gearTrait(item);
    if (trait) traits[trait] = (traits[trait] || 0) + 1;
  }

  return <div className="exchange-modal-backdrop">
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={profile ? `${profile.character.name}, gear` : "Character gear"} className="exchange-modal character-dialog">
      <div className="exchange-modal-heading">
        <div><h2>{profile?.character.name || "Character"}</h2>
          {profile && <p>{characterFacts(profile.character).join(", ")}</p>}</div>
        <button type="button" className="exchange-close" aria-label="Close gear" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="character-body">
        {error ? <div role="alert" className="market-message"><h2>Couldn’t load this character</h2><p>{error}</p>
          <button type="button" className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
          : !profile ? <p role="status">Loading gear…</p>
            : !worn.length ? <div className="market-message"><h2>No gear yet</h2><p>Log in to this character in game with the ESOTrade addon on, then sync.</p></div>
              : <>
                <GearList slots={slots} label="Gear" />
                {sets.length > 0 && <table className="character-sets">
                  <caption>Set pieces</caption>
                  <thead><tr><th scope="col">Set</th><th scope="col">Front bar</th><th scope="col">Back bar</th></tr></thead>
                  <tbody>{sets.map(set => <tr key={set.name}><th scope="row">{set.name}</th><td>{set.front}</td><td>{set.back}</td></tr>)}</tbody>
                </table>}
                {Object.keys(traits).length > 0 && <p className="character-traits"><strong>Traits:</strong> {Object.entries(traits)
                  .sort((a, b) => b[1] - a[1]).map(([name, count]) => `${count} ${name}`).join(", ")}</p>}
              </>}
      </div>
    </div>
  </div>;
}
