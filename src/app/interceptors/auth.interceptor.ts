import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { catchError, throwError, BehaviorSubject, filter, take, switchMap, Observable } from 'rxjs';
import { AuthService } from '../services/auth.service';

let isRefreshing = false;
let refreshTokenSubject: BehaviorSubject<any> = new BehaviorSubject<any>(null);

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);

  // Endpoints públicos sin token ni redirección 401
  if (req.url.includes('/api/public/')) {
    return next(req);
  }

  // Aislar completamente las peticiones del Portal de Instructores (usa su propio JWT `instructor_portal_token`
  // y NUNCA debe ser sobrescrito por el `access_token` de Arzsuite cuando el usuario tiene ambos abiertos)
  if (req.url.includes('/api/instructor-portal')) {
    const instructorToken = localStorage.getItem('instructor_portal_token');
    const isInstructorLogin = req.url.includes('/api/instructor-portal/auth/login');
    if (instructorToken && !isInstructorLogin) {
      req = req.clone({
        setHeaders: {
          'Authorization': `Bearer ${instructorToken}`
        }
      });
    }
    return next(req);
  }

  // Agregar token de autenticación administrativo si está disponible
  const authToken = authService.getAccessToken();
  
  if (authToken) {
    req = addToken(req, authToken);
  }

  // Nunca intentar refresh en endpoints de auth (evita ciclo infinito)
  const isAuthEndpoint = req.url.includes('/auth/logout') ||
                         req.url.includes('/auth/refresh') ||
                         req.url.includes('/auth/login');

  // Ignorar peticiones exclusivas de Tutor Portal (el portal tiene su propio token)
  if (req.url.includes('/api/tutor-portal') || req.url.includes('/api/medical-questionnaires')) {
    const tutorToken = localStorage.getItem('tutor_token');
    const isTutorAuth = req.url.includes('/request-otp') || req.url.includes('/verify-otp');
    
    if (tutorToken && !isTutorAuth) {
      req = req.clone({
        setHeaders: {
          'Authorization': `Bearer ${tutorToken}`
        }
      });
    }
    return next(req); // Bypasses handle401Error para tutores
  }

  return next(req).pipe(
    catchError(error => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !isAuthEndpoint) {
        return handle401Error(req, next, authService);
      }
      return throwError(() => error);
    })
  );
};

function addToken(request: HttpRequest<any>, token: string): HttpRequest<any> {
  // Si el body es FormData (upload multipart), NO sobreescribir Content-Type.
  // Angular lo asigna automáticamente como multipart/form-data con boundary correcto.
  if (request.body instanceof FormData) {
    return request.clone({
      setHeaders: { 'Authorization': `Bearer ${token}` }
    });
  }
  return request.clone({
    setHeaders: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  });
}

function handle401Error(request: HttpRequest<any>, next: any, authService: AuthService): Observable<any> {
  if (!isRefreshing) {
    isRefreshing = true;
    refreshTokenSubject.next(null);

    return authService.refreshToken().pipe(
      switchMap((response: any) => {
        isRefreshing = false;
        refreshTokenSubject.next(response.data.access_token);
        return next(addToken(request, response.data.access_token));
      }),
      catchError(error => {
        isRefreshing = false;
        // En caso de error en refresh, hacer logout inmediatamente
        authService.logout().subscribe({
          error: (logoutError) => console.error('Logout error during token refresh:', logoutError)
        });
        return throwError(() => error);
      })
    );
  } else {
    return refreshTokenSubject.pipe(
      filter(token => token != null),
      take(1),
      switchMap(token => {
        return next(addToken(request, token));
      })
    );
  }
}
