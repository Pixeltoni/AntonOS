import { useRef, useState, type CSSProperties } from 'react';
import { Camera, LoaderCircle } from 'lucide-react';
import { useStore } from '../store';
import { extras, isNativeApp } from '../lib/native';
import { boughtItems, parseReceipt, receiptCategory, type Receipt } from '../lib/receipt';
import { today } from '../lib/dates';
import { formatMoney } from '../lib/life';
import { useToast } from './toast';
import { Sheet } from './sheet';
import { CheckCircle, NameField, Toggle } from './ui';
import { resizeImage } from './widgets';
import { warrantyEnd } from '../lib/belongings';
import { AmountField, CategorySelect } from '../pages/Finance';

/** Bild verkleinern (lange Seite höchstens 2000 px) und als Base64-JPEG liefern */
export async function toBase64(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Kassenzettel fotografieren: Betrag, Geschäft und Datum erkennen, Einkaufsliste abhaken */
export function ReceiptButton() {
  const { data, add, update } = useStore();
  const { show } = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<(Receipt & { amount: string; category: string; check: string[]; warranty: boolean; product: string }) | null>(null);
  // Das Foto bleibt hier, falls der Beleg als Garantie gespeichert wird
  const photo = useRef<File | null>(null);
  if (!isNativeApp()) return null;

  const read = async (f: File) => {
    setBusy(true);
    try {
      const image = await toBase64(f);
      const { lines } = await extras((p) => p.recognizeText({ image }), { lines: [] as string[] });
      if (lines.length === 0) return show('Auf dem Foto war kein Text zu erkennen. Probier es mit mehr Licht.');
      const r = parseReceipt(lines);
      photo.current = f;
      setDraft({ ...r, amount: r.total ? r.total.toFixed(2).replace('.', ',') : '', category: receiptCategory(r.store), check: boughtItems(r, data.shopping).map((s) => s.id), warranty: false, product: '' });
    } catch {
      show('Das Foto ließ sich nicht lesen.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const amount = Number(draft.amount.replace(/\./g, '').replace(',', '.'));
    if (!(amount > 0)) return;
    const date = draft.date ?? today();
    add('transactions', { type: 'Ausgabe', description: draft.store || 'Einkauf', amount, category: draft.category, account: 'Girokonto', date });
    draft.check.forEach((id) => update('shopping', id, { done: true }));
    const keep = draft.warranty && draft.product.trim();
    if (keep) {
      const image = photo.current ? await resizeImage(photo.current, 1400).catch(() => '') : '';
      add('warranties', { title: draft.product.trim(), store: draft.store, bought: date, months: 24, until: warrantyEnd(date, 24), price: amount, photo: image, note: '' });
    }
    show([`${formatMoney(amount)} eingetragen`, draft.check.length ? `${draft.check.length} abgehakt` : '', keep ? 'Garantie gemerkt' : ''].filter(Boolean).join(', '));
    photo.current = null;
    setDraft(null);
  };

  const open = data.shopping.filter((s) => !s.done);
  const value = draft ? Number(draft.amount.replace(/\./g, '').replace(',', '.')) : 0;

  return (
    <>
      <button type="button" className="round" onClick={() => file.current?.click()} disabled={busy} aria-label={busy ? 'Kassenzettel wird gelesen' : 'Kassenzettel fotografieren'}>
        {busy ? <LoaderCircle size={21} className="spin" aria-hidden="true" /> : <Camera size={21} aria-hidden="true" />}
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
          e.target.value = '';
        }}
      />
      {draft && (
        <Sheet title="Kassenzettel" submitLabel="Ausgabe eintragen" onClose={() => setDraft(null)} onSubmit={() => void save()} submitDisabled={!(value > 0) || (draft.warranty && !draft.product.trim())}>
          <AmountField label="Betrag in Euro" value={draft.amount} onChange={(amount) => setDraft({ ...draft, amount })} />
          <NameField label="Geschäft" placeholder="Wo warst du?" value={draft.store} onChange={(store) => setDraft({ ...draft, store })} />
          <label>Tag<input type="date" value={draft.date ?? today()} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></label>
          <CategorySelect value={draft.category} onChange={(category) => setDraft({ ...draft, category })} />
          {draft.items.length > 0 && <p className="note">Erkannt: {draft.items.slice(0, 8).join(', ')}{draft.items.length > 8 ? ' …' : ''}</p>}
          <Toggle title="Garantie merken" text="Zwei Jahre, mit dem Foto vom Beleg." on={draft.warranty} onChange={(warranty) => setDraft({ ...draft, warranty })} />
          {draft.warranty && <label>Was ist es?<input value={draft.product} onChange={(e) => setDraft({ ...draft, product: e.target.value })} placeholder="Kopfhörer" autoFocus /></label>}
          {open.length > 0 && (
            <section>
              <h3>Von der Einkaufsliste abhaken</h3>
              <ul className="list" style={{ ['--inset']: '42px' } as CSSProperties}>
                {open.map((s) => {
                  const on = draft.check.includes(s.id);
                  return (
                    <li key={s.id}>
                      <CheckCircle on={on} label={s.name} onClick={() => setDraft({ ...draft, check: on ? draft.check.filter((x) => x !== s.id) : [...draft.check, s.id] })} />
                      <span className="grow">{s.name}</span>{s.amount && <span className="value">{s.amount}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </Sheet>
      )}
    </>
  );
}
