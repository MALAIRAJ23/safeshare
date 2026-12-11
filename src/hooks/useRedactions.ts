import { useCallback, useReducer, useState } from 'react';
import type { RedactionBox, RedactionMode } from '../types/safeshare';

const MAX_UNDO_STEPS = 100;

export type RedactionPatch = Partial<Pick<RedactionBox, 'x' | 'y' | 'width' | 'height' | 'mode'>>;

export interface RedactionState {
  past: RedactionBox[][];
  present: RedactionBox[];
  future: RedactionBox[][];
  selectedId: string | null;
}

export type RedactionAction =
  | { type: 'ADD_MANY'; boxes: RedactionBox[] }
  | { type: 'UPDATE_BOX'; id: string; patch: RedactionPatch }
  | { type: 'REMOVE_BY_ID'; id: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'CLEAR_ALL' }
  | { type: 'RESET' };

export const INITIAL_REDACTION_STATE: RedactionState = {
  past: [],
  present: [],
  future: [],
  selectedId: null,
};

function createBoxId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function retainValidSelection(selectedId: string | null, boxes: readonly RedactionBox[]): string | null {
  if (!selectedId) {
    return null;
  }
  return boxes.some((box) => box.id === selectedId) ? selectedId : null;
}

export function redactionReducer(state: RedactionState, action: RedactionAction): RedactionState {
  switch (action.type) {
    case 'ADD_MANY':
      if (action.boxes.length === 0) {
        return state;
      }
      return {
        past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), state.present],
        present: [...state.present, ...action.boxes],
        future: [],
        selectedId: state.selectedId,
      };
    case 'UPDATE_BOX': {
      const existing = state.present.find((box) => box.id === action.id);
      if (!existing) {
        if (state.selectedId === action.id) {
          return { ...state, selectedId: null };
        }
        return state;
      }
      if (existing.locked) {
        return state;
      }

      const nextBox: RedactionBox = {
        ...existing,
        ...(action.patch.x !== undefined ? { x: action.patch.x } : {}),
        ...(action.patch.y !== undefined ? { y: action.patch.y } : {}),
        ...(action.patch.width !== undefined ? { width: action.patch.width } : {}),
        ...(action.patch.height !== undefined ? { height: action.patch.height } : {}),
        ...(action.patch.mode !== undefined ? { mode: action.patch.mode } : {}),
      };

      if (
        nextBox.x === existing.x &&
        nextBox.y === existing.y &&
        nextBox.width === existing.width &&
        nextBox.height === existing.height &&
        nextBox.mode === existing.mode
      ) {
        return state;
      }

      return {
        past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), state.present],
        present: state.present.map((box) => (box.id === action.id ? nextBox : box)),
        future: [],
        selectedId: state.selectedId,
      };
    }
    case 'REMOVE_BY_ID': {
      const target = state.present.find((box) => box.id === action.id);
      if (!target || target.locked) {
        return state;
      }
      return {
        past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), state.present],
        present: state.present.filter((box) => box.id !== action.id),
        future: [],
        selectedId: state.selectedId === action.id ? null : state.selectedId,
      };
    }
    case 'SELECT': {
      if (action.id === null) {
        return state.selectedId === null ? state : { ...state, selectedId: null };
      }
      const nextSelected = state.present.some((box) => box.id === action.id) ? action.id : null;
      return nextSelected === state.selectedId ? state : { ...state, selectedId: nextSelected };
    }
    case 'UNDO': {
      if (state.past.length === 0) {
        return state;
      }
      const previous = state.past[state.past.length - 1] ?? [];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, MAX_UNDO_STEPS),
        selectedId: retainValidSelection(state.selectedId, previous),
      };
    }
    case 'REDO': {
      if (state.future.length === 0) {
        return state;
      }
      const next = state.future[0] ?? [];
      return {
        past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), state.present],
        present: next,
        future: state.future.slice(1),
        selectedId: retainValidSelection(state.selectedId, next),
      };
    }
    case 'CLEAR_ALL':
      if (state.present.length === 0) {
        return state;
      }
      return {
        past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), state.present],
        present: [],
        future: [],
        selectedId: null,
      };
    case 'RESET':
      if (
        state.present.length === 0 &&
        state.past.length === 0 &&
        state.future.length === 0 &&
        state.selectedId === null
      ) {
        return state;
      }
      return INITIAL_REDACTION_STATE;
  }
}

export function useRedactions() {
  const [state, dispatch] = useReducer(redactionReducer, INITIAL_REDACTION_STATE);
  const [mode, setMode] = useState<RedactionMode>('solid');

  const addRedaction = useCallback(
    (rect: Omit<RedactionBox, 'id' | 'mode'>) => {
      dispatch({
        type: 'ADD_MANY',
        boxes: [{ ...rect, source: rect.source ?? 'manual', id: createBoxId(), mode }],
      });
    },
    [mode],
  );

  const addSolidRedactions = useCallback(
    (rects: ReadonlyArray<Omit<RedactionBox, 'id' | 'mode'>>): string[] => {
      if (rects.length === 0) {
        return [];
      }
      const boxes: RedactionBox[] = rects.map((rect) => ({
        ...rect,
        id: createBoxId(),
        mode: 'solid',
      }));
      dispatch({ type: 'ADD_MANY', boxes });
      return boxes.map((b) => b.id);
    },
    [],
  );

  const selectRedaction = useCallback((id: string | null) => {
    dispatch({ type: 'SELECT', id });
  }, []);

  const updateRedaction = useCallback((id: string, patch: RedactionPatch) => {
    dispatch({ type: 'UPDATE_BOX', id, patch });
  }, []);

  const removeRedactionById = useCallback((id: string) => {
    dispatch({ type: 'REMOVE_BY_ID', id });
  }, []);

  const deleteRedaction = useCallback((id: string) => {
    dispatch({ type: 'REMOVE_BY_ID', id });
  }, []);

  const deleteSelected = useCallback(() => {
    if (state.selectedId) {
      dispatch({ type: 'REMOVE_BY_ID', id: state.selectedId });
    }
  }, [state.selectedId]);

  const undo = useCallback(() => {
    dispatch({ type: 'UNDO' });
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'REDO' });
  }, []);

  const clearAll = useCallback(() => {
    dispatch({ type: 'CLEAR_ALL' });
  }, []);

  const resetAll = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  return {
    redactions: state.present,
    mode,
    setMode,
    selectedId: state.selectedId,
    selectRedaction,
    addRedaction,
    addSolidRedactions,
    updateRedaction,
    removeRedactionById,
    deleteRedaction,
    deleteSelected,
    undo,
    redo,
    clearAll,
    resetAll,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    hasRedactions: state.present.length > 0,
  };
}
