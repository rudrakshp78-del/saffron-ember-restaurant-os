import type { Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RealtimeEventPayload {
  type: string;
  restaurantId: string;
  tableSessionId?: string;
  realtimeTopic?: string;
  data?: Record<string, unknown>;
  timestamp: string;
}

class RealtimeHub {
  private readonly sessionStreams = new Map<string, Set<Response>>();
  private readonly staffStreams = new Map<string, Set<Response>>();
  private supabaseAdmin: SupabaseClient | null = null;

  attachSupabase(client: SupabaseClient | null) {
    this.supabaseAdmin = client;
  }

  registerCustomerStream(sessionId: string, res: Response) {
    if (!this.sessionStreams.has(sessionId)) {
      this.sessionStreams.set(sessionId, new Set());
    }
    this.sessionStreams.get(sessionId)!.add(res);
  }

  unregisterCustomerStream(sessionId: string, res: Response) {
    const set = this.sessionStreams.get(sessionId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.sessionStreams.delete(sessionId);
  }

  registerStaffStream(restaurantId: string, res: Response) {
    if (!this.staffStreams.has(restaurantId)) {
      this.staffStreams.set(restaurantId, new Set());
    }
    this.staffStreams.get(restaurantId)!.add(res);
  }

  unregisterStaffStream(restaurantId: string, res: Response) {
    const set = this.staffStreams.get(restaurantId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.staffStreams.delete(restaurantId);
  }

  async emit(event: RealtimeEventPayload): Promise<void> {
    const encoded = `event: update\ndata: ${JSON.stringify(event)}\n\n`;

    // Push to connected customer SSE listeners for this exact table session
    if (event.tableSessionId) {
      const listeners = this.sessionStreams.get(event.tableSessionId);
      if (listeners) {
        for (const res of listeners) {
          res.write(encoded);
        }
      }
    }

    // Push to connected staff SSE listeners for this restaurant
    const staffListeners = this.staffStreams.get(event.restaurantId);
    if (staffListeners) {
      for (const res of staffListeners) {
        res.write(encoded);
      }
    }

    // Also broadcast via Supabase Realtime Broadcast on private session topic (for multi-instance Vercel serverless)
    if (this.supabaseAdmin && event.realtimeTopic) {
      try {
        const channel = this.supabaseAdmin.channel(event.realtimeTopic);
        await channel.send({
          type: 'broadcast',
          event: 'session_update',
          payload: event,
        });
        await this.supabaseAdmin.removeChannel(channel);
      } catch {
        // Non-fatal: client also polls / reconnects cleanly
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
