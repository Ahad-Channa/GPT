import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// Asked once per page load; every header reuses the answer.
let request = null;

// True when the admin has switched pack opening + album on (shows the menu links).
export default function useCollectionEnabled() {
  const { currentUser } = useAuth();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!currentUser) return undefined;
    let active = true;
    if (!request) {
      request = currentUser.getIdToken()
        .then((token) => fetch(`${API}/collection/config`, { headers: { Authorization: `Bearer ${token}` } }))
        .then((res) => res.json())
        .then((data) => Boolean(data.success && data.enabled))
        .catch(() => {
          request = null;
          return false;
        });
    }
    request.then((value) => { if (active) setEnabled(value); });
    return () => { active = false; };
  }, [currentUser]);

  return enabled;
}
