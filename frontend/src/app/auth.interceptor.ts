import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { AuthService } from './auth.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token;
  if (!token || !request.url.startsWith('/api/')) {
    return next(request);
  }

  return next(request.clone({
    setHeaders: { Authorization: `Token ${token}` }
  })).pipe(tap({
    error: error => {
      if (error instanceof HttpErrorResponse && error.status === 401 && auth.token === token) {
        auth.clearSession();
        void router.navigateByUrl('/login');
      }
    }
  }));
};
