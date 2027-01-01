import { useSession } from '../session';
import { Icon } from './Icon';
import './Notices.css';

export function Notices() {
  const { notices, dismiss } = useSession();
  return (
    <div className='notices' role='status' aria-live='polite'>
      {notices.map(({ id, text, kind }) => (
        <div key={id} className={`notice notice--${kind}`}>
          <span>{text}</span>
          <button type='button' className='notice__close' aria-label='Close this message' onClick={() => dismiss(id)}><Icon name='close' size={16} /></button>
        </div>
      ))}
    </div>
  );
}
