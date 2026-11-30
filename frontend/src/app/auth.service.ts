import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { ApiLoginResponse, StoreApiService } from './store-api.service';

export const USER_ROLES = ['Student', 'Manager', 'Operator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const SESSION_ROLE_KEY = 'commonplace-store-role';
const SESSION_USER_ID_KEY = 'commonplace-store-user-id';
const SESSION_TOKEN_KEY = 'commonplace-store-token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly storeApi = inject(StoreApiService);

  constructor() {
    const keys = [SESSION_ROLE_KEY, SESSION_USER_ID_KEY, SESSION_TOKEN_KEY];
    if (!localStorage.getItem(SESSION_TOKEN_KEY) && keys.every(key => sessionStorage.getItem(key))) {
      for (const key of keys) {
        localStorage.setItem(key, sessionStorage.getItem(key)!);
      }
    }
    for (const key of keys) {
      sessionStorage.removeItem(key);
    }
  }

  get currentRole(): UserRole | null {
    const role = localStorage.getItem(SESSION_ROLE_KEY);
    return USER_ROLES.includes(role as UserRole) ? role as UserRole : null;
  }

  get isAuthenticated(): boolean {
    return this.currentRole !== null && Boolean(this.token);
  }

  get token(): string | null {
    return localStorage.getItem(SESSION_TOKEN_KEY);
  }

  get currentUserId(): number | null {
    const userId = localStorage.getItem(SESSION_USER_ID_KEY) ?? '';
    if (!/^\d+$/.test(userId)) {
      return null;
    }

    const numericUserId = Number(userId);
    return Number.isSafeInteger(numericUserId) && numericUserId > 0 ? numericUserId : null;
  }

  login(method: 'username' | 'user_id', identifier: string, password: string): Observable<ApiLoginResponse> {
    return this.storeApi.login(method, identifier, password).pipe(
      tap(response => this.saveSession(response))
    );
  }

  signOut(): Observable<void> {
    return this.storeApi.logout().pipe(
      tap(() => this.clearSession())
    );
  }

  private saveSession(response: ApiLoginResponse): void {
    localStorage.setItem(SESSION_TOKEN_KEY, response.token);
    localStorage.setItem(SESSION_ROLE_KEY, response.role);
    localStorage.setItem(SESSION_USER_ID_KEY, String(response.user_id));
  }

  clearSession(): void {
    localStorage.removeItem(SESSION_ROLE_KEY);
    localStorage.removeItem(SESSION_USER_ID_KEY);
    localStorage.removeItem(SESSION_TOKEN_KEY);
  }
}
