import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { EARNINGS_CHANGED_EVENT } from '../utils/earningsEvents';

const DailyBonusContext = createContext(null);
const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export function DailyBonusProvider({ children }) {
  const { currentUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/wallet/daily-bonus-status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setStatus(data);
    } catch (err) {
      console.error('[DailyBonus] fetch error', err);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) fetchStatus();
  }, [currentUser, fetchStatus]);

  // A reward / chargeback arrived: refresh the progress bar without a reload.
  // Debounced so several notifications in one poll cause a single request.
  useEffect(() => {
    if (!currentUser) return undefined;
    let timer = null;
    const onEarningsChanged = () => {
      clearTimeout(timer);
      timer = setTimeout(fetchStatus, 600);
    };
    window.addEventListener(EARNINGS_CHANGED_EVENT, onEarningsChanged);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(EARNINGS_CHANGED_EVENT, onEarningsChanged);
    };
  }, [currentUser, fetchStatus]);

  return (
    <DailyBonusContext.Provider value={{ status, loading, fetchStatus }}>
      {children}
    </DailyBonusContext.Provider>
  );
}

export function useDailyBonus() {
  return useContext(DailyBonusContext);
}
