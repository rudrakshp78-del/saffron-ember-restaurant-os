import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Check,
  ChefHat,
  Clock,
  Flame,
  LogOut,
  MessageSquareWarning,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ROLE_PERMISSIONS, type KitchenStation } from '@restaurant/shared';
import { apiFetch } from '../../lib/api';
import { useStaffSession } from '../../lib/useStaffSession';
import { supabase } from '../../lib/supabase';
import { playAlertTone } from '../../lib/sound';
import type { KitchenTaskDto } from '../../types/api';
import { StatusBadge } from '../../components/StatusBadge';

export function KitchenDashboardPage() {
  const queryClient = useQueryClient();
  const { staff, token, loading, forbidden, signOut } = useStaffSession(
    ROLE_PERMISSIONS.VIEW_KITCHEN
  );
  const [selectedStation, setSelectedStation] = useState<string>('ALL');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifyText, setNotifyText] = useState('');
  const [notifyOpen, setNotifyOpen] = useState(false);

  const stationsQuery = useQuery({
    queryKey: ['kitchen-stations'],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{ stations: KitchenStation[] }>('/kitchen/stations', { useStaffAuth: true }),
  });

  const tasksQuery = useQuery({
    queryKey: ['kitchen-tasks', selectedStation],
    enabled: Boolean(staff && !forbidden),
    queryFn: () =>
      apiFetch<{ tasks: KitchenTaskDto[] }>(
        `/kitchen/tasks?stationId=${encodeURIComponent(selectedStation)}`,
        { useStaffAuth: true }
      ),
    refetchInterval: 8_000,
  });

  // Real-time KDS sync (SSE + Supabase postgres_changes)
  useEffect(() => {
    if (!staff || !token || forbidden) return;
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';
    const es = new EventSource(`${apiBase}/manager/stream?access_token=${encodeURIComponent(token)}`);

    es.addEventListener('update', (ev) => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen-tasks'] });
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { type: string };
        if (parsed.type === 'SENT_TO_KITCHEN' && soundEnabled) {
          playAlertTone('new_order');
        }
      } catch {
        // Ignore
      }
    });

    const channel = supabase
      ?.channel('kds-tasks-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'kitchen_tasks' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['kitchen-tasks'] });
        }
      )
      .subscribe();

    return () => {
      es.close();
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [staff, token, forbidden, soundEnabled, queryClient]);

  const updateStatusMutation = useMutation({
    mutationFn: ({
      taskId,
      status,
    }: {
      taskId: string;
      status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED';
    }) =>
      apiFetch(`/kitchen/tasks/${taskId}/status`, {
        method: 'PATCH',
        useStaffAuth: true,
        body: { status },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen-tasks'] });
    },
  });

  const notifyMutation = useMutation({
    mutationFn: (message: string) =>
      apiFetch('/kitchen/notify-manager', {
        method: 'POST',
        useStaffAuth: true,
        body: { message },
      }),
    onSuccess: () => {
      setNotifyText('');
      setNotifyOpen(false);
    },
  });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        Loading Kitchen Display System...
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-white">
        <div className="max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center">
          <h2 className="text-xl font-bold">Kitchen Access Denied</h2>
          <p className="mt-2 text-sm text-slate-400">
            Your staff role does not permit Kitchen Display access.
          </p>
        </div>
      </div>
    );
  }

  const tasks = tasksQuery.data?.tasks ?? [];
  const stations = stationsQuery.data?.stations ?? [];

  const nextActionFor = (
    status: KitchenTaskDto['status']
  ): { label: string; next: 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED'; cls: string } | null => {
    switch (status) {
      case 'NEW':
        return { label: 'Accept Ticket', next: 'ACCEPTED', cls: 'bg-sky-600 hover:bg-sky-500' };
      case 'ACCEPTED':
        return { label: 'Start Cooking', next: 'PREPARING', cls: 'bg-orange-600 hover:bg-orange-500' };
      case 'PREPARING':
        return { label: 'Mark Ready', next: 'READY', cls: 'bg-emerald-600 hover:bg-emerald-500' };
      case 'READY':
        return { label: 'Mark Served', next: 'SERVED', cls: 'bg-teal-600 hover:bg-teal-500' };
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 text-white">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-white">
                Kitchen Display System (KDS)
              </h1>
              <p className="text-xs text-slate-400">
                {staff?.fullName} • {staff?.primaryRole.toUpperCase()} • {tasks.length} Active Tickets
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(staff?.roles.includes('manager') ||
              staff?.roles.includes('admin') ||
              staff?.roles.includes('owner')) && (
              <Link
                to="/manager"
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Manager View
              </Link>
            )}
            <button
              type="button"
              onClick={() => setNotifyOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/30"
            >
              <MessageSquareWarning className="h-4 w-4" /> Notify Manager
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="rounded-xl border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
              title="Toggle new-ticket sound"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" /> Exit
            </button>
          </div>
        </div>

        {/* Kitchen Station Tabs */}
        <div className="mx-auto mt-3 flex max-w-7xl gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedStation('ALL')}
            className={`whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition ${
              selectedStation === 'ALL'
                ? 'bg-orange-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            All Stations
          </button>
          {stations.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setSelectedStation(st.id)}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition ${
                selectedStation === st.id
                  ? 'bg-orange-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {st.name}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4">
        {tasks.length === 0 ? (
          <div className="mt-12 rounded-3xl border border-slate-800 bg-slate-900 p-12 text-center">
            <Check className="mx-auto h-12 w-12 text-emerald-500" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">All caught up!</h2>
            <p className="mt-1 text-sm text-slate-400">
              Incoming manager-approved orders appear automatically here.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tasks.map((task) => {
              const action = nextActionFor(task.status);
              const elapsedMins = Math.max(
                0,
                Math.floor((Date.now() - new Date(task.created_at).getTime()) / 60_000)
              );
              const borderCls =
                task.priority === 'URGENT'
                  ? 'border-rose-500 ring-1 ring-rose-500/40'
                  : task.status === 'READY'
                    ? 'border-emerald-500/60'
                    : task.status === 'PREPARING'
                      ? 'border-orange-500/60'
                      : 'border-slate-700';

              return (
                <div
                  key={task.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-slate-900 p-4 shadow-lg ${borderCls}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-sm font-bold text-white">
                            Table {task.table_number}
                          </span>
                          <span className="rounded-md bg-slate-800/80 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            {task.station_name}
                          </span>
                        </div>
                        <p className="mt-1.5 font-mono text-xs text-slate-400">
                          {task.order_number}
                        </p>
                      </div>

                      <div className="text-right">
                        <StatusBadge status={task.status} />
                        <div className="mt-1 flex items-center justify-end gap-1 font-mono text-xs text-slate-400">
                          <Clock className="h-3 w-3" /> {elapsedMins}m / {task.prep_time_minutes}m
                        </div>
                      </div>
                    </div>

                    {task.priority !== 'NORMAL' && (
                      <div className="mt-2 inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                        <Flame className="h-3 w-3" /> {task.priority} PRIORITY
                      </div>
                    )}

                    <div className="mt-4 rounded-xl bg-slate-950/70 p-3">
                      <p className="text-base font-bold text-white">
                        <span className="mr-1.5 font-mono text-orange-400">{task.quantity}×</span>
                        {task.item_name}
                      </p>
                      {task.selected_customizations.length > 0 && (
                        <p className="mt-1 text-xs text-sky-300">
                          {task.selected_customizations.map((c) => c.option_name).join(' • ')}
                        </p>
                      )}
                      {task.special_instructions && (
                        <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200">
                          Note: {task.special_instructions}
                        </p>
                      )}
                    </div>
                  </div>

                  {action && (
                    <button
                      type="button"
                      disabled={updateStatusMutation.isPending}
                      onClick={() =>
                        updateStatusMutation.mutate({ taskId: task.id, status: action.next })
                      }
                      className={`mt-4 w-full rounded-xl py-3 text-sm font-bold text-white transition disabled:opacity-50 ${action.cls}`}
                    >
                      {action.label}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {notifyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Bell className="h-4 w-4 text-amber-400" /> Send Alert to Floor Manager
            </h3>
            <textarea
              value={notifyText}
              onChange={(e) => setNotifyText(e.target.value)}
              rows={3}
              placeholder="e.g. Table 03 Paneer Tikka ready for pickup / Low on Burrata..."
              className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNotifyOpen(false)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!notifyText.trim() || notifyMutation.isPending}
                onClick={() => notifyMutation.mutate(notifyText.trim())}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-500"
              >
                Send Notification
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
