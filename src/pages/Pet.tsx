import { Meter, PageHeader } from '../components/ui';
import { usePet, useSecond } from '../components/pet';
import { petAge, petFrame, petFullness, petLine, petMood, PET_MOODS } from '../lib/pet';

const HELP: [string, string][] = [
  ['Bis 3 Stunden', 'gut gelaunt'],
  ['Bis 8 Stunden', 'ganz normal'],
  ['Bis 16 Stunden', 'hungrig, danach traurig'],
  ['Nach 24 Stunden', 'krank, Füttern hilft'],
  ['Nach 48 Stunden', 'tot, dann schlüpft ein neues Ei'],
  ['Von 23 bis 6 Uhr', 'schläft Knubbel'],
];

/** Knubbel, das Tamagotchi, derselbe wie im Haustier-Widget */
export function Pet() {
  const { pet, feed, hatch } = usePet();
  const now = useSecond();
  if (!pet) return <PageHeader title="Knubbel" />;

  const mood = petMood(pet, now);
  const t = now.getTime();
  const dead = mood === 'tot';
  return (
    <>
      <PageHeader title="Knubbel" headline={petLine(pet, now)} />
      <div className={`pet ${mood}`} role="img" aria-label={PET_MOODS[mood].text}>
        <span style={{ fontFamily: PET_MOODS[mood].font }} aria-hidden="true">{petFrame(now)}</span>
      </div>
      {dead
        ? <button type="button" className="primary wide" onClick={hatch}>Neues Ei schlüpfen lassen</button>
        : <button type="button" className="primary wide" onClick={feed}>Füttern</button>}
      <ul className="meters">
        {!dead && <Meter name="Satt" text={`${Math.round(petFullness(pet, t) * 100)} %`} share={petFullness(pet, t)} />}
      </ul>
      <div className="stats four">
        <div className="stat"><span className="stat-label">{dead ? 'Wurde' : 'Alter'}</span><span className="stat-value">{petAge(pet, t)}</span></div>
        <div className="stat"><span className="stat-label">Mahlzeiten</span><span className="stat-value">{pet.meals}</span></div>
      </div>
      <details className="panel">
        <summary>So geht es Knubbel</summary>
        <ul className="list">{HELP.map(([when, what]) => <li key={when}><span className="grow">{when}</span><span className="value">{what}</span></li>)}</ul>
        <p className="note">Gezählt wird ab der letzten Mahlzeit. Als Widget lebt Knubbel auch auf dem Sperrbildschirm.</p>
      </details>
    </>
  );
}
