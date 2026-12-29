import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NgSelectModule } from '@ng-select/ng-select';
import { environment } from '../../../../environments/environment';
import {
  AreaLayoutSpot,
  PrepaidClassSession,
  PrepaidLedgerItem,
  PrepaidPackage,
  UserPrepaidPackage,
} from './prepaid-class.model';
import { PrepaidInscribirWizardComponent } from './inscribir-wizard/prepaid-inscribir-wizard';
import { InstructorRequestReviewModalComponent } from '../shared/instructor-request-review-modal/instructor-request-review-modal.component';

@Component({
  selector: 'app-deportivo-clases-prepagadas',
  standalone: true,
  imports: [CommonModule, FormsModule, NgSelectModule, PrepaidInscribirWizardComponent, InstructorRequestReviewModalComponent],
  templateUrl: './deportivo-clases-prepagadas.html',
  styleUrls: ['./deportivo-clases-prepagadas.scss'],
})
export class DeportivoClasesPrepagadasComponent implements OnInit {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/deportivo/clases-prepagadas`;

  // Vistas: 'listado' | 'inscritos' | 'sesiones'
  currentView = signal<'listado' | 'inscritos' | 'sesiones'>('listado');
  loading = signal(false);
  loadingEnrollments = signal(false);
  saving = signal(false);
  successMessage = signal<string | null>(null);
  errorMessage = signal<string | null>(null);
  modalError = signal<string | null>(null);

  // Catálogos
  packages = signal<PrepaidPackage[]>([]);
  actividades = signal<any[]>([]);
  locations = signal<any[]>([]);
  areas = signal<any[]>([]);
  instructors = signal<any[]>([]);

  // Filtros de listado (idénticos a Clínicas)
  searchTerm = signal('');
  selectedActivity = signal<number | string>('');
  selectedLocation = signal<number | string>('');
  selectedStatus = signal<string>('');

  // Filtros de Padrón de Inscritos (idénticos a Clínicas)
  enrolledSearch = signal('');
  enrolledPaymentFilter = signal<string>('');
  qrModalEnrollment = signal<UserPrepaidPackage | null>(null);
  ledgerModalEnrollment = signal<UserPrepaidPackage | null>(null);
  ledgerItems = signal<PrepaidLedgerItem[]>([]);

  // Selección activa
  selectedPackage = signal<PrepaidPackage | null>(null);
  enrollments = signal<UserPrepaidPackage[]>([]);
  sessions = signal<PrepaidClassSession[]>([]);
  selectedSession = signal<PrepaidClassSession | null>(null);
  sessionSpots = signal<AreaLayoutSpot[]>([]);
  layoutColumns = signal<number>(5);
  selectedSpot = signal<AreaLayoutSpot | null>(null);

  // Modal Crear / Editar Paquete
  showCreateModal = signal(false);
  isEditing = signal(false);
  editingId = signal<number | null>(null);
  formName = signal('');
  formDescription = signal('');
  formActivityId = signal<number | null>(null);
  formLocationId = signal<number | null>(null);
  formAreaId = signal<number | null>(null);
  formInstructorId = signal<number | null>(null);
  formStartTime = signal('09:00');
  formEndTime = signal('10:00');
  formValidityDays = signal<number>(45);
  formPricePerClass = signal<number>(280);
  formIsActive = signal<boolean>(true);
  selectedDays = signal<string[]>(['Lu', 'Mi', 'Vi']);
  readonly allDays = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  // Modal Wizard Inscribir Socio (4 pasos)
  showEnrollModal = signal(false);

  // Nueva sesión y reserva manual
  newSessionDate = signal('');
  reserveUserPkgId = signal<number | null>(null);

  filteredEnrollments = computed(() => {
    const q = this.enrolledSearch().trim().toLowerCase();
    const pf = this.enrolledPaymentFilter();
    return this.enrollments().filter((e) => {
      if (pf && e.payment_status !== pf) return false;
      if (!q) return true;
      return (
        (e.full_name || '').toLowerCase().includes(q) ||
        (e.entityid || '').toLowerCase().includes(q) ||
        (e.membership_number || '').toLowerCase().includes(q) ||
        (e.ns_sales_order_id || '').toLowerCase().includes(q) ||
        String(e.socio_id).includes(q)
      );
    });
  });

  inscritosKpis = computed(() => {
    const list = this.enrollments();
    return {
      total: list.length,
      clasesRestantes: list.reduce((s, e) => s + Number(e.remaining_classes || 0), 0),
      clasesTotales: list.reduce((s, e) => s + Number(e.total_classes || 0), 0),
      recaudacion: list
        .filter((e) => e.payment_status === 'paid')
        .reduce((s, e) => s + Number(e.total_amount || 0), 0),
      pendientes: list.filter((e) => e.payment_status === 'pending').length,
    };
  });

  filteredPackages = computed(() => {
    const q = this.searchTerm().trim().toLowerCase();
    const actFilter = this.selectedActivity();
    const locFilter = this.selectedLocation();
    const stFilter = this.selectedStatus();

    return this.packages().filter((p) => {
      if (actFilter !== '' && actFilter !== null && Number(p.activity_id) !== Number(actFilter)) {
        return false;
      }
      if (locFilter !== '' && locFilter !== null && Number(p.location_id) !== Number(locFilter)) {
        return false;
      }
      if (stFilter === 'active' && !p.is_active) return false;
      if (stFilter === 'inactive' && !!p.is_active) return false;

      if (!q) return true;
      const profName = this.getInstructorFullName(p).toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.actividade?.nombre || '').toLowerCase().includes(q) ||
        (p.area?.name || '').toLowerCase().includes(q) ||
        profName.includes(q)
      );
    });
  });

  kpis = computed(() => {
    const list = this.packages();
    return {
      total: list.length,
      activos: list.filter((p) => !!p.is_active).length,
      totalInscritos: list.reduce((acc, p) => acc + Number(p.enrolled_count || 0), 0),
      totalLugares: list.reduce((acc, p) => acc + Number(p.spots_count || 0), 0),
    };
  });

  // Lista enriquecida de profesores con campo displayName para ng-select
  instructorsWithLabel = computed(() =>
    this.instructors().map((u) => ({
      ...u,
      displayName: `${u.first_name || ''} ${u.last_name || ''}`.trim() || `Profesor #${u.id}`,
    }))
  );

  // Cascada 1: Location (1=HERMES, 9=GLACIAR) -> Áreas estrictamente de esa sede
  filteredAreas = computed(() => {
    const locId = this.formLocationId();
    const all = this.areas();
    if (!locId) return [];
    return all.filter((a) => Array.isArray(a.location_ids) && a.location_ids.includes(Number(locId)));
  });

  // Cascada 2: Location -> Actividades activas de esa sede
  filteredActividades = computed(() => {
    const locId = this.formLocationId();
    const all = this.actividades();
    if (!locId) return [];
    return all.filter((a: any) => !a.location_id || Number(a.location_id) === Number(locId));
  });

  // Cascada 3: Actividad -> Profesores asignados a esa actividad
  filteredInstructors = computed(() => {
    const actId = this.formActivityId();
    const all = this.instructorsWithLabel();
    if (!actId) return [];
    const act = this.actividades().find((a) => Number(a.id) === Number(actId));
    const ids: number[] = act?.profesor_ids || [];
    if (!ids.length) return [];
    return all.filter((u) => ids.includes(Number(u.id)));
  });

  onActivityChange(actId: number | null): void {
    this.formActivityId.set(actId ? Number(actId) : null);
    const list = this.filteredInstructors();
    const curInst = this.formInstructorId();
    if (!list.some((u) => Number(u.id) === Number(curInst))) {
      this.formInstructorId.set(list[0]?.id ?? null);
    }
  }

  // Cascada 4: Área -> Lugares del plano
  selectedAreaInfo = computed(() => {
    const areaId = this.formAreaId();
    if (!areaId) return null;
    return this.areas().find((a) => Number(a.id) === Number(areaId)) || null;
  });

  onLocationChange(locId: number | null): void {
    this.formLocationId.set(locId ? Number(locId) : null);
    const areaList = this.filteredAreas();
    const curArea = this.formAreaId();
    if (!areaList.some((a) => Number(a.id) === Number(curArea))) {
      const conPlano = areaList.find((a) => a.has_layout);
      this.formAreaId.set(conPlano ? conPlano.id : (areaList[0]?.id ?? null));
    }
    const actList = this.filteredActividades();
    const curAct = this.formActivityId();
    if (!actList.some((a) => Number(a.id) === Number(curAct))) {
      this.onActivityChange(actList[0]?.id ?? null);
    }
  }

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
        if (!this.formLocationId() && d.locations?.length) {
          this.onLocationChange(d.locations[0].id);
        } else if (!this.formActivityId() && this.filteredActividades().length) {
          this.onActivityChange(this.filteredActividades()[0].id);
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
    this.modalError.set(null);
    this.isEditing.set(false);
    this.editingId.set(null);
    this.formName.set('');
    this.formDescription.set('');
    this.formStartTime.set('09:00');
    this.formEndTime.set('10:00');
    this.formValidityDays.set(45);
    this.formPricePerClass.set(280);
    this.formIsActive.set(true);
    this.selectedDays.set(['Lu', 'Mi', 'Vi']);
    if (this.actividades().length && !this.formActivityId()) {
      this.onActivityChange(this.actividades()[0].id);
    }
    if (this.locations().length && !this.formLocationId()) {
      this.onLocationChange(this.locations()[0].id);
    }
    this.showCreateModal.set(true);
  }

  openEditModal(pkg: PrepaidPackage): void {
    this.modalError.set(null);
    this.isEditing.set(true);
    this.editingId.set(pkg.id);
    this.formName.set(pkg.name || '');
    this.formDescription.set(pkg.description || '');
    this.formActivityId.set(Number(pkg.activity_id));
    this.formLocationId.set(Number(pkg.location_id));
    this.formAreaId.set(Number(pkg.area_id));
    this.formInstructorId.set(pkg.instructor_id ? Number(pkg.instructor_id) : null);
    this.formStartTime.set(this.formatTime(pkg.start_time));
    this.formEndTime.set(this.formatTime(pkg.end_time));
    this.formValidityDays.set(Number(pkg.validity_days || 45));
    this.formPricePerClass.set(Number(pkg.price_per_class || 0));
    this.formIsActive.set(!!pkg.is_active);

    const parsedDays = this.formatDays(pkg.days_of_week)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.selectedDays.set(parsedDays.length ? parsedDays : ['Lu', 'Mi', 'Vi']);
    this.showCreateModal.set(true);
  }

  private normalizeTimeInput(val: string): string {
    const clean = (val || '').trim();
    const match = clean.match(/^(\d{1,2}:\d{2})/);
    return match ? `${match[1]}:00` : '09:00:00';
  }

  savePackage(): void {
    this.modalError.set(null);

    if (!this.formName().trim()) {
      this.modalError.set('Por favor ingresa el nombre del paquete.');
      return;
    }
    if (!this.formActivityId()) {
      this.modalError.set('Selecciona una Actividad / Disciplina.');
      return;
    }
    if (!this.formLocationId() || !this.formAreaId()) {
      this.modalError.set('Selecciona la Sede y el Área / Salón.');
      return;
    }
    if (this.selectedDays().length === 0) {
      this.modalError.set('Selecciona al menos un día de la semana.');
      return;
    }
    if (!this.formValidityDays() || Number(this.formValidityDays()) <= 0) {
      this.modalError.set('La vigencia debe ser mayor a 0 días.');
      return;
    }

    const payload = {
      activity_id: Number(this.formActivityId()),
      location_id: Number(this.formLocationId()),
      area_id: Number(this.formAreaId()),
      instructor_id: this.formInstructorId() ? Number(this.formInstructorId()) : null,
      name: this.formName().trim(),
      description: this.formDescription().trim() || null,
      days_of_week: this.selectedDays().join(', '),
      start_time: this.normalizeTimeInput(this.formStartTime()),
      end_time: this.normalizeTimeInput(this.formEndTime()),
      validity_days: Number(this.formValidityDays()),
      price_per_class: Number(this.formPricePerClass() || 0),
      is_active: this.formIsActive() ? 1 : 0,
      sale_type_id: 5,
      ns_item_id: 3345,
    };

    this.saving.set(true);
    const req$ =
      this.isEditing() && this.editingId()
        ? this.http.put<any>(`${this.apiUrl}/${this.editingId()}`, payload)
        : this.http.post<any>(this.apiUrl, payload);

    req$.subscribe({
      next: () => {
        this.saving.set(false);
        this.showCreateModal.set(false);
        this.successMessage.set(
          this.isEditing()
            ? 'Paquete actualizado correctamente'
            : 'Paquete creado correctamente (Item NetSuite: Clínica Deportiva #3345)'
        );
        this.loadPackages();
      },
      error: (err) => {
        this.saving.set(false);
        this.modalError.set(err?.error?.message || 'Error al guardar el paquete');
      },
    });
  }

  deleteModalPackage = signal<PrepaidPackage | null>(null);
  deletingPackage = signal(false);

  deletePackage(pkg: PrepaidPackage): void {
    this.deleteModalPackage.set(pkg);
  }

  cancelDeletePackage(): void {
    if (this.deletingPackage()) return;
    this.deleteModalPackage.set(null);
  }

  confirmDeletePackage(): void {
    const pkg = this.deleteModalPackage();
    if (!pkg || this.deletingPackage()) return;

    this.deletingPackage.set(true);
    this.http.delete<any>(`${this.apiUrl}/${pkg.id}`).subscribe({
      next: () => {
        this.deletingPackage.set(false);
        this.deleteModalPackage.set(null);
        this.successMessage.set('Paquete eliminado correctamente');
        this.loadPackages();
      },
      error: (err) => {
        this.deletingPackage.set(false);
        this.deleteModalPackage.set(null);
        this.errorMessage.set(err?.error?.message || 'Error al eliminar');
      },
    });
  }

  // ── Cupones de Excepción / Reposición (Clases Prepagadas) ──────────────────
  couponsModalPkg = signal<PrepaidPackage | null>(null);
  couponsList = signal<any[]>([]);
  couponsLoading = signal(false);
  issuingCoupon = signal(false);
  couponError = signal<string | null>(null);
  couponSuccess = signal<string | null>(null);
  couponSocioQuery = '';
  couponSocioResults = signal<any[]>([]);
  couponSocioSearching = signal(false);
  couponSelectedSocio = signal<any | null>(null);
  couponStudentName = '';
  couponEmail = '';
  couponReason = '';
  private localTodayIso(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  couponDateInput = this.localTodayIso();
  couponDates = signal<string[]>([]);
  private couponSearchTimer: any = null;

  openCouponsModal(pkg: PrepaidPackage): void {
    this.couponsModalPkg.set(pkg);
    this.couponError.set(null);
    this.couponSuccess.set(null);
    this.couponSocioQuery = '';
    this.couponSocioResults.set([]);
    this.couponSelectedSocio.set(null);
    this.couponStudentName = '';
    this.couponEmail = '';
    this.couponReason = '';
    this.couponDateInput = this.localTodayIso();
    this.couponDates.set([this.couponDateInput]);
    this.loadCouponsForPackage(pkg.id);
  }

  closeCouponsModal(): void {
    this.couponsModalPkg.set(null);
    this.couponSocioResults.set([]);
    this.couponSelectedSocio.set(null);
  }

  onCouponSocioSearch(term: string): void {
    this.couponSocioQuery = term;
    const q = (term || '').trim();
    if (this.couponSearchTimer) clearTimeout(this.couponSearchTimer);
    if (q.length < 2) {
      this.couponSocioResults.set([]);
      this.couponSocioSearching.set(false);
      return;
    }
    this.couponSocioSearching.set(true);
    this.couponSearchTimer = setTimeout(() => {
      const searchUrl = `${environment.apiUrl}/deportivo/clinicas/socios/buscar?q=${encodeURIComponent(q)}`;
      this.http.get<{ success: boolean; data: any[] }>(searchUrl).subscribe({
        next: (res) => {
          this.couponSocioSearching.set(false);
          this.couponSocioResults.set(Array.isArray(res?.data) ? res.data : []);
        },
        error: () => {
          this.couponSocioSearching.set(false);
          this.couponSocioResults.set([]);
        },
      });
    }, 250);
  }

  selectCouponSocio(socio: any): void {
    this.couponSelectedSocio.set(socio);
    const fullName =
      socio.full_name ||
      socio.fullname ||
      [socio.first_name, socio.last_name].filter(Boolean).join(' ').trim() ||
      `Socio #${socio.id}`;
    this.couponStudentName = fullName;
    this.couponEmail = socio.email || '';
    this.couponSocioQuery = '';
    this.couponSocioResults.set([]);
  }

  clearCouponSocio(): void {
    this.couponSelectedSocio.set(null);
    this.couponStudentName = '';
    this.couponEmail = '';
  }

  loadCouponsForPackage(pkgId: number): void {
    this.couponsLoading.set(true);
    this.http.get<any>(`${this.apiUrl}/${pkgId}/cupones`).subscribe({
      next: (res) => {
        this.couponsLoading.set(false);
        this.couponsList.set(Array.isArray(res?.data) ? res.data : []);
      },
      error: () => {
        this.couponsLoading.set(false);
        this.couponsList.set([]);
      },
    });
  }

  addCouponDate(): void {
    const d = (this.couponDateInput || '').trim();
    if (!d) return;
    if (!this.couponDates().includes(d)) {
      this.couponDates.set([...this.couponDates(), d].sort());
    }
  }

  removeCouponDate(d: string): void {
    this.couponDates.set(this.couponDates().filter((x) => x !== d));
  }

  issuePrepaidCoupon(): void {
    const pkg = this.couponsModalPkg();
    if (!pkg || this.issuingCoupon()) return;
    if (!this.couponStudentName.trim() || !this.couponReason.trim()) {
      this.couponError.set('Selecciona un socio (o indica el nombre del alumno) y el motivo.');
      return;
    }
    this.issuingCoupon.set(true);
    this.couponError.set(null);
    this.couponSuccess.set(null);

    const sel = this.couponSelectedSocio();
    this.http
      .post<any>(`${this.apiUrl}/${pkg.id}/cupones`, {
        target_package_id: pkg.id,
        socio_id: sel ? Number(sel.id) : null,
        student_name: this.couponStudentName.trim(),
        email: this.couponEmail.trim() || null,
        reason: this.couponReason.trim(),
        validity_type: this.couponDates().length > 0 ? 'specific_dates' : 'open',
        authorized_dates: this.couponDates(),
      })
      .subscribe({
        next: (res) => {
          this.issuingCoupon.set(false);
          const code = res?.data?.coupon_code || '';
          this.couponSuccess.set(`Cupón emitido correctamente: ${code}`);
          this.couponSelectedSocio.set(null);
          this.couponStudentName = '';
          this.couponEmail = '';
          this.couponReason = '';
          this.loadCouponsForPackage(pkg.id);
        },
        error: (err) => {
          this.issuingCoupon.set(false);
          this.couponError.set(err?.error?.message || 'Error al emitir el cupón.');
        },
      });
  }

  cancelPrepaidCoupon(couponId: number): void {
    const pkg = this.couponsModalPkg() || this.selectedPackage();
    if (!pkg) return;
    this.http.post<any>(`${this.apiUrl}/cupones/${couponId}/cancel`, {}).subscribe({
      next: () => this.loadCouponsForPackage(pkg.id),
      error: (err) => this.couponError.set(err?.error?.message || 'Error al cancelar el cupón.'),
    });
  }

  // ── Helpers visuales idénticos a Clínicas ──────────────────────────────────
  formatDays(raw?: string | null): string {
    if (!raw) return '—';
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) return arr.join(', ');
      } catch {}
    }
    return trimmed;
  }

  formatTime(raw?: string | null): string {
    if (!raw) return '09:00';
    return String(raw).substring(0, 5);
  }

  formatPrice(val: number | string | null | undefined): string {
    const num = Number(val || 0);
    return num.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  getActivityBg(pkg: PrepaidPackage): string {
    if (pkg.actividade?.color) return pkg.actividade.color;
    const n = (pkg.actividade?.nombre || '').toUpperCase();
    if (n.includes('PILATES') || n.includes('YOGA') || n.includes('BARRE')) return '#7c3aed';
    if (n.includes('NATACION') || n.includes('AQUA')) return '#0284c7';
    if (n.includes('TENIS') || n.includes('PADEL')) return '#16a34a';
    if (n.includes('DANZA') || n.includes('BALLET') || n.includes('BAILE')) return '#db2777';
    return '#2563eb';
  }

  getActivityIcon(pkg: PrepaidPackage): string {
    const n = (pkg.actividade?.nombre || '').toUpperCase();
    if (n.includes('NATACION') || n.includes('AQUA')) return 'bi-water';
    if (n.includes('DANZA') || n.includes('BALLET') || n.includes('BAILE')) return 'bi-music-note-beamed';
    if (n.includes('BOX') || n.includes('COMBAT')) return 'bi-lightning-charge-fill';
    return 'bi-ticket-perforated-fill';
  }

  getInstructorFullName(pkg: PrepaidPackage): string {
    if (!pkg.instructor) return '';
    return `${pkg.instructor.first_name || ''} ${pkg.instructor.last_name || ''}`.trim();
  }

  getInstructorInitials(pkg: PrepaidPackage): string {
    const full = this.getInstructorFullName(pkg);
    if (!full) return '—';
    const parts = full.split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'PR';
  }

  // ── Inscritos y Sesiones ───────────────────────────────────────────────────
  openEnrollmentsView(pkg: PrepaidPackage): void {
    this.selectedPackage.set(pkg);
    this.enrolledSearch.set('');
    this.enrolledPaymentFilter.set('');
    this.currentView.set('inscritos');
    this.loadEnrollments(pkg.id);
    this.loadCouponsForPackage(pkg.id);
  }

  onSwitchSelectedPackage(pkgId: number): void {
    const found = this.packages().find((p) => Number(p.id) === Number(pkgId));
    if (found) {
      this.openEnrollmentsView(found);
    }
  }

  loadEnrollments(packageId: number): void {
    this.loadingEnrollments.set(true);
    this.http.get<any>(`${this.apiUrl}/${packageId}/inscripciones`).subscribe({
      next: (res) => {
        this.enrollments.set(res?.data || []);
        this.loadingEnrollments.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Error al cargar inscritos');
        this.loadingEnrollments.set(false);
      },
    });
  }

  onWizardEnrollmentSaved(): void {
    const pkg = this.selectedPackage();
    if (pkg) {
      this.loadEnrollments(pkg.id);
      this.loadPackages();
    }
  }

  openLedgerModal(enr: UserPrepaidPackage): void {
    this.ledgerModalEnrollment.set(enr);
    this.ledgerItems.set([]);
    this.http.get<any>(`${this.apiUrl}/inscripciones/${enr.id}/ledger`).subscribe({
      next: (res) => this.ledgerItems.set(res?.data || []),
      error: () => {},
    });
  }

  copyPaymentUrl(url: string): void {
    navigator.clipboard?.writeText(url);
    this.successMessage.set('Enlace de pago Karlo Pay copiado al portapapeles');
  }

  getSocioInitials(enr: UserPrepaidPackage): string {
    const full = (enr.full_name || '').trim();
    if (!full) return 'SC';
    const parts = full.split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'SC';
  }

  getPaymentChannelLabel(channel?: string | null): string {
    const map: Record<string, string> = {
      karlopay: 'Karlo Pay',
      manual_admin: 'Alta Manual',
      recepcion: 'Caja / Recepción',
      kiosco: 'Kiosco',
    };
    return map[channel || ''] || channel || '—';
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

  layoutRows = signal<number>(0);

  sessionGridCells = computed<AreaLayoutSpot[]>(() => {
    const spots = this.sessionSpots();
    const rows = this.layoutRows();
    const cols = this.layoutColumns();
    if (rows > 0 && cols > 0 && spots.length > 0) {
      const byCoord = new Map<string, AreaLayoutSpot>();
      for (const sp of spots) {
        byCoord.set(`${sp.fila_index}:${sp.columna_index}`, sp);
      }
      const grid: AreaLayoutSpot[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const found = byCoord.get(`${r}:${c}`);
          if (found) {
            grid.push(found);
          } else {
            grid.push({
              position_id: -(r * 100 + c + 1),
              fila_index: r,
              columna_index: c,
              etiqueta: '',
              tipo: 'vacio',
              status: 'vacio',
            });
          }
        }
      }
      return grid;
    }
    return spots;
  });

  eligibleEnrollmentsForReserve = computed(() =>
    this.enrollments().filter(
      (e) =>
        e.payment_status === 'paid' &&
        (e.status === 'active' || e.status === 'active_unused') &&
        Number(e.remaining_classes || 0) > 0
    )
  );

  selectSession(session: PrepaidClassSession): void {
    this.selectedSession.set(session);
    this.selectedSpot.set(null);
    this.http.get<any>(`${this.apiUrl}/sesiones/${session.id}/lugares`).subscribe({
      next: (res) => {
        const data = res?.data;
        this.layoutRows.set(Number(data?.layout?.filas || 0));
        this.layoutColumns.set(Number(data?.layout?.columnas || 5));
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

    this.errorMessage.set(null);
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
          if (pkg) {
            this.loadSessions(pkg.id);
            this.loadEnrollments(pkg.id);
          }
        },
        error: (err) => this.errorMessage.set(err?.error?.message || 'Error al reservar lugar'),
      });
  }

  cancelSpotManual(reservationId: number): void {
    const session = this.selectedSession();
    this.errorMessage.set(null);
    this.http.post<any>(`${this.apiUrl}/reservas/${reservationId}/cancelar`, {}).subscribe({
      next: () => {
        this.successMessage.set('Reserva cancelada (+1 clase devuelta al saldo)');
        if (session) this.selectSession(session);
        const pkg = this.selectedPackage();
        if (pkg) {
          this.loadSessions(pkg.id);
          this.loadEnrollments(pkg.id);
        }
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
