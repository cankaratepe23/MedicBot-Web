import { goToLogin } from '../api';
import { useSession } from '../session';
import { Dialog } from './Dialog';

/** Asks instead of leaving the page at once: unsaved sounds on the page for adding would be lost without a warning. */
export function LoggedOut() {
  const { isLoggedOut } = useSession();
  if (!isLoggedOut) return null;

  return (
    <Dialog label='Log in' onClose={() => undefined}>
      <div>
        <h2>Log in to use the soundboard</h2>
        <p>MedicBot uses your Discord account to see which servers you share with it.</p>
        <div className='dialog__actions'>
          <button type='button' className='button button--main' onClick={goToLogin}>Log in with Discord</button>
        </div>
      </div>
    </Dialog>
  );
}
