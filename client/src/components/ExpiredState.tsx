import { useStore } from '../state/StoreProvider.js';
import { Icon } from './Icon.js';

export function ExpiredState() {
  const { refetch } = useStore();

  return (
    <div className="page-center empty-state">
      <div className="empty-icon" aria-hidden="true">
        <Icon name="alert" size={36} />
      </div>
      <h2>This raasto expired</h2>
      <p>
        Raastos clear themselves after a period of inactivity, so nothing lingers longer than it
        should.
      </p>
      <button className="btn btn-primary" onClick={() => void refetch()}>
        Start a fresh one here
      </button>
    </div>
  );
}
