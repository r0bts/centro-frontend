import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import {
  AreaLayoutSpot,
  PrepaidClassSession,
  PrepaidPackage,
  UserPrepaidPackage,
} from './prepaid-class.model';

@Component({
  selector: 'app-deportivo-clases-prepagadas',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './deportivo-clases-prepagadas.html',
  styleUrls: ['./deportivo-clases-prepagadas.scss'],
})
export class DeportivoClasesPrepagadasComponent implements OnInit {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/deportivo/clases-prepagadas`;

  // Vistas: 'listado' | 'inscritos' | 'sesiones'
  currentView = signal<'listado' | 'inscritos' | 'sesiones'>('listado');
  loading = signal(false);
  successMessage = signal<string | null>(null);
  errorMessage = signal<string | null>(null);

  // Catálogos
  packages = signal<PrepaidPackage[]>([]);
  actividades = signal<any[]>([]);
  locations = signal<any[]>([]);
  areas = signal<any[]>([]);
  instructors = signal<any[]>([]);
  searchTerm = signal('');

  // Selección activa
  selectedPackage = signal<PrepaidPackage | null>(null);
  enrollments = signal<UserPrepaidPackage[]>([]);
  sessions = signal<PrepaidClassSession[]>([]);
  selectedSession = signal<PrepaidClassSession | null>(null);
  sessionSpots = signal<AreaLayoutSpot[]>([]);
  layoutColumns = signal<number>(5);
  selectedSpot = signal<AreaLayoutSpot | null>(null);

  // Modal Nuevo Paquete
  showCreateModal = signal(false);
  formName = signal('');
  formActivityId = signal<number | null>(null);
  formLocationId = signal<number | null>(null);
  formAreaId = signal<number | null>(null);
  formInstructorId = signal<number | null>(null);
  formStartTime = signal('09:00');
  formEndTime = signal('10:00');
  formValidityDays = signal<number>(45);
  formPricePerClass = signal<number>(280);
  selectedDays = signal<string[]>(['Lu', 'Mi', 'Vi']);
  readonly allDays = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  // Modal Inscribir Socio (Wizard simplificado conectado al API real)
  showEnrollModal = signal(false);
  enrollSocioId = signal<number>(10423);
  enrollMembership = signal('10423');
  enrollFullName = signal('');
  enrollEmail = signal('');
  enrollTotalClasses = signal<number>(10);
  enrollChannel = signal<'karlopay' | 'manual_admin'>('manual_admin');

  // Nueva sesión
  newSessionDate = signal('');

  // Reserva manual en mapa
  reserveUserPkgId = signal<number | null>(null);

  filteredPackages = computed(() => {
    const q = this.searchTerm().trim().toLowerCase();
    if (!q) return this.packages();
    return this.packages().filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.actividade?.nombre || '').toLowerCase().includes(q)
    );
  });

  kpis = computed(() => {
    const list = this.packages();
    return {
      total: list.length,
      activos: list.filter((p) => !!p.is_active).length,
      inscritos: this.enrollments().length,
      sesiones: this.sessions().length,
    };
  });

  // Cascada 1: Actividad -> Profesores asignados a esa actividad (fallback a todos si no tiene asignados)
  filteredInstructors = computed(() => {
    const actId = this.formActivityId();
    const all = this.instructors();
    if (!actId) return all;
    const act = this.actividades().find((a) => Number(a.id) === Number(actId));
    const ids: number[] = act?.profesor_ids || [];
    if (!ids.length) return all;
    const matched = all.filter((u) => ids.includes(Number(u.id)));
    return matched.length ? matched : all;
  });

  // Cascada 2: Location (Sede) -> Áreas asignadas a esa sede (fallback a todas si no hay mapeo en area_clubes)
  filteredAreas = computed(() => {
    const locId = this.formLocationId();
    const all = this.areas();
    if (!locId) return all;
    const matched = all.filter((a) => Array.isArray(a.location_ids) && a.location_ids.includes(Number(locId)));
    return matched.length ? matched : all;
  });

  // Cascada 3: Área -> Lugares del plano (area_layouts -> area_layout_positions)
  selectedAreaInfo = computed(() => {
    const areaId = this.formAreaId();
    if (!areaId) return null;
    return this.areas().find((a) => Number(a.id) === Number(areaId)) || null;
  });

  ngOnInit(): void {
    this.loadPackages();
    this.loadCatalogs();
  }

  loadCatalogs(): void {
    this.http.get<any>(`${this.apiUrl}/form-data`).subscribe({
      next: (res) => {
        const d = res?.data || {};
        this.actividades.set(d.actividades || []);
        this.locations.set(d.locations || []);
        this.areas.set(d.areas || []);
        this.instructors.set(d.instructors || []);
        if (!this.formActivityId() && d.actividades?.length) this.formActivityId.set(d.actividades[0].id);
        if (!this.formLocationId() && d.locations?.length) this.formLocationId.set(d.locations[0].id);
        const areaConPlano = (d.areas || []).find((a: any) => a.has_layout);
        if (!this.formAreaId() && (areaConPlano || d.areas?.length)) {
          this.formAreaId.set((areaConPlano || d.areas[0]).id);
        }
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al cargar catálogos'),
    });
  }

  loadPackages(): void {
    this.loading.set(true);
    this.http.get<any>(this.apiUrl).subscribe({
      next: (res) => {
        this.packages.set(res?.data || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Error al cargar paquetes');
        this.loading.set(false);
      },
    });
  }

  toggleDay(day: string): void {
    const cur = this.selectedDays();
    if (cur.includes(day)) {
      this.selectedDays.set(cur.filter((d) => d !== day));
    } else {
      this.selectedDays.set([...cur, day]);
    }
  }

  openCreateModal(): void {
    this.formName.set('');
    this.selectedDays.set(['Lu', 'Mi', 'Vi']);
    this.showCreateModal.set(true);
  }

  savePackage(): void {
    const payload = {
      activity_id: Number(this.formActivityId()),
      location_id: Number(this.formLocationId()),
      area_id: Number(this.formAreaId()),
      instructor_id: this.formInstructorId() ? Number(this.formInstructorId()) : null,
      name: this.formName().trim(),
      days_of_week: this.selectedDays(),
      start_time: this.formStartTime() + ':00',
      end_time: this.formEndTime() + ':00',
      validity_days: Number(this.formValidityDays()),
      price_per_class: Number(this.formPricePerClass()),
      sale_type_id: 5,
      ns_item_id: 3345,
    };

    this.http.post<any>(this.apiUrl, payload).subscribe({
      next: () => {
        this.showCreateModal.set(false);
        this.successMessage.set('Paquete creado correctamente (Item NetSuite: Clínica Deportiva #3345)');
        this.loadPackages();
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al crear paquete'),
    });
  }

  deletePackage(pkg: PrepaidPackage): void {
    if (!confirm(`¿Eliminar el paquete "${pkg.name}"?`)) return;
    this.http.delete<any>(`${this.apiUrl}/${pkg.id}`).subscribe({
      next: () => {
        this.successMessage.set('Paquete eliminado correctamente');
        this.loadPackages();
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al eliminar'),
    });
  }

  openEnrollmentsView(pkg: PrepaidPackage): void {
    this.selectedPackage.set(pkg);
    this.currentView.set('inscritos');
    this.loadEnrollments(pkg.id);
  }

  loadEnrollments(packageId: number): void {
    this.http.get<any>(`${this.apiUrl}/${packageId}/inscripciones`).subscribe({
      next: (res) => this.enrollments.set(res?.data || []),
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al cargar inscritos'),
    });
  }

  submitEnrollment(): void {
    const pkg = this.selectedPackage();
    if (!pkg) return;
    const payload = {
      socio_id: Number(this.enrollSocioId()),
      membership_number: this.enrollMembership().trim(),
      full_name: this.enrollFullName().trim() || `Socio #${this.enrollSocioId()}`,
      email: this.enrollEmail().trim(),
      total_classes: Number(this.enrollTotalClasses()),
      payment_channel: this.enrollChannel(),
    };

    this.http.post<any>(`${this.apiUrl}/${pkg.id}/inscribir`, payload).subscribe({
      next: () => {
        this.showEnrollModal.set(false);
        this.successMessage.set('Socio inscrito al paquete correctamente');
        this.loadEnrollments(pkg.id);
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al inscribir socio'),
    });
  }

  confirmManualPayment(enr: UserPrepaidPackage): void {
    this.http.post<any>(`${this.apiUrl}/inscripciones/${enr.id}/confirmar-pago`, {}).subscribe({
      next: () => {
        this.successMessage.set('Pago confirmado y paquete activado');
        const pkg = this.selectedPackage();
        if (pkg) this.loadEnrollments(pkg.id);
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al confirmar pago'),
    });
  }

  openSessionsView(pkg: PrepaidPackage): void {
    this.selectedPackage.set(pkg);
    this.currentView.set('sesiones');
    this.selectedSession.set(null);
    this.sessionSpots.set([]);
    this.loadSessions(pkg.id);
    this.loadEnrollments(pkg.id);
  }

  loadSessions(packageId: number): void {
    this.http.get<any>(`${this.apiUrl}/${packageId}/sesiones`).subscribe({
      next: (res) => this.sessions.set(res?.data || []),
      error: () => {},
    });
  }

  createSession(): void {
    const pkg = this.selectedPackage();
    if (!pkg || !this.newSessionDate()) return;
    this.http
      .post<any>(`${this.apiUrl}/${pkg.id}/sesiones`, {
        session_date: this.newSessionDate(),
        start_time: pkg.start_time,
        end_time: pkg.end_time,
      })
      .subscribe({
        next: () => {
          this.successMessage.set('Sesión programada con mapa real de lugares');
          this.loadSessions(pkg.id);
        },
        error: (err) => this.errorMessage.set(err?.error?.message || 'Error al crear sesión'),
      });
  }

  selectSession(session: PrepaidClassSession): void {
    this.selectedSession.set(session);
    this.selectedSpot.set(null);
    this.http.get<any>(`${this.apiUrl}/sesiones/${session.id}/lugares`).subscribe({
      next: (res) => {
        const data = res?.data;
        this.layoutColumns.set(data?.layout?.columnas || 5);
        this.sessionSpots.set(data?.positions || []);
      },
      error: () => {},
    });
  }

  reserveSpotManual(): void {
    const session = this.selectedSession();
    const spot = this.selectedSpot();
    const userPkgId = this.reserveUserPkgId();
    if (!session || !spot || !userPkgId) return;

    this.http
      .post<any>(`${this.apiUrl}/reservas`, {
        user_prepaid_package_id: Number(userPkgId),
        session_id: session.id,
        area_layout_position_id: spot.position_id,
      })
      .subscribe({
        next: () => {
          this.successMessage.set(`Lugar ${spot.etiqueta} reservado (-1 clase)`);
          this.selectSession(session);
          const pkg = this.selectedPackage();
          if (pkg) this.loadEnrollments(pkg.id);
        },
        error: (err) => this.errorMessage.set(err?.error?.message || 'Error al reservar lugar'),
      });
  }

  cancelSpotManual(reservationId: number): void {
    const session = this.selectedSession();
    this.http.post<any>(`${this.apiUrl}/reservas/${reservationId}/cancelar`, {}).subscribe({
      next: () => {
        this.successMessage.set('Reserva cancelada (+1 clase devuelta al saldo)');
        if (session) this.selectSession(session);
        const pkg = this.selectedPackage();
        if (pkg) this.loadEnrollments(pkg.id);
      },
      error: (err) => this.errorMessage.set(err?.error?.message || 'Error al cancelar'),
    });
  }

  markAttendanceManual(reservationId: number): void {
    const session = this.selectedSession();
    this.http
      .post<any>(`${this.apiUrl}/reservas/${reservationId}/asistencia`, {
        attendance_method: 'manual',
      })
      .subscribe({
        next: () => {
          this.successMessage.set('Asistencia marcada manualmente');
          if (session) this.selectSession(session);
        },
        error: (err) => this.errorMessage.set(err?.error?.message || 'Error al marcar asistencia'),
      });
  }
}
