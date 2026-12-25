import { useCallback } from 'react';
import { useStore } from '../store';
import type { Collection, Data, ID } from '../types';
import { undoChange, without } from '../lib/undo';
import { useToast } from './toast';

/** So lange lässt sich Löschen widerrufen */
const UNDO_MS = 7000;

/** Führt eine Änderung sofort aus und bietet unten „Widerrufen“ an – statt vorher zu fragen. */
export function useUndoable() {
  const { mutate } = useStore();
  const { show } = useToast();
  return useCallback((message: string, change: (d: Data) => Data) => {
    let before: Data | null = null;
    let after: Data | null = null;
    mutate((d) => {
      before = d;
      after = change(d);
      return after;
    });
    show(message, { label: 'Widerrufen', run: () => mutate((now) => (before && after ? undoChange(before, after, now) : now)) }, UNDO_MS);
  }, [mutate, show]);
}

/** Löscht einen Eintrag sofort; `name` steht im Hinweis („Album“ → „Album gelöscht“) */
export function useDelete() {
  const undoable = useUndoable();
  return useCallback((collection: Collection, id: ID, name: string) => undoable(`${name} gelöscht`, (d) => without(d, collection, id)), [undoable]);
}
