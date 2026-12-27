import { SmilePlus } from 'lucide-react';
import { leadingEmoji, Sym } from './icons';

/** Symbol wählen: eine Reihe Linien-Symbole, am Ende ein Feld für ein eigenes Emoji */
export function IconPicker({ value, options, onChange }: { value: string; options: string[]; onChange: (icon: string) => void }) {
  const list = !value || options.includes(value) ? options : [value, ...options];
  return (
    <div className="icon-picks" role="radiogroup" aria-label="Symbol">
      {list.map((x) => (
        <button key={x} type="button" role="radio" aria-checked={value === x} className={value === x ? 'selected' : ''} onClick={() => onChange(x)} aria-label={`Symbol ${x}`}><Sym emoji={x} size={22} /></button>
      ))}
      <label className="icon-own">
        <SmilePlus size={22} strokeWidth={1.7} aria-hidden="true" />
        <input value="" onChange={(e) => leadingEmoji(e.target.value) && onChange(leadingEmoji(e.target.value))} aria-label="Eigenes Emoji eingeben" />
      </label>
    </div>
  );
}
