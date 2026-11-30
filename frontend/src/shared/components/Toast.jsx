import React, { useEffect } from 'react';
import { useStore } from '../../store.jsx';

/** Global toast — shared by the legacy shell and the five applications. */
export default function Toast() {
  const { state, dispatch } = useStore();
  const t = state.toast;
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => dispatch({ type: 'set', k: 'toast', v: null }), 4200);
    return () => clearTimeout(id);
  }, [t && t.at, dispatch]);
  if (!t) return null;
  const cleanText = String(t.msg ?? '').replace(/<[^>]*>/g, '');
  return (
    <div className="toast show" key={t.at} role="status">
      {cleanText}
    </div>
  );
}
