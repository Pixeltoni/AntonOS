import { Copy } from 'lucide-react';
import { useToast } from './toast';

/** Adresse oder Code zum Kopieren: die ganze Zeile ist der Knopf */
export function CopyLine({ text }: { text: string }) {
  const { show } = useToast();
  return (
    <button type="button" className="copy-line" onClick={() => void (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => show('Kopiert'), () => show(text))}>
      <code>{text}</code><Copy size={18} aria-label="Kopieren" />
    </button>
  );
}
