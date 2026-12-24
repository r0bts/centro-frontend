import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface InstructorProfile {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  number_employee: string | null;
  specialty: string | null;
  location_id: number | null;
  location_name?: string | null;
  is_instructor: boolean;
  is_super_admin: boolean;
}

@Injectable({ providedIn: 'root' })
export class InstructorPortalService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private readonly baseUrl = `${environment.apiUrl}/instructor-portal`;

  private readonly TOKEN_KEY = 'instructor_portal_token';
  private readonly PROFILE_KEY = 'instructor_portal_profile';

  profile = signal<InstructorProfile | null>(this.loadStoredProfile());

  private loadStoredProfile(): InstructorProfile | null {
    try {
      const raw = localStorage.getItem(this.PROFILE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  getToken(): string | null {
    return localStorage.getItem(this.TOKEN_KEY);
  }

  isAuthenticated(): boolean {
    const token = this.getToken();
    if (!token) return false;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return false;
      const payload = JSON.parse(atob(parts[1]));
      if (payload.token_scope !== 'instructor_portal') return false;
      if (payload.exp && payload.exp * 1000 < Date.now()) {
        this.logout(false);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private authHeaders(): HttpHeaders {
    const token = this.getToken() || '';
    return new HttpHeaders({
      Authorization: `Bearer ${token}`,
    });
  }

  login(username: string, password: string): Observable<any> {
    this.logout(false);
    return this.http.post<any>(`${this.baseUrl}/auth/login`, { username, password }).pipe(
      tap(res => {
        if (res?.success && res?.data?.access_token) {
          localStorage.setItem(this.TOKEN_KEY, res.data.access_token);
          if (res.data.instructor) {
            localStorage.setItem(this.PROFILE_KEY, JSON.stringify(res.data.instructor));
            this.profile.set(res.data.instructor);
          }
        }
      })
    );
  }

  logout(navigate = true): void {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.PROFILE_KEY);
    this.profile.set(null);
    if (navigate) {
      this.router.navigate(['/instructor-portal/login']);
    }
  }

  getMe(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/auth/me`, { headers: this.authHeaders() }).pipe(
      tap(res => {
        if (res?.success && res?.data?.instructor) {
          localStorage.setItem(this.PROFILE_KEY, JSON.stringify(res.data.instructor));
          this.profile.set(res.data.instructor);
        }
      })
    );
  }

  changePassword(current_password: string, new_password: string): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/auth/change-password`,
      { current_password, new_password },
      { headers: this.authHeaders() }
    );
  }

  getAgenda(date?: string, weekStart?: string): Observable<any> {
    const params: string[] = [];
    if (date) params.push(`date=${encodeURIComponent(date)}`);
    if (weekStart) params.push(`week_start=${encodeURIComponent(weekStart)}`);
    const q = params.length > 0 ? `?${params.join('&')}` : '';
    return this.http.get<any>(`${this.baseUrl}/agenda${q}`, { headers: this.authHeaders() });
  }

  getClinicas(filter: 'all' | 'active' | 'substitutions' = 'all'): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/clinicas?filter=${filter}`, { headers: this.authHeaders() });
  }

  getClinicaDetail(id: number): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/clinicas/${id}`, { headers: this.authHeaders() });
  }

  validateClinicQr(clinicId: number, qrToken: string): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/clinicas/${clinicId}/validate-qr`,
      { qr_token: qrToken },
      { headers: this.authHeaders() }
    );
  }

  manualClinicAttendance(
    clinicId: number,
    payload: { enrollment_id?: number; coupon_id?: number; present?: boolean; status?: 'present' | 'absent' }
  ): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/clinicas/${clinicId}/asistencia-manual`,
      payload,
      { headers: this.authHeaders() }
    );
  }

  searchSociosForClinic(clinicId: number, q: string): Observable<any> {
    return this.http.get<any>(
      `${this.baseUrl}/clinicas/${clinicId}/buscar-socio?q=${encodeURIComponent(q)}`,
      { headers: this.authHeaders() }
    );
  }

  getClasesPago(filter: 'today' | 'upcoming' | 'past' | 'all' = 'upcoming'): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/clases-pago?filter=${filter}`, { headers: this.authHeaders() });
  }

  getClasePagoSessionDetail(sessionId: number): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/clases-pago/sesiones/${sessionId}`, { headers: this.authHeaders() });
  }

  validatePrepaidQr(sessionId: number, qrToken: string): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/clases-pago/sesiones/${sessionId}/validate-qr`,
      { qr_token: qrToken },
      { headers: this.authHeaders() }
    );
  }

  manualPrepaidAttendance(sessionId: number, reservationId: number, present = true): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/clases-pago/sesiones/${sessionId}/asistencia-manual`,
      { reservation_id: reservationId, present },
      { headers: this.authHeaders() }
    );
  }

  redeemPrepaidCouponManual(sessionId: number, couponId: number, areaLayoutPositionId?: number | null): Observable<any> {
    const payload: any = { coupon_id: couponId };
    if (areaLayoutPositionId) payload.area_layout_position_id = areaLayoutPositionId;
    return this.http.post<any>(
      `${this.baseUrl}/clases-pago/sesiones/${sessionId}/asistencia-manual`,
      payload,
      { headers: this.authHeaders() }
    );
  }

  searchSociosForPrepaidSession(sessionId: number, q: string): Observable<any> {
    return this.http.get<any>(
      `${this.baseUrl}/clases-pago/sesiones/${sessionId}/buscar-socio?q=${encodeURIComponent(q)}`,
      { headers: this.authHeaders() }
    );
  }

  walkInPrepaidSession(
    sessionId: number,
    userPrepaidPackageId: number,
    areaLayoutPositionId: number
  ): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/clases-pago/sesiones/${sessionId}/ingreso-directo`,
      {
        user_prepaid_package_id: userPrepaidPackageId,
        area_layout_position_id: areaLayoutPositionId,
      },
      { headers: this.authHeaders() }
    );
  }

  getActividades(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/actividades`, { headers: this.authHeaders() });
  }

  getCausasCambio(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/causas-cambio`, { headers: this.authHeaders() });
  }

  getAvisosCambio(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/avisos-cambio`, { headers: this.authHeaders() });
  }

  createAvisoCambio(payload: {
    target_type: 'clinic' | 'prepaid_package' | 'prepaid_session' | 'schedule' | 'activity';
    clinic_id?: number | null;
    prepaid_package_id?: number | null;
    prepaid_session_id?: number | null;
    horario_id?: number | null;
    actividad_id?: number | null;
    start_date: string;
    end_date: string;
    reason_id: number;
    reason_detail: string;
  }): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/avisos-cambio`, payload, { headers: this.authHeaders() });
  }

  startScanSession(
    targetType: 'clinic' | 'prepaid_session',
    targetId: number,
    openedVia: 'qr_modal' | 'manual_list' = 'qr_modal'
  ): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/scan-session/start`,
      { target_type: targetType, target_id: targetId, opened_via: openedVia },
      { headers: this.authHeaders() }
    );
  }

  endScanSession(targetType: 'clinic' | 'prepaid_session', targetId: number): Observable<any> {
    return this.http.post<any>(
      `${this.baseUrl}/scan-session/end`,
      { target_type: targetType, target_id: targetId },
      { headers: this.authHeaders() }
    );
  }

  getScanLogs(date?: string): Observable<any> {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.http.get<any>(`${this.baseUrl}/scan-session/logs${q}`, { headers: this.authHeaders() });
  }
}
