import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { apiFetch } from '../../lib/api';
import type { StaffProfileDto } from '../../types/api';

export function StaffLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isSupabaseConfigured || !supabase) {
      setError(
        'Supabase Auth environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured yet.'
      );
      return;
    }

    setLoading(true);
    try {
      const { data, error: signErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signErr || !data.session) {
        throw new Error(signErr?.message || 'Invalid credentials');
      }

      const me = await apiFetch<{ staff: StaffProfileDto }>('/auth/me', {
        staffToken: data.session.access_token,
      });

      const role = me.staff.primaryRole;
      if (role === 'chef' || role === 'kitchen_staff') {
        navigate('/kitchen', { replace: true });
      } else if (role === 'manager') {
        navigate('/manager', { replace: true });
      } else {
        navigate('/owner', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-stone-950 px-4 py-12 text-stone-100">
      <div className="mx-auto w-full max-w-md">
        <Link
          to="/"
          className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-stone-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Restaurant Portal
        </Link>

        <div className="rounded-3xl border border-stone-800 bg-stone-900 p-8 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ember-600 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">Staff Access</h1>
              <p className="text-xs text-stone-400">
                Owner • Admin • Manager • Chef • Kitchen Staff
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="mt-5 rounded-xl border border-amber-500/40 bg-amber-950/60 p-3.5 text-xs text-amber-200">
              Supabase client credentials are not yet set in <code>.env</code>. Configure{' '}
              <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to sign in.
            </div>
          )}

          {error && (
            <div className="mt-5 rounded-xl border border-rose-500/40 bg-rose-950/60 p-3.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-400">
                Staff Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="manager@restaurant.in"
                className="mt-1.5 w-full rounded-xl border border-stone-700 bg-stone-950 px-4 py-3 text-sm text-white placeholder:text-stone-600 focus:border-ember-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-400">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-stone-700 bg-stone-950 px-4 py-3 pr-11 text-sm text-white placeholder:text-stone-600 focus:border-ember-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ember-600 px-5 py-3 text-sm font-bold text-white shadow-lg hover:bg-ember-700 disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {loading ? 'Verifying Role...' : 'Sign In to Workspace'}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-stone-500">
            Authenticated via Supabase Auth & protected by PostgreSQL Row Level Security.
          </p>
        </div>
      </div>
    </div>
  );
}
