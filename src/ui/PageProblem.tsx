import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

/** Mostly seen after an update, when a part of the old page is not on the server any more. */
export function PageProblem() {
  const error = useRouteError();
  useEffect(() => console.error(error), [error]);
  return (
    <main style={{ display: 'grid', justifyItems: 'start', gap: 14, maxWidth: 560, margin: '12vh auto', padding: 20 }}>
      <h1>This page needs a reload</h1>
      <p>Something did not load, probably because MedicBot was updated. If it happens again after a reload, tell the person who runs MedicBot.</p>
      <button type='button' className='button button--main' onClick={() => window.location.reload()}>Reload</button>
    </main>
  );
}
