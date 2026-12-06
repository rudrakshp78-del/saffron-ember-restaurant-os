import { supabase } from './supabase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getCustomerSessionStorageKey(tableCode: string): string {
  return `qr_dining_session_${tableCode.toUpperCase()}`;
}

export function getStoredCustomerSessionToken(tableCode: string): string | null {
  try {
    return sessionStorage.getItem(getCustomerSessionStorageKey(tableCode));
  } catch {
    return null;
  }
}

export function storeCustomerSessionToken(tableCode: string, token: string): void {
  try {
    sessionStorage.setItem(getCustomerSessionStorageKey(tableCode), token);
  } catch {
    // Ignore storage errors in restricted privacy contexts
  }
}

export function clearCustomerSessionToken(tableCode: string): void {
  try {
    sessionStorage.removeItem(getCustomerSessionStorageKey(tableCode));
  } catch {
    // Ignore
  }
}

export async function getStaffAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    customerSessionToken?: string | null;
    staffToken?: string | null;
    useStaffAuth?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.customerSessionToken) {
    headers['x-customer-session'] = options.customerSessionToken;
  }

  let authToken = options.staffToken ?? null;
  if (!authToken && options.useStaffAuth) {
    authToken = await getStaffAccessToken();
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    let errBody: { error?: { code?: string; message?: string; details?: unknown } } = {};
    try {
      errBody = await res.json();
    } catch {
      // Non-JSON error
    }
    throw new ApiError(
      res.status,
      errBody.error?.code ?? 'REQUEST_FAILED',
      errBody.error?.message ?? `Request failed with status ${res.status}`,
      errBody.error?.details
    );
  }

  return (await res.json()) as T;
}

export async function downloadProtectedPdf(
  path: string,
  filename: string,
  auth: { customerSessionToken?: string | null; useStaffAuth?: boolean }
): Promise<void> {
  const headers: Record<string, string> = {};
  if (auth.customerSessionToken) {
    headers['x-customer-session'] = auth.customerSessionToken;
  }
  if (auth.useStaffAuth) {
    const token = await getStaffAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new Error('Unable to download file');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
