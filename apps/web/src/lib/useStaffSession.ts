import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { StaffRole } from '@restaurant/shared';
import { apiFetch, getStaffAccessToken } from './api';
import { supabase } from './supabase';
import type { StaffProfileDto } from '../types/api';

export function useStaffSession(allowedRoles: ReadonlySet<StaffRole>) {
  const navigate = useNavigate();
  const [staff, setStaff] = useState<StaffProfileDto | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const accessToken = await getStaffAccessToken();
        if (!accessToken) {
          if (active) navigate('/login', { replace: true });
          return;
        }
        const res = await apiFetch<{ staff: StaffProfileDto }>('/auth/me', {
          staffToken: accessToken,
        });
        if (!active) return;

        const permitted = res.staff.roles.some((r) => allowedRoles.has(r));
        setStaff(res.staff);
        setToken(accessToken);
        setForbidden(!permitted);
      } catch {
        if (active) navigate('/login', { replace: true });
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [navigate, allowedRoles]);

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
    navigate('/login', { replace: true });
  };

  return { staff, token, loading, forbidden, signOut };
}
