import {
  Component, OnInit, OnDestroy, signal, computed, effect, ChangeDetectionStrategy, inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { environment } from '../../../../environments/environment';
import {
  ClinicItem,
  ClinicCycleItem,
  ClinicActividad,
  ClinicInstructor,
  ClinicLocation,
  ClinicArea,
  ClinicSubstitutionItem,
  ClinicEnrollmentItem,
  ClinicCouponItem,
  ClinicCausaCambio,
  ClinicChangeLogItem,
  CurrentEnrollmentsSummary
} from './clinica.model';

import { ClinicInscribirWizardComponent } from './inscribir-wizard/clinic-inscribir-wizard';

@Component({
  selector: 'app-deportivo-clinicas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, NgSelectModule, ClinicInscribirWizardComponent],
  templateUrl: './deportivo-clinicas.html',
  styleUrls: ['./deportivo-clinicas.scss']
})
export class DeportivoClinicasComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  private apiUrl = `${environment.apiUrl}/deportivo/clinicas`;
  private requestsApiUrl = `${environment.apiUrl}/deportivo/solicitudes-instructor`;

  constructor() {
    // Sincronizar clase 'modal-open' en document.body para bloquear el scroll de fondo cuando hay un modal abierto
    effect(() => {
      const isOpen = this.hasAnyModalOpen();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('modal-open', isOpen);
      }
    });
  }

  // ── Signals de Estado ──────────────────────────────────────────────────────
  clinics = signal<ClinicItem[]>([]);
  isLoading = signal<boolean>(true);
  isSaving = signal<boolean>(false);
  errorMessage = signal<string | null>(null);
  successMessage = signal<string | null>(null);

  // ── Catálogos para Formularios y Filtros ───────────────────────────────────
  actividades = signal<ClinicActividad[]>([]);
  profesores = signal<ClinicInstructor[]>([]);
  locations = signal<ClinicLocation[]>([]);
  areas = signal<ClinicArea[]>([]);
  causasCambio = signal<ClinicCausaCambio[]>([]);

  // ── Historial y Logs de Auditoría ──────────────────────────────────────────
  changeLogsList = signal<ClinicChangeLogItem[]>([]);
  isLoadingChangeLogs = signal<boolean>(false);

  // ── Filtros ───────────────────────────────────────────────────────────────
  searchTerm = signal<string>('');
  selectedStatus = signal<string>('');
  selectedActivity = signal<string>('');
  selectedLocation = signal<string>('');

  // ── Navegación de Subvistas SPA (Listado, Inscripciones Actuales, Inscritos, Check-in QR) ─
  currentView = signal<'listado' | 'inscripciones_actuales' | 'inscritos' | 'checkin'>('listado');

  // ── Vista Global de Inscripciones Actuales (Etapa 3 / RF-13) ───────────────
  currentEnrollmentsList = signal<ClinicEnrollmentItem[]>([]);
  currentEnrollmentsSummary = signal<CurrentEnrollmentsSummary>({
    total: 0,
    paid: 0,
    pending: 0,
    cancelled: 0,
    total_paid_amount: 0,
    total_pending_amount: 0
  });
  isLoadingCurrentEnrollments = signal<boolean>(false);
  globalEnrClinicId = signal<string>('');
  globalEnrStatus = signal<string>('');
  globalEnrSearch = signal<string>('');
  busyEnrollmentId = signal<number | null>(null);

  // ── Modales / Formularios de Clínica & Sustitución ──────────────────────────
  showFormModal = signal<boolean>(false);
  isEditing = signal<boolean>(false);
  selectedClinic = signal<ClinicItem | null>(null);
  isOngoingSelected = signal<boolean>(false);

  showSubstitutionModal = signal<boolean>(false);
  substitutionsList = signal<ClinicSubstitutionItem[]>([]);
  isLoadingSubstitutions = signal<boolean>(false);

  // ── Modales / Estado de Inscripciones ───────────────────────────────────────
  showEnrollmentsModal = signal<boolean>(false);
  enrollmentsList = signal<ClinicEnrollmentItem[]>([]);
  isLoadingEnrollments = signal<boolean>(false);
  enrollmentSearchTerm = signal<string>('');
  enrollmentStatusFilter = signal<string>('');

  showAddStudentModal = signal<boolean>(false);
  isSearchingSocio = signal<boolean>(false);
  isSavingEnrollment = signal<boolean>(false);
  searchSocioQuery = '';
  searchedSocios = signal<any[]>([]);
  selectedStudentPayload: any = null;
  studentEmail = '';
  studentPhone = '';
  paymentMethod = 'karlo_pay';
  couponCode = '';
  sendPaymentLink = true;

  // ── Modales / Estado de Cupones de Excepción (Sobrecupo QR) ─────────────────
  showCouponModal = signal<boolean>(false);
  isSavingCoupon = signal<boolean>(false);
  couponsList = signal<ClinicCouponItem[]>([]);
  isLoadingCoupons = signal<boolean>(false);
  busyCouponId = signal<number | null>(null);
  couponStudentName = '';
  couponSocioId: number | null = null;
  couponSourceEnrollmentId: number | null = null;
  couponEmail = '';
  couponTargetClinicId: number | null = null;
  couponReason = '';
  couponSelectedDates = signal<string[]>([]);
  couponSocioQuery = '';
  couponSocioResults = signal<any[]>([]);
  couponSocioSearching = signal<boolean>(false);
  couponSelectedSocio = signal<any | null>(null);
  private couponSearchTimer: any = null;
  calendarDays = signal<{ day: number; dateStr: string; isAvailable: boolean; isCurrentMonth: boolean }[]>([]);
  calendarMonthLabel = signal<string>('');
  calendarYear = signal<number>(new Date().getFullYear());
  calendarMonth = signal<number>(new Date().getMonth());

  // ── Modal de Código QR ─────────────────────────────────────────────────────
  showQrModal = signal<boolean>(false);
  qrData = signal<{ qrUrl: string; token: string; title: string; subtitle: string } | null>(null);

  // ── Modal y Estado de Renovación de Clínica y Separadores de Ciclo (RN-11, RN-12) ─
  showRenewModal = signal<boolean>(false);
  isRenewing = signal<boolean>(false);
  clinicToRenew = signal<ClinicItem | null>(null);
  cyclesList = signal<ClinicCycleItem[]>([]);
  selectedEnrollmentCycle = signal<string>('current');
  duplicateClinicMatch = signal<ClinicItem | null>(null);

  // Ciclo actualmente seleccionado en la vista de Inscritos ("separador de carpeta")
  selectedCycleInfo = computed<ClinicCycleItem | null>(() => {
    const cycles = this.cyclesList();
    const sel = this.selectedEnrollmentCycle();
    const clinic = this.selectedClinic();
    if (!clinic || sel === 'all') {
      return null;
    }
    const targetNum = sel === 'current'
      ? Number(clinic.current_cycle || 1)
      : Number(sel);
    return cycles.find(cy => Number(cy.cycle_number) === targetNum) || null;
  });

  // Indica si el usuario está viendo el periodo/ciclo vigente (donde sí se permite inscribir)
  isViewingCurrentCycle = computed<boolean>(() => {
    const sel = this.selectedEnrollmentCycle();
    if (sel === 'current') return true;
    if (sel === 'all') return false;
    const clinic = this.selectedClinic();
    return Number(sel) === Number(clinic?.current_cycle || 1);
  });

  // Computed que determina si hay algún modal abierto en la vista
  hasAnyModalOpen = computed(() => {
    return this.showFormModal() ||
      this.showSubstitutionModal() ||
      this.showEnrollmentsModal() ||
      this.showAddStudentModal() ||
      this.showCouponModal() ||
      this.showQrModal() ||
      this.showRenewModal() ||
      this.showInstructorRequestModal();
  });

  renewForm: FormGroup = this.fb.group({
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    price: ['', [Validators.required, Validators.min(0)]],
    max_capacity: ['', [Validators.required, Validators.min(1)]],
    status: ['upcoming', Validators.required]
  });

  // ── Días de la semana para Selector Interactivo ───────────────────────────
  readonly availableWeekDays = [
    { key: 'LUN', label: 'Lun', full: 'Lunes', initial: 'L' },
    { key: 'MAR', label: 'Mar', full: 'Martes', initial: 'M' },
    { key: 'MIE', label: 'Mié', full: 'Miércoles', initial: 'M' },
    { key: 'JUE', label: 'Jue', full: 'Jueves', initial: 'J' },
    { key: 'VIE', label: 'Vie', full: 'Viernes', initial: 'V' },
    { key: 'SAB', label: 'Sáb', full: 'Sábado', initial: 'S' },
    { key: 'DOM', label: 'Dom', full: 'Domingo', initial: 'D' },
  ];
  selectedWeekDays = signal<string[]>(['LUN', 'MAR', 'MIE', 'JUE']);

  // Formulario de Creación / Edición de Clínica
  clinicForm: FormGroup = this.fb.group({
    activity_id: ['', Validators.required],
    instructor_id: ['', Validators.required],
    location_id: ['', Validators.required],
    area_id: ['', Validators.required],
    sale_type_id: [1],
    ns_item_id: [3345],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    description: [''],
    venue_details: [''],
    days_of_week: [''],
    start_time: [''],
    end_time: [''],
    duration_minutes: [60],
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    max_capacity: [16, [Validators.required, Validators.min(1)]],
    price: [1500, [Validators.required, Validators.min(0)]],
    status: ['upcoming', Validators.required],
    reason_id: [null],
    reason_text: ['']
  });

  // Formulario de Sustitución Temporal (Modal dedicado / Historial)
  substitutionForm: FormGroup = this.fb.group({
    substitute_instructor_id: [''],
    substitute_area_id: [''],
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    reason_id: [null],
    reason: ['', [Validators.required, Validators.maxLength(255)]]
  });

  // ── KPIs Calculados Dinámicamente ─────────────────────────────────────────
  kpis = computed(() => {
    const all = this.clinics();
    return {
      total: all.length,
      enCurso: all.filter(c => c.status === 'ongoing').length,
      proximas: all.filter(c => c.status === 'upcoming').length,
      totalCupo: all.reduce((sum, c) => sum + (c.max_capacity || 0), 0)
    };
  });

  // KPIs de la vista de Inscritos (dinámicos según el Ciclo seleccionado en los separadores)
  inscritosKpis = computed(() => {
    const list = this.enrollmentsList();
    const clinic = this.selectedClinic();
    const cycleInfo = this.selectedCycleInfo();
    const sel = this.selectedEnrollmentCycle();

    // Si estamos viendo "Todos los ciclos", sumar la capacidad de todos los ciclos registrados
    const max = sel === 'all'
      ? (this.cyclesList().reduce((sum, cy) => sum + Number(cy.max_capacity || 0), 0) || (clinic?.max_capacity || 0))
      : Number(cycleInfo?.max_capacity ?? clinic?.max_capacity ?? 0);

    const precioCiclo = Number(cycleInfo?.price ?? clinic?.price ?? 0);
    const activos = list.filter(e => e.payment_status !== 'cancelled' && e.status !== 'cancelled');
    const totalRecaudado = activos
      .filter(e => e.payment_status === 'paid' || e.status === 'paid')
      .reduce((sum, e) => sum + Number(e.total_amount ?? e.amount_paid ?? 0), 0);

    const activeCoupons = this.couponsList().filter(cp => cp.status !== 'cancelled');
    const totalCupones = activeCoupons.length > 0
      ? activeCoupons.length
      : activos.filter(e => !!e.coupon_code).length;

    return {
      total: activos.length,
      capacidad: max,
      precioCiclo,
      recaudacion: totalRecaudado,
      cupones: totalCupones
    };
  });

  // Lista filtrada de inscritos por clínica (buscador + estatus de pago)
  filteredEnrollmentsList = computed(() => {
    const term = this.enrollmentSearchTerm().toLowerCase().trim();
    const st = this.enrollmentStatusFilter();
    return this.enrollmentsList().filter(e => {
      const status = e.payment_status || e.status || '';
      const matchStatus = !st || status === st;
      const matchSearch = !term ||
        (e.full_name || '').toLowerCase().includes(term) ||
        (e.member_number || '').toLowerCase().includes(term) ||
        (e.payment_reference || '').toLowerCase().includes(term) ||
        String(e.ns_sales_order_id || '').includes(term);
      return matchStatus && matchSearch;
    });
  });

  // ── Lista Filtrada ─────────────────────────────────────────────────────────
  filteredClinics = computed(() => {
    const term = this.searchTerm().toLowerCase().trim();
    const st = this.selectedStatus();
    const act = this.selectedActivity();
    const loc = this.selectedLocation();

    return this.clinics().filter(c => {
      const matchSearch = !term ||
        c.name.toLowerCase().includes(term) ||
        (c.instructor && `${c.instructor.first_name} ${c.instructor.last_name}`.toLowerCase().includes(term)) ||
        (c.description && c.description.toLowerCase().includes(term));

      const matchStatus = !st || c.status === st;
      const matchAct = !act || c.activity_id === Number(act);
      const matchLoc = !loc || c.location_id === Number(loc);

      return matchSearch && matchStatus && matchAct && matchLoc;
    });
  });

  // ── Modal de Confirmación / Rechazo de Solicitud de Instructor (?solicitud_id=N) ──
  showInstructorRequestModal = signal<boolean>(false);
  isLoadingInstructorRequest = signal<boolean>(false);
  isResolvingInstructorRequest = signal<boolean>(false);
  activeInstructorRequest = signal<any | null>(null);
  instructorReqSubstituteId = signal<number | null>(null);
  instructorReqNotes = signal<string>('');
  instructorReqError = signal<string | null>(null);

  ngOnInit(): void {
    this.setupDateListeners();
    this.loadCatalogs();
    this.loadClinics();

    this.route.queryParams.subscribe(params => {
      const solicitudId = Number(params['solicitud_id']);
      if (solicitudId > 0) {
        this.openInstructorRequestModal(solicitudId);
      }
    });
  }

  openInstructorRequestModal(solicitudId: number): void {
    this.showInstructorRequestModal.set(true);
    this.isLoadingInstructorRequest.set(true);
    this.activeInstructorRequest.set(null);
    this.instructorReqSubstituteId.set(null);
    this.instructorReqNotes.set('');
    this.instructorReqError.set(null);

    this.http.get<any>(`${this.requestsApiUrl}?status=all`).subscribe({
      next: (res) => {
        const list: any[] = res?.data || [];
        const found = list.find(r => Number(r.id) === solicitudId) || null;
        this.activeInstructorRequest.set(found);
        if (found?.assigned_substitute_id) {
          this.instructorReqSubstituteId.set(Number(found.assigned_substitute_id));
        }
        if (found?.resolution_notes) {
          this.instructorReqNotes.set(found.resolution_notes);
        }
        this.isLoadingInstructorRequest.set(false);
      },
      error: () => {
        this.isLoadingInstructorRequest.set(false);
        this.errorMessage.set('No se pudo cargar el detalle de la solicitud de cambio.');
      }
    });
  }

  closeInstructorRequestModal(): void {
    this.showInstructorRequestModal.set(false);
    this.activeInstructorRequest.set(null);
    this.instructorReqError.set(null);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { solicitud_id: null, clinic_id: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  resolveInstructorRequest(action: 'approve' | 'reject'): void {
    const req = this.activeInstructorRequest();
    if (!req || this.isResolvingInstructorRequest()) return;

    const subId = this.instructorReqSubstituteId();
    const notes = this.instructorReqNotes().trim();

    if (action === 'approve') {
      if (!subId) {
        this.instructorReqError.set('Para confirmar/autorizar debes seleccionar obligatoriamente un profesor suplente.');
        return;
      }
      if (!notes) {
        this.instructorReqError.set('Para confirmar/autorizar debes escribir las observaciones de Coordinación.');
        return;
      }
    } else if (!notes) {
      this.instructorReqError.set('Para rechazar la solicitud debes escribir obligatoriamente el motivo del rechazo.');
      return;
    }

    this.instructorReqError.set(null);
    this.isResolvingInstructorRequest.set(true);
    this.http.post<any>(`${this.requestsApiUrl}/${req.id}/resolver`, {
      action,
      substitute_instructor_id: action === 'approve' ? subId : null,
      resolution_notes: notes,
    }).subscribe({
      next: (res) => {
        this.isResolvingInstructorRequest.set(false);
        const updated = res?.data || { ...req, status: action === 'approve' ? 'approved' : 'rejected' };
        this.activeInstructorRequest.set({ ...req, ...updated });
        this.successMessage.set(
          action === 'approve'
            ? `Solicitud #${req.id} autorizada correctamente.`
            : `Solicitud #${req.id} rechazada correctamente.`
        );
        this.loadClinics();
      },
      error: (err) => {
        this.isResolvingInstructorRequest.set(false);
        this.instructorReqError.set(err?.error?.message || 'Error al resolver la solicitud.');
      }
    });
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined') {
      document.body.classList.remove('modal-open');
    }
  }

  // Sincroniza automáticamente la fecha fin cuando se selecciona o cambia la fecha inicio
  private setupDateListeners(): void {
    this.clinicForm.get('start_date')?.valueChanges.subscribe((startDateVal: string) => {
      if (!startDateVal) return;
      const endDateControl = this.clinicForm.get('end_date');
      const currentEndDate = endDateControl?.value;

      // Si la fecha fin está vacía o es anterior a la fecha de inicio seleccionada, inicializarla a la misma fecha
      if (!currentEndDate || currentEndDate < startDateVal) {
        endDateControl?.setValue(startDateVal, { emitEvent: false });
      }
    });

    // Lo mismo para el modal de sustitución
    this.substitutionForm.get('start_date')?.valueChanges.subscribe((startDateVal: string) => {
      if (!startDateVal) return;
      const endDateControl = this.substitutionForm.get('end_date');
      const currentEndDate = endDateControl?.value;

      if (!currentEndDate || currentEndDate < startDateVal) {
        endDateControl?.setValue(startDateVal, { emitEvent: false });
      }
    });

    // Auto-cálculo de duración en minutos entre start_time y end_time
    const calcDuration = () => {
      const st = this.clinicForm.get('start_time')?.value;
      const et = this.clinicForm.get('end_time')?.value;
      if (st && et) {
        const [sh, sm] = st.split(':').map(Number);
        const [eh, em] = et.split(':').map(Number);
        const startMins = sh * 60 + (sm || 0);
        const endMins = eh * 60 + (em || 0);
        if (endMins > startMins) {
          this.clinicForm.get('duration_minutes')?.setValue(endMins - startMins, { emitEvent: false });
        }
      }
    };
    this.clinicForm.get('start_time')?.valueChanges.subscribe(() => calcDuration());
    this.clinicForm.get('end_time')?.valueChanges.subscribe(() => calcDuration());

    // Detección preventiva en vivo de clínicas duplicadas al crear
    const checkDuplicate = () => {
      if (this.isEditing()) {
        this.duplicateClinicMatch.set(null);
        return;
      }
      const rawName = String(this.clinicForm.get('name')?.value || '').trim().toLowerCase();
      const actId = Number(this.clinicForm.get('activity_id')?.value || 0);
      const locId = Number(this.clinicForm.get('location_id')?.value || 0);
      if (rawName.length < 3) {
        this.duplicateClinicMatch.set(null);
        return;
      }
      const found = this.clinics().find(c => {
        const sameName = (c.name || '').trim().toLowerCase() === rawName;
        const sameAct = !actId || Number(c.activity_id) === actId;
        const sameLoc = !locId || Number(c.location_id) === locId;
        return sameName && sameAct && sameLoc;
      }) || null;
      this.duplicateClinicMatch.set(found);
    };
    this.clinicForm.get('name')?.valueChanges.subscribe(() => checkDuplicate());
    this.clinicForm.get('activity_id')?.valueChanges.subscribe(() => checkDuplicate());
    this.clinicForm.get('location_id')?.valueChanges.subscribe(() => checkDuplicate());
  }

  selectedFormActivityId = signal<number | null>(null);
  selectedFormLocationId = signal<number | null>(null);
  private actividadProfesorIds = new Map<number, number[]>();
  private actividadLocationId = new Map<number, number>();
  private areaLocationIds = new Map<number, number[]>();

  filteredActividadesForForm = computed(() => {
    const locId = this.selectedFormLocationId();
    const all = this.actividades();
    if (!locId) return [];
    return all.filter(a => {
      const aLoc = this.actividadLocationId.get(Number(a.id));
      return !aLoc || aLoc === Number(locId);
    });
  });

  filteredProfesoresForForm = computed(() => {
    const actId = this.selectedFormActivityId();
    const all = this.profesores();
    if (!actId) return [];
    const ids = this.actividadProfesorIds.get(Number(actId)) || [];
    if (!ids.length) return [];
    return all.filter(p => ids.includes(Number(p.id)));
  });

  filteredAreasForForm = computed(() => {
    const locId = this.selectedFormLocationId();
    const all = this.areas();
    if (!locId) return [];
    return all.filter(a => {
      const locs = this.areaLocationIds.get(Number(a.id)) || [];
      return locs.includes(Number(locId));
    });
  });

  // ── Cargar Catálogos Relacionales (Sede -> Área -> Actividad -> Profesor) ──
  loadCatalogs(): void {
    this.clinicForm.get('location_id')?.valueChanges.subscribe((val) => {
      const locId = val ? Number(val) : null;
      this.selectedFormLocationId.set(locId);

      const validAreas = this.filteredAreasForForm();
      const curArea = Number(this.clinicForm.get('area_id')?.value || 0);
      if (!validAreas.some(a => Number(a.id) === curArea)) {
        this.clinicForm.patchValue({ area_id: validAreas[0]?.id ?? '' }, { emitEvent: false });
      }

      const validActs = this.filteredActividadesForForm();
      const curAct = Number(this.clinicForm.get('activity_id')?.value || 0);
      if (!validActs.some(a => Number(a.id) === curAct)) {
        const nextActId = validActs[0]?.id ?? '';
        this.clinicForm.patchValue({ activity_id: nextActId }, { emitEvent: true });
      }
    });

    this.clinicForm.get('activity_id')?.valueChanges.subscribe((val) => {
      const actId = val ? Number(val) : null;
      this.selectedFormActivityId.set(actId);
      const validProfs = this.filteredProfesoresForForm();
      const curInst = Number(this.clinicForm.get('instructor_id')?.value || 0);
      if (!validProfs.some(p => Number(p.id) === curInst)) {
        this.clinicForm.patchValue({ instructor_id: validProfs[0]?.id ?? '' }, { emitEvent: false });
      }
    });

    this.http.get<{ success: boolean; data: any }>(`${environment.apiUrl}/deportivo/clases-prepagadas/form-data`).subscribe({
      next: (res) => {
        const d = res?.data || {};
        this.actividadProfesorIds.clear();
        this.actividadLocationId.clear();
        this.areaLocationIds.clear();

        const acts = Array.isArray(d.actividades) ? d.actividades : [];
        for (const a of acts) {
          this.actividadProfesorIds.set(Number(a.id), Array.isArray(a.profesor_ids) ? a.profesor_ids.map(Number) : []);
          if (a.location_id) {
            this.actividadLocationId.set(Number(a.id), Number(a.location_id));
          }
        }
        this.actividades.set(acts.map((a: any) => ({
          id: Number(a.id),
          nombre: a.nombre,
          icono: a.icono,
          color: a.color
        })));

        const insts = Array.isArray(d.instructors) ? d.instructors : [];
        this.profesores.set(insts.map((u: any) => ({
          id: Number(u.id),
          nombre: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.nombre || `Profesor #${u.id}`,
          first_name: u.first_name,
          last_name: u.last_name,
          email: u.email,
          specialty: u.specialty
        })));

        const locs = Array.isArray(d.locations) ? d.locations : [];
        this.locations.set(locs.map((l: any) => ({
          id: Number(l.id),
          name: l.name
        })));

        const ars = Array.isArray(d.areas) ? d.areas : [];
        for (const a of ars) {
          this.areaLocationIds.set(Number(a.id), Array.isArray(a.location_ids) ? a.location_ids.map(Number) : []);
        }
        this.areas.set(ars.map((a: any) => ({
          id: Number(a.id),
          name: a.name || a.nombre
        })));
      },
      error: () => {}
    });

    // Catálogo Oficial de Causas de Cambio / Contingencias
    this.http.get<{ success: boolean; data: ClinicCausaCambio[] }>(`${this.apiUrl}/causas-cambio`).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.causasCambio.set(res.data);
        }
      },
      error: () => {}
    });
  }

  // ── Cargar Clínicas ────────────────────────────────────────────────────────
  loadClinics(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.http.get<{ success: boolean; data: ClinicItem[] }>(this.apiUrl).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.clinics.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar clínicas:', err);
        this.errorMessage.set('No se pudo conectar con el servidor para cargar las clínicas.');
        this.isLoading.set(false);
      }
    });
  }

  // ── Helper: Obtener Sustitución Activa de una Clínica ────────────────────
  getActiveSubstitution(clinic: ClinicItem): ClinicSubstitutionItem | null {
    if (!clinic.clinic_substitutions || clinic.clinic_substitutions.length === 0) {
      return null;
    }
    const today = new Date().toISOString().substring(0, 10);
    return clinic.clinic_substitutions.find(s => 
      s.status === 'active' &&
      (!s.start_date || s.start_date <= today) &&
      (!s.end_date || s.end_date >= today)
    ) || clinic.clinic_substitutions[0] || null;
  }

  // ── CRUD: Abrir Modal Nueva Clínica ────────────────────────────────────────
  openCreateModal(): void {
    this.isEditing.set(false);
    this.selectedClinic.set(null);
    this.isOngoingSelected.set(false);
    this.duplicateClinicMatch.set(null);

    // Asegurar que los controles estén habilitados
    this.clinicForm.get('location_id')?.enable();
    this.clinicForm.get('area_id')?.enable();
    this.clinicForm.get('instructor_id')?.enable();
    this.clinicForm.get('activity_id')?.enable();

    this.clinicForm.reset({
      activity_id: '',
      instructor_id: '',
      location_id: 1, // Default HERMES
      area_id: '',
      sale_type_id: 1,
      ns_item_id: 3345,
      name: '',
      description: '',
      venue_details: '',
      days_of_week: 'Lunes a Jueves',
      start_time: '16:00',
      end_time: '17:00',
      duration_minutes: 60,
      start_date: new Date().toISOString().substring(0, 10),
      end_date: '',
      max_capacity: 16,
      price: 1500,
      status: 'upcoming'
    });
    this.selectedWeekDays.set(['LUN', 'MAR', 'MIE', 'JUE']);
    this.syncDaysOfWeekControl();
    this.showFormModal.set(true);
  }

  // ── Helpers de Selección de Días (UX/UI) ──────────────────────────────────
  toggleWeekDay(dayKey: string): void {
    const current = [...this.selectedWeekDays()];
    const idx = current.indexOf(dayKey);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(dayKey);
    }
    // Ordenar de acuerdo al orden natural de la semana (LUN..DOM)
    const sorted = this.availableWeekDays
      .map(d => d.key)
      .filter(k => current.includes(k));
    this.selectedWeekDays.set(sorted);
    this.syncDaysOfWeekControl();
  }

  isWeekDaySelected(dayKey: string): boolean {
    return this.selectedWeekDays().includes(dayKey);
  }

  private syncDaysOfWeekControl(): void {
    const selected = this.selectedWeekDays();
    if (selected.length === 0) {
      this.clinicForm.get('days_of_week')?.setValue('');
      return;
    }
    // Si coincide con presets comunes, usar el texto legible
    if (selected.length === 4 && selected.join(',') === 'LUN,MAR,MIE,JUE') {
      this.clinicForm.get('days_of_week')?.setValue('Lunes a Jueves');
    } else if (selected.length === 5 && selected.join(',') === 'LUN,MAR,MIE,JUE,VIE') {
      this.clinicForm.get('days_of_week')?.setValue('Lunes a Viernes');
    } else if (selected.length === 2 && selected.join(',') === 'SAB,DOM') {
      this.clinicForm.get('days_of_week')?.setValue('Sábados y Domingos');
    } else if (selected.length === 7) {
      this.clinicForm.get('days_of_week')?.setValue('Toda la semana');
    } else {
      const labels = selected.map(k => this.availableWeekDays.find(d => d.key === k)?.label || k);
      this.clinicForm.get('days_of_week')?.setValue(labels.join(', '));
    }
  }

  private parseDaysFromText(text: string): string[] {
    if (!text) return ['LUN', 'MAR', 'MIE', 'JUE'];
    const lower = text.toLowerCase();
    if (lower.includes('lunes a jueves')) return ['LUN', 'MAR', 'MIE', 'JUE'];
    if (lower.includes('lunes a viernes')) return ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];
    if (lower.includes('sab') && lower.includes('dom')) return ['SAB', 'DOM'];
    if (lower.includes('toda')) return this.availableWeekDays.map(d => d.key);

    const result: string[] = [];
    if (lower.includes('lun')) result.push('LUN');
    if (lower.includes('mar')) result.push('MAR');
    if (lower.includes('mie') || lower.includes('mié')) result.push('MIE');
    if (lower.includes('jue')) result.push('JUE');
    if (lower.includes('vie')) result.push('VIE');
    if (lower.includes('sab') || lower.includes('sáb')) result.push('SAB');
    if (lower.includes('dom')) result.push('DOM');
    return result.length > 0 ? result : ['LUN', 'MAR', 'MIE', 'JUE'];
  }

  // ── CRUD: Abrir Modal Ver / Editar Clínica ─────────────────────────────────
  openEditModal(clinic: ClinicItem): void {
    this.isEditing.set(true);
    this.selectedClinic.set(clinic);
    this.duplicateClinicMatch.set(null);

    // Parsear días para el selector de píldoras
    const daysArr = this.parseDaysFromText(clinic.days_of_week || '');
    this.selectedWeekDays.set(daysArr);

    // RN: Si la clínica está en curso ('ongoing') o su fecha de inicio ya pasó, se bloquea toda edición (modo solo lectura / ver)
    const today = new Date().toISOString().substring(0, 10);
    const isOngoing = clinic.status === 'ongoing' || (clinic.start_date <= today && clinic.end_date >= today);
    this.isOngoingSelected.set(isOngoing);

    // Convertir el precio numérico para que se muestre limpio sin coma ni ceros raros
    const cleanPrice = clinic.price ? Number(clinic.price) : 0;

    this.clinicForm.patchValue({
      activity_id: clinic.activity_id,
      instructor_id: clinic.instructor_id,
      location_id: clinic.location_id,
      area_id: clinic.area_id,
      sale_type_id: clinic.sale_type_id || 1,
      ns_item_id: clinic.ns_item_id || 3345,
      name: clinic.name,
      description: clinic.description || '',
      venue_details: clinic.venue_details || '',
      days_of_week: clinic.days_of_week || '',
      start_time: clinic.start_time || '',
      end_time: clinic.end_time || '',
      duration_minutes: clinic.duration_minutes || 60,
      start_date: clinic.start_date,
      end_date: clinic.end_date,
      max_capacity: clinic.max_capacity,
      price: cleanPrice,
      status: clinic.status
    });

    if (isOngoing) {
      // Bloquear los campos base de programación (sede, área, profesor, fechas, cupo, precio)
      this.clinicForm.disable();
      // Pero permitir cambiar el Estado Operativo (ej. para marcar como 'completed' o 'cancelled')
      this.clinicForm.get('status')?.enable();
    } else {
      this.clinicForm.enable();
    }

    this.showFormModal.set(true);
  }

  closeFormModal(): void {
    this.showFormModal.set(false);
    this.duplicateClinicMatch.set(null);
  }

  // Cierra el modal de creación y abre directamente la reactivación de la clínica existente
  reactivateExistingClinicFromDuplicate(existing?: ClinicItem | null): void {
    const target = existing || this.duplicateClinicMatch();
    if (!target) return;
    const formVal = this.clinicForm.getRawValue();
    this.showFormModal.set(false);
    this.duplicateClinicMatch.set(null);
    this.openRenewModal(target);
    // Si el usuario ya había capturado nuevas fechas en el formulario, prellenarlas en la renovación
    if (formVal.start_date && formVal.end_date && formVal.start_date > target.start_date) {
      this.renewForm.patchValue({
        start_date: formVal.start_date,
        end_date: formVal.end_date,
        price: formVal.price ?? target.price,
        max_capacity: formVal.max_capacity ?? target.max_capacity
      });
    }
  }

  // ── CRUD: Guardar Clínica (Create o Update) ────────────────────────────────
  saveClinic(forceCreate: boolean = false): void {
    if (this.clinicForm.invalid) {
      this.clinicForm.markAllAsTouched();
      return;
    }

    this.isSaving.set(true);
    // getRawValue() incluye campos deshabilitados (location_id, area_id, instructor_id)
    const formVal = {
      ...this.clinicForm.getRawValue(),
      ...(forceCreate ? { force_create: true } : {})
    };

    if (this.isEditing() && this.selectedClinic()) {
      const clinicId = this.selectedClinic()!.id;
      this.http.put<{ success: boolean; message: string; data: ClinicItem }>(`${this.apiUrl}/${clinicId}`, formVal).subscribe({
        next: () => {
          this.isSaving.set(false);
          this.showFormModal.set(false);
          this.triggerSuccess('Clínica actualizada exitosamente');
          this.loadClinics();
        },
        error: (err) => {
          this.isSaving.set(false);
          alert(err.error?.message || 'Error al actualizar la clínica');
        }
      });
    } else {
      this.http.post<{ success: boolean; message: string; data: ClinicItem }>(this.apiUrl, formVal).subscribe({
        next: () => {
          this.isSaving.set(false);
          this.showFormModal.set(false);
          this.duplicateClinicMatch.set(null);
          this.triggerSuccess('Clínica creada exitosamente');
          this.loadClinics();
        },
        error: (err) => {
          this.isSaving.set(false);
          if (err.status === 409 && err.error?.existing_clinic) {
            const existing: ClinicItem = err.error.existing_clinic;
            this.duplicateClinicMatch.set(existing);
            return;
          }
          alert(err.error?.message || 'Error al crear la clínica');
        }
      });
    }
  }

  // ── CRUD: Eliminar Clínica (Soft Delete) ───────────────────────────────────
  deleteClinic(clinic: ClinicItem): void {
    if (!confirm(`¿Estás seguro de eliminar la clínica "${clinic.name}"? Esta acción retirará la clínica de la cartelera activa.`)) {
      return;
    }

    this.http.delete<{ success: boolean; message: string }>(`${this.apiUrl}/${clinic.id}`).subscribe({
      next: () => {
        this.triggerSuccess('Clínica eliminada correctamente');
        this.loadClinics();
      },
      error: (err) => {
        alert(err.error?.message || 'No fue posible eliminar la clínica');
      }
    });
  }

  // Pestaña activa en Modal Operativo (bi-person-fill-gear): 'sustitucion' | 'renovacion' | 'logs'
  activeOperationalTab = signal<'sustitucion' | 'renovacion' | 'logs'>('sustitucion');

  // ── SUSTITUCIONES Y GESTIÓN OPERATIVA: Abrir Modal y Listar ────────────────
  openSubstitutionModal(clinic: ClinicItem, defaultTab: 'sustitucion' | 'renovacion' | 'logs' = 'sustitucion'): void {
    this.selectedClinic.set(clinic);
    this.activeOperationalTab.set(defaultTab);
    this.substitutionForm.reset({
      substitute_instructor_id: '',
      substitute_area_id: '',
      start_date: clinic.start_date,
      end_date: clinic.end_date,
      reason_id: null,
      reason: ''
    });

    this.initRenewForm(clinic);
    this.showSubstitutionModal.set(true);
    this.loadSubstitutions(clinic.id);
    this.loadCycles(clinic.id);
    this.loadChangeLogs(clinic.id);
  }

  loadChangeLogs(clinicId: number): void {
    this.isLoadingChangeLogs.set(true);
    this.http.get<{ success: boolean; data: ClinicChangeLogItem[] }>(`${this.apiUrl}/${clinicId}/change-logs`).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.changeLogsList.set(res.data);
        }
        this.isLoadingChangeLogs.set(false);
      },
      error: () => {
        this.isLoadingChangeLogs.set(false);
      }
    });
  }

  initRenewForm(clinic: ClinicItem): void {
    this.clinicToRenew.set(clinic);

    // Calcular fechas sugeridas: siguiente mes a partir de su end_date
    let suggestedStart = '';
    let suggestedEnd = '';
    if (clinic.end_date) {
      const parts = clinic.end_date.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const nextMonth = month === 12 ? 1 : month + 1;
        const nextYear = month === 12 ? year + 1 : year;
        const mStr = nextMonth < 10 ? `0${nextMonth}` : `${nextMonth}`;
        suggestedStart = `${nextYear}-${mStr}-01`;
        const lastDay = new Date(nextYear, nextMonth, 0).getDate();
        suggestedEnd = `${nextYear}-${mStr}-${lastDay < 10 ? '0' + lastDay : lastDay}`;
      }
    }

    this.renewForm.patchValue({
      start_date: suggestedStart,
      end_date: suggestedEnd,
      price: clinic.price,
      max_capacity: clinic.max_capacity,
      status: 'upcoming'
    });
  }

  closeSubstitutionModal(): void {
    this.showSubstitutionModal.set(false);
  }

  loadSubstitutions(clinicId: number): void {
    this.isLoadingSubstitutions.set(true);
    this.http.get<{ success: boolean; data: ClinicSubstitutionItem[] }>(`${this.apiUrl}/${clinicId}/sustituciones`).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.substitutionsList.set(res.data);
        }
        this.isLoadingSubstitutions.set(false);
      },
      error: () => {
        this.isLoadingSubstitutions.set(false);
      }
    });
  }

  // ── SUSTITUCIONES: Registrar Suplencia de Instructor o Área ────────────────
  saveSubstitution(): void {
    if (this.substitutionForm.invalid) {
      this.substitutionForm.markAllAsTouched();
      return;
    }

    const formVal = this.substitutionForm.value;
    if (!formVal.substitute_instructor_id && !formVal.substitute_area_id) {
      alert('Debes seleccionar al menos un profesor sustituto o un área física de sustitución.');
      return;
    }

    const clinicId = this.selectedClinic()!.id;
    this.isSaving.set(true);

    this.http.post<{ success: boolean; message: string; data: ClinicSubstitutionItem }>(`${this.apiUrl}/${clinicId}/sustituciones`, formVal).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.triggerSuccess('Sustitución registrada y notificaciones preparadas');
        this.substitutionForm.reset({
          substitute_instructor_id: '',
          substitute_area_id: '',
          start_date: this.selectedClinic()!.start_date,
          end_date: this.selectedClinic()!.end_date,
          reason_id: null,
          reason: ''
        });
        this.loadSubstitutions(clinicId);
        this.loadChangeLogs(clinicId);
        this.loadClinics();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert(err.error?.message || 'Error al guardar la sustitución');
      }
    });
  }

  // ── SUSTITUCIONES: Cancelar Sustitución Activa ──────────────────────────────
  cancelSubstitution(sub: ClinicSubstitutionItem): void {
    if (!confirm('¿Deseas cancelar anticipadamente esta sustitución?')) {
      return;
    }

    this.http.patch<{ success: boolean }>(`${this.apiUrl}/sustituciones/${sub.id}/cancel`, {}).subscribe({
      next: () => {
        this.triggerSuccess('Sustitución cancelada correctamente');
        if (this.selectedClinic()) {
          this.loadSubstitutions(this.selectedClinic()!.id);
        }
        this.loadClinics();
      },
      error: () => {
        alert('No fue posible cancelar la sustitución');
      }
    });
  }

  // ── Helpers Visuales y UX ──────────────────────────────────────────────────
  private triggerSuccess(msg: string): void {
    this.successMessage.set(msg);
    setTimeout(() => this.successMessage.set(null), 4000);
  }

  private triggerError(msg: string): void {
    this.errorMessage.set(msg);
    setTimeout(() => this.errorMessage.set(null), 5000);
  }

  getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'ongoing':   return 'bg-success-subtle text-success border-success-subtle';
      case 'upcoming':  return 'bg-warning-subtle text-warning-emphasis border-warning-subtle';
      case 'completed': return 'bg-secondary-subtle text-secondary border-secondary-subtle';
      case 'cancelled': return 'bg-danger-subtle text-danger border-danger-subtle';
      default:          return 'bg-light text-muted border';
    }
  }

  getStatusLabel(status: string): string {
    switch (status) {
      case 'ongoing':   return 'En Curso';
      case 'upcoming':  return 'Próxima';
      case 'completed': return 'Finalizada';
      case 'cancelled': return 'Cancelada';
      default:          return 'Borrador';
    }
  }

  getChangeTypeBadgeClass(type: string): string {
    switch (type) {
      case 'date_change':       return 'bg-info-subtle text-info-emphasis border border-info-subtle';
      case 'instructor_change': return 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
      case 'area_change':       return 'bg-primary-subtle text-primary border border-primary-subtle';
      case 'renewal':           return 'bg-success-subtle text-success border border-success-subtle';
      case 'status_change':     return 'bg-secondary-subtle text-secondary border border-secondary-subtle';
      default:                  return 'bg-light text-dark border';
    }
  }

  getChangeTypeLabel(type: string): string {
    switch (type) {
      case 'date_change':       return 'Cambio de Fechas';
      case 'instructor_change': return 'Cambio de Profesor';
      case 'area_change':       return 'Cambio de Área / Cancha';
      case 'renewal':           return 'Renovación de Ciclo';
      case 'status_change':     return 'Cambio de Estado';
      default:                  return type;
    }
  }

  formatJsonLog(val: any): string {
    if (!val) return '—';
    if (typeof val === 'string') {
      try {
        const parsed = JSON.parse(val);
        return JSON.stringify(parsed);
      } catch {
        return val;
      }
    }
    return JSON.stringify(val);
  }

  getActivityIcon(name?: string): string {
    if (!name) return 'bi-award-fill';
    const n = name.toLowerCase();
    if (n.includes('tenis')) return 'bi-circle-fill';
    if (n.includes('natac')) return 'bi-water';
    if (n.includes('padel') || n.includes('pádel')) return 'bi-grid-fill';
    if (n.includes('fut')) return 'bi-dribbble';
    if (n.includes('baile') || n.includes('danza')) return 'bi-music-note-beamed';
    return 'bi-trophy-fill';
  }

  getActivityBg(name?: string): string {
    if (!name) return '#2563eb';
    const n = name.toLowerCase();
    if (n.includes('tenis')) return '#16a34a';
    if (n.includes('natac')) return '#0284c7';
    if (n.includes('padel') || n.includes('pádel')) return '#d97706';
    if (n.includes('danza')) return '#ec4899';
    return '#6366f1';
  }

  // ── Formateador de Precios (Evita números con decimales excesivos o mal representados) ─
  formatPrice(price: string | number | undefined | null): string {
    if (price === undefined || price === null || price === '') return '0.00';
    const num = Number(price);
    if (isNaN(num)) return String(price);
    return num.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // NAVEGACIÓN Y GESTIÓN DE VISTAS (LISTADO, INSCRITOS, CHECK-IN / ESCÁNER QR)
  // ═══════════════════════════════════════════════════════════════════════════

  irAListado(): void {
    this.currentView.set('listado');
    this.loadClinics();
  }

  irAInscripcionesActuales(): void {
    this.currentView.set('inscripciones_actuales');
    this.loadCurrentEnrollments();
  }

  loadCurrentEnrollments(): void {
    this.isLoadingCurrentEnrollments.set(true);
    const params: string[] = [];
    if (this.globalEnrClinicId()) {
      params.push(`clinic_id=${encodeURIComponent(this.globalEnrClinicId())}`);
    }
    if (this.globalEnrStatus()) {
      params.push(`payment_status=${encodeURIComponent(this.globalEnrStatus())}`);
    }
    if (this.globalEnrSearch().trim()) {
      params.push(`search=${encodeURIComponent(this.globalEnrSearch().trim())}`);
    }
    const qs = params.length > 0 ? `?${params.join('&')}` : '';

    this.http.get<{
      success: boolean;
      data: ClinicEnrollmentItem[];
      summary?: CurrentEnrollmentsSummary;
    }>(`${this.apiUrl}/inscripciones/actuales${qs}`).subscribe({
      next: res => {
        this.isLoadingCurrentEnrollments.set(false);
        if (res.success && res.data) {
          this.currentEnrollmentsList.set(res.data);
          if (res.summary) {
            this.currentEnrollmentsSummary.set(res.summary);
          }
        }
      },
      error: err => {
        this.isLoadingCurrentEnrollments.set(false);
        this.triggerError('Error cargando inscripciones actuales: ' + (err.error?.message || err.message));
      }
    });
  }

  getPaymentMethodLabel(method?: string): string {
    switch (method) {
      case 'karlo_pay':     return 'Karlo Pay';
      case 'cash_register':
      case 'cash':          return 'Efectivo / Caja';
      case 'pos_terminal':
      case 'terminal':      return 'Terminal Física';
      case 'bank_transfer':
      case 'transfer':      return 'Transferencia SPEI';
      case 'complimentary': return 'Cortesía ($0)';
      default:              return method || '—';
    }
  }

  irACheckin(clinic?: ClinicItem): void {
    if (clinic) {
      this.selectedClinic.set(clinic);
    }
    this.scanSimulationResult.set(null);
    this.currentView.set('checkin');
  }

  // Simulación y validación de Check-in en campo con QR
  scanSimulationResult = signal<{ type: 'ok' | 'pendiente' | 'invalido'; message: string; details?: any } | null>(null);

  simularEscaneoQR(tipo: 'ok' | 'pendiente' | 'invalido'): void {
    const clinic = this.selectedClinic();
    if (tipo === 'ok') {
      this.scanSimulationResult.set({
        type: 'ok',
        message: '¡Acceso Concedido!',
        details: {
          alumno: 'Socio Activo (Inscripción Verificada)',
          clinica: clinic?.name || 'Clínica Deportiva',
          estado: 'Pagado / Cupón Válido',
          codigo: 'CLINIC-TKT-VERIFIED-2026'
        }
      });
    } else if (tipo === 'pendiente') {
      this.scanSimulationResult.set({
        type: 'pendiente',
        message: 'Acceso Denegado: Pago Pendiente',
        details: {
          alumno: 'Socio con orden generada en NetSuite',
          clinica: clinic?.name || 'Clínica Deportiva',
          estado: 'Pendiente de Pago en Karlo Pay / Caja',
          codigo: 'CLINIC-TKT-PENDING'
        }
      });
    } else {
      this.scanSimulationResult.set({
        type: 'invalido',
        message: 'Código QR Inválido o No Perteneciente a esta Clínica',
        details: {
          error: 'No se encontró registro de inscripción asociado al token escaneado.'
        }
      });
    }
  }

  cerrarResultadoEscaneo(): void {
    this.scanSimulationResult.set(null);
  }

  // Navegación a la vista de Inscritos con soporte opcional para abrir un ciclo específico ("separador de carpeta")
  irAInscritos(clinic: ClinicItem, targetCycle?: string | number): void {
    this.selectedClinic.set(clinic);
    this.currentView.set('inscritos');
    const currentCycleNum = Number(clinic.current_cycle || 1);
    const cycleVal = (targetCycle !== undefined && targetCycle !== null)
      ? (Number(targetCycle) === currentCycleNum ? 'current' : String(targetCycle))
      : 'current';
    this.selectedEnrollmentCycle.set(cycleVal);
    this.enrollmentSearchTerm.set('');
    this.enrollmentStatusFilter.set('');
    this.loadEnrollments(clinic.id, cycleVal);
    this.loadCycles(clinic.id);
    this.loadCoupons(clinic.id);
  }

  // Selector rápido para cambiar de Clínica sin regresar al listado principal
  onSwitchSelectedClinic(clinicId: number | string): void {
    const idNum = Number(clinicId);
    const found = this.clinics().find(c => Number(c.id) === idNum);
    if (found) {
      this.irAInscritos(found, 'current');
    }
  }

  // Verifica si una pestaña de ciclo está activa en la barra de separadores
  isCycleTabActive(cycleNumber: number): boolean {
    const sel = this.selectedEnrollmentCycle();
    if (sel === 'all') return false;
    if (sel === 'current') {
      return Number(cycleNumber) === Number(this.selectedClinic()?.current_cycle || 1);
    }
    return Number(sel) === Number(cycleNumber);
  }

  // Seleccionar una pestaña de ciclo específica
  selectCycleTab(cycleNumber: number | 'all'): void {
    if (cycleNumber === 'all') {
      this.onEnrollmentCycleChange('all');
      return;
    }
    const currentNum = Number(this.selectedClinic()?.current_cycle || 1);
    const val = Number(cycleNumber) === currentNum ? 'current' : String(cycleNumber);
    this.onEnrollmentCycleChange(val);
  }

  // Navegar al ciclo anterior o siguiente con flechas ◀ / ▶
  stepEnrollmentCycle(direction: 'older' | 'newer'): void {
    const cycles = this.cyclesList(); // ordenados de mayor a menor cycle_number
    if (cycles.length <= 1) return;
    const sel = this.selectedEnrollmentCycle();
    const currentNum = sel === 'current' || sel === 'all'
      ? Number(this.selectedClinic()?.current_cycle || cycles[0].cycle_number)
      : Number(sel);
    const idx = cycles.findIndex(c => Number(c.cycle_number) === currentNum);
    if (idx === -1) return;
    // cycles[0] = más reciente, cycles[length-1] = Ciclo 1 más antiguo
    const nextIdx = direction === 'older' ? idx + 1 : idx - 1;
    if (nextIdx >= 0 && nextIdx < cycles.length) {
      this.selectCycleTab(cycles[nextIdx].cycle_number);
    }
  }

  canStepCycle(direction: 'older' | 'newer'): boolean {
    const cycles = this.cyclesList();
    if (cycles.length <= 1 || this.selectedEnrollmentCycle() === 'all') return false;
    const sel = this.selectedEnrollmentCycle();
    const currentNum = sel === 'current'
      ? Number(this.selectedClinic()?.current_cycle || cycles[0].cycle_number)
      : Number(sel);
    const idx = cycles.findIndex(c => Number(c.cycle_number) === currentNum);
    if (idx === -1) return false;
    return direction === 'older' ? (idx + 1 < cycles.length) : (idx - 1 >= 0);
  }

  // Desde la tabla de Historial de Ciclos en el Modal Operativo, saltar directo a los inscritos de ese ciclo
  viewCycleEnrollmentsFromModal(cycleNumber: number): void {
    const clinic = this.selectedClinic();
    if (!clinic) return;
    this.closeSubstitutionModal();
    this.irAInscritos(clinic, cycleNumber);
  }

  // Etiqueta corta de mes/periodo para cada pestaña de ciclo (ej. "Mar 2027")
  formatCyclePeriodShort(startDate?: string, endDate?: string): string {
    if (!startDate) return '';
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const sParts = startDate.substring(0, 10).split('-');
    if (sParts.length < 3) return startDate;
    const sYear = sParts[0];
    const sMonth = months[parseInt(sParts[1], 10) - 1] || sParts[1];
    if (!endDate) return `${sMonth} ${sYear}`;
    const eParts = endDate.substring(0, 10).split('-');
    if (eParts.length < 3) return `${sMonth} ${sYear}`;
    const eMonth = months[parseInt(eParts[1], 10) - 1] || eParts[1];
    const eYear = eParts[0];
    if (sMonth === eMonth && sYear === eYear) {
      return `${sMonth} ${sYear}`;
    }
    return sYear === eYear ? `${sMonth}–${eMonth} ${sYear}` : `${sMonth} ${sYear}–${eMonth} ${eYear}`;
  }

  loadCycles(clinicId: number): void {
    this.http.get<{ success: boolean; data: ClinicCycleItem[] }>(`${this.apiUrl}/${clinicId}/cycles`)
      .subscribe({
        next: res => {
          if (res.success && res.data) {
            this.cyclesList.set(res.data);
          }
        },
        error: () => {}
      });
  }

  onEnrollmentCycleChange(cycleVal: string): void {
    this.selectedEnrollmentCycle.set(cycleVal);
    const clinic = this.selectedClinic();
    if (clinic) {
      this.loadEnrollments(clinic.id, cycleVal);
    }
  }

  loadEnrollments(clinicId: number, cycle: string = 'current'): void {
    this.isLoadingEnrollments.set(true);
    const cycleQuery = cycle ? `?cycle=${cycle}` : '';
    this.http.get<{ success: boolean; data: ClinicEnrollmentItem[] }>(`${this.apiUrl}/${clinicId}/inscripciones${cycleQuery}`)
      .subscribe({
        next: res => {
          this.isLoadingEnrollments.set(false);
          if (res.success && res.data) {
            this.enrollmentsList.set(res.data);
          }
        },
        error: err => {
          this.isLoadingEnrollments.set(false);
          this.triggerError('Error cargando la lista de inscritos: ' + (err.error?.message || err.message));
        }
      });
  }

  // Recargar inscritos + contadores por ciclo tras guardar una nueva inscripción desde el wizard
  onWizardEnrollmentSaved(): void {
    const clinic = this.selectedClinic();
    if (clinic) {
      this.selectedEnrollmentCycle.set('current');
      this.loadEnrollments(clinic.id, 'current');
      this.loadCycles(clinic.id);
    }
    this.loadClinics();
  }

  // ── Gestión de Renovación de Clínica (Unificada en Modal Operativo) ───────────
  openRenewModal(clinic: ClinicItem): void {
    this.openSubstitutionModal(clinic, 'renovacion');
  }

  closeRenewModal(): void {
    this.showRenewModal.set(false);
  }

  submitRenew(): void {
    if (this.renewForm.invalid) {
      this.renewForm.markAllAsTouched();
      return;
    }

    const clinic = this.clinicToRenew();
    if (!clinic) return;

    this.isRenewing.set(true);
    const payload = this.renewForm.value;

    this.http.post<{ success: boolean; message: string; data: any }>(`${this.apiUrl}/${clinic.id}/renew`, payload)
      .subscribe({
        next: res => {
          this.isRenewing.set(false);
          if (res.success) {
            this.triggerSuccess(res.message || 'Clínica reactivada exitosamente para el nuevo periodo (sin duplicar en listado)');
            const updatedClinic = res.data?.clinic || res.data;
            if (updatedClinic && updatedClinic.id) {
              const merged = { ...clinic, ...updatedClinic };
              this.selectedClinic.set(merged);
              this.initRenewForm(merged);
            }
            this.closeRenewModal();
            this.closeSubstitutionModal();
            this.loadCycles(clinic.id);
            this.loadChangeLogs(clinic.id);
            this.loadClinics();
            if (this.currentView() === 'inscritos') {
              this.selectedEnrollmentCycle.set('current');
              this.loadEnrollments(clinic.id, 'current');
            }
          } else {
            this.triggerError(res.message || 'No fue posible renovar la clínica');
          }
        },
        error: err => {
          this.isRenewing.set(false);
          this.triggerError(err.error?.message || 'Error al renovar la clínica');
        }
      });
  }

  openAddStudentModal(): void {
    if (!this.isViewingCurrentCycle()) {
      this.selectCycleTab(Number(this.selectedClinic()?.current_cycle || 1));
    }
    this.searchSocioQuery = '';
    this.searchedSocios.set([]);
    this.selectedStudentPayload = null;
    this.studentEmail = '';
    this.studentPhone = '';
    this.paymentMethod = 'karlo_pay';
    this.couponCode = '';
    this.sendPaymentLink = true;
    this.showAddStudentModal.set(true);
  }

  closeAddStudentModal(): void {
    this.showAddStudentModal.set(false);
  }

  searchSocios(): void {
    const q = this.searchSocioQuery.trim();
    if (q.length < 2) return;

    this.isSearchingSocio.set(true);
    this.http.get<{ success: boolean; data: any[] }>(`${this.apiUrl}/socios/buscar?q=${encodeURIComponent(q)}`)
      .subscribe({
        next: res => {
          this.isSearchingSocio.set(false);
          if (res.success && res.data) {
            this.searchedSocios.set(res.data);
          }
        },
        error: err => {
          this.isSearchingSocio.set(false);
          this.triggerError('Error buscando socios: ' + (err.error?.message || err.message));
        }
      });
  }

  selectSocio(socio: any): void {
    this.selectedStudentPayload = {
      socio_id: socio.id,
      full_name: socio.fullname,
      member_number: socio.entityid || socio.membership_id,
      titular_id: socio.titular_id || socio.id
    };
    this.studentEmail = socio.email || '';
    this.studentPhone = socio.phone || '';
  }

  selectFamilyMember(titularSocio: any, familyMember: any): void {
    this.selectedStudentPayload = {
      socio_id: familyMember.id,
      full_name: familyMember.fullname,
      member_number: familyMember.entityid,
      titular_id: titularSocio.titular_id || titularSocio.id
    };
    this.studentEmail = familyMember.email || titularSocio.email || '';
    this.studentPhone = familyMember.phone || titularSocio.phone || '';
  }

  submitEnrollment(): void {
    const clinic = this.selectedClinic();
    if (!clinic || !this.selectedStudentPayload) return;

    this.isSavingEnrollment.set(true);

    const payload = {
      students: [
        {
          socio_id: this.selectedStudentPayload.socio_id,
          full_name: this.selectedStudentPayload.full_name,
          member_number: this.selectedStudentPayload.member_number,
          coupon_code: this.couponCode ? this.couponCode.trim() : null
        }
      ],
      payment_method: this.paymentMethod,
      send_payment_link: this.sendPaymentLink,
      titular_id: this.selectedStudentPayload.titular_id,
      email: this.studentEmail,
      phone: this.studentPhone
    };

    this.http.post<{ success: boolean; message: string; data: any }>(`${this.apiUrl}/${clinic.id}/inscribir`, payload)
      .subscribe({
        next: res => {
          this.isSavingEnrollment.set(false);
          if (res.success) {
            this.triggerSuccess(res.message || 'Inscripción realizada con éxito');
            this.closeAddStudentModal();
            this.loadEnrollments(clinic.id);
            this.loadClinics(); // refrescar contador de cupo
          } else {
            this.triggerError(res.message || 'No se pudo completar la inscripción');
          }
        },
        error: err => {
          this.isSavingEnrollment.set(false);
          this.triggerError(err.error?.message || 'Error al procesar inscripción');
        }
      });
  }

  cancelEnrollment(enr: ClinicEnrollmentItem): void {
    if (!confirm(`¿Estás seguro de cancelar la inscripción de ${enr.full_name} (Ciclo ${enr.cycle_number || 1})?`)) {
      return;
    }

    this.busyEnrollmentId.set(enr.id);
    this.http.post<{ success: boolean; message: string }>(`${this.apiUrl}/inscripciones/${enr.id}/cancel`, {})
      .subscribe({
        next: res => {
          this.busyEnrollmentId.set(null);
          if (res.success) {
            this.triggerSuccess(res.message || 'Inscripción cancelada');
            if (this.currentView() === 'inscripciones_actuales') {
              this.loadCurrentEnrollments();
            }
            if (this.selectedClinic()) {
              this.loadEnrollments(this.selectedClinic()!.id, this.selectedEnrollmentCycle());
              this.loadCycles(this.selectedClinic()!.id);
            }
            this.loadClinics();
          } else {
            this.triggerError(res.message || 'No se pudo cancelar');
          }
        },
        error: err => {
          this.busyEnrollmentId.set(null);
          this.triggerError(err.error?.message || 'Error al cancelar la inscripción');
        }
      });
  }

  resendStudentTicket(enr: ClinicEnrollmentItem): void {
    const clinicId = enr.clinic_id || this.selectedClinic()?.id;
    if (!clinicId) return;

    this.busyEnrollmentId.set(enr.id);
    this.http.post<{ success: boolean; message: string }>(
      `${this.apiUrl}/${clinicId}/reenviar-pase`,
      { enrollment_ids: [enr.id], email: enr.contact_email || undefined }
    ).subscribe({
      next: res => {
        this.busyEnrollmentId.set(null);
        if (res.success) {
          this.triggerSuccess(res.message || 'Pase QR reenviado correctamente');
          if (this.currentView() === 'inscripciones_actuales') {
            this.loadCurrentEnrollments();
          } else if (this.selectedClinic()) {
            this.loadEnrollments(this.selectedClinic()!.id, this.selectedEnrollmentCycle());
          }
        } else {
          this.triggerError(res.message || 'No se pudo reenviar el pase QR');
        }
      },
      error: err => {
        this.busyEnrollmentId.set(null);
        this.triggerError(err.error?.message || 'Error al reenviar pase QR');
      }
    });
  }

  resendStudentPaymentLink(enr: ClinicEnrollmentItem): void {
    this.busyEnrollmentId.set(enr.id);
    this.http.post<{ success: boolean; message: string; data?: any }>(
      `${this.apiUrl}/inscripciones/${enr.id}/reenviar-pago`,
      { email: enr.contact_email || undefined }
    ).subscribe({
      next: res => {
        this.busyEnrollmentId.set(null);
        if (res.success) {
          this.triggerSuccess(res.message || 'Enlace de pago reenviado correctamente');
          if (this.currentView() === 'inscripciones_actuales') {
            this.loadCurrentEnrollments();
          } else if (this.selectedClinic()) {
            this.loadEnrollments(this.selectedClinic()!.id, this.selectedEnrollmentCycle());
          }
        } else {
          this.triggerError(res.message || 'No se pudo reenviar el enlace de pago');
        }
      },
      error: err => {
        this.busyEnrollmentId.set(null);
        this.triggerError(err.error?.message || 'Error al reenviar el enlace de pago');
      }
    });
  }

  confirmStudentPayment(enr: ClinicEnrollmentItem): void {
    const clinicName = enr.clinic?.name || this.selectedClinic()?.name || 'la clínica';
    if (!confirm(`¿Confirmar el pago de ${enr.full_name} en ${clinicName} (Ciclo ${enr.cycle_number || 1}) y enviar el pase QR por correo?`)) {
      return;
    }

    this.busyEnrollmentId.set(enr.id);
    this.http.post<{ success: boolean; message: string; data?: any }>(
      `${this.apiUrl}/inscripciones/${enr.id}/confirmar-pago`,
      { apply_to_group: true, send_ticket_email: true }
    ).subscribe({
      next: res => {
        this.busyEnrollmentId.set(null);
        if (res.success) {
          this.triggerSuccess(res.message || 'Pago confirmado y pase QR enviado');
          if (this.currentView() === 'inscripciones_actuales') {
            this.loadCurrentEnrollments();
          } else if (this.selectedClinic()) {
            this.loadEnrollments(this.selectedClinic()!.id, this.selectedEnrollmentCycle());
            this.loadCycles(this.selectedClinic()!.id);
          }
          this.loadClinics();
        } else {
          this.triggerError(res.message || 'No se pudo confirmar el pago');
        }
      },
      error: err => {
        this.busyEnrollmentId.set(null);
        this.triggerError(err.error?.message || 'Error al confirmar el pago');
      }
    });
  }

  copyPaymentUrl(url?: string | null): void {
    if (!url || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(url).then(() => {
      this.triggerSuccess('Enlace de pago copiado al portapapeles');
    }).catch(() => {
      this.triggerError('No se pudo copiar automáticamente; abre el enlace manualmente');
    });
  }

  openClinicEnrollmentsById(clinicId: number): void {
    const found = this.clinics().find(c => c.id === clinicId);
    if (found) {
      this.irAInscritos(found);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODALES DE CÓDIGO QR
  // ═══════════════════════════════════════════════════════════════════════════

  openClinicQrModal(clinic: ClinicItem): void {
    const qrContent = `CLINICA-${clinic.id}-${clinic.name}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(qrContent)}`;
    this.qrData.set({
      qrUrl,
      token: `CLI-REF-${clinic.id}`,
      title: clinic.name,
      subtitle: `${clinic.location?.name || 'Sede'} · Ciclo ${clinic.current_cycle || 1} (${clinic.start_date} al ${clinic.end_date})`
    });
    this.showQrModal.set(true);
  }

  viewStudentQr(enr: ClinicEnrollmentItem): void {
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(enr.qr_token)}`;
    const clinicName = enr.clinic?.name || this.selectedClinic()?.name || 'Clínica Deportiva';
    const cycleNum = enr.cycle_number || 1;
    const cycleDates = enr.clinic_cycle
      ? ` (${enr.clinic_cycle.start_date} al ${enr.clinic_cycle.end_date})`
      : '';
    this.qrData.set({
      qrUrl,
      token: enr.qr_token,
      title: enr.full_name,
      subtitle: `${clinicName} · Ciclo ${cycleNum}${cycleDates}`
    });
    this.showQrModal.set(true);
  }

  closeQrModal(): void {
    this.showQrModal.set(false);
    this.qrData.set(null);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CUPONES DE EXCEPCIÓN / REASIGNACIÓN (SOBRECUPO QR — ETAPA 4)
  // ═══════════════════════════════════════════════════════════════════════════

  loadCoupons(clinicId: number): void {
    this.isLoadingCoupons.set(true);
    this.http.get<{ success: boolean; data: ClinicCouponItem[] }>(`${this.apiUrl}/${clinicId}/cupones`)
      .subscribe({
        next: res => {
          this.isLoadingCoupons.set(false);
          if (res.success && res.data) {
            this.couponsList.set(res.data);
          }
        },
        error: () => {
          this.isLoadingCoupons.set(false);
        }
      });
  }

  openCouponModal(enr?: ClinicEnrollmentItem): void {
    const clinic = this.selectedClinic();
    if (!clinic) return;

    this.couponStudentName = enr ? enr.full_name : '';
    this.couponSocioId = enr?.socio_id || null;
    this.couponSourceEnrollmentId = enr ? enr.id : null;
    this.couponEmail = enr?.contact_email || '';
    this.couponTargetClinicId = clinic.id;
    this.couponReason = '';
    this.couponSelectedDates.set([]);
    this.couponSocioQuery = '';
    this.couponSocioResults.set([]);
    this.couponSocioSearching.set(false);
    this.couponSelectedSocio.set(
      enr
        ? {
            id: enr.socio_id || null,
            fullname: enr.full_name,
            entityid: enr.member_number || null,
            email: enr.contact_email || '',
          }
        : null
    );

    this.buildCalendarForClinic(clinic, true);
    this.showCouponModal.set(true);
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
      this.http
        .get<{ success: boolean; data: any[] }>(`${this.apiUrl}/socios/buscar?q=${encodeURIComponent(q)}`)
        .subscribe({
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
      socio.fullname ||
      socio.full_name ||
      [socio.first_name, socio.last_name].filter(Boolean).join(' ').trim() ||
      `Socio #${socio.id}`;
    this.couponSocioId = socio.id ? Number(socio.id) : null;
    this.couponStudentName = fullName;
    this.couponEmail = socio.email || '';
    this.couponSocioQuery = '';
    this.couponSocioResults.set([]);
  }

  clearCouponSocio(): void {
    this.couponSelectedSocio.set(null);
    this.couponSocioId = null;
    this.couponSourceEnrollmentId = null;
    this.couponStudentName = '';
    this.couponEmail = '';
    this.couponSocioQuery = '';
    this.couponSocioResults.set([]);
  }

  onCouponTargetClinicChange(targetId: number | string): void {
    const idNum = Number(targetId);
    this.couponTargetClinicId = idNum;
    const target = this.clinics().find(c => Number(c.id) === idNum) || this.selectedClinic();
    if (target) {
      this.couponSelectedDates.set([]);
      this.buildCalendarForClinic(target, true);
    }
  }

  stepCouponCalendarMonth(delta: number): void {
    let m = this.calendarMonth() + delta;
    let y = this.calendarYear();
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    this.calendarYear.set(y);
    this.calendarMonth.set(m);
    const target = this.clinics().find(c => Number(c.id) === Number(this.couponTargetClinicId)) || this.selectedClinic();
    if (target) {
      this.renderCalendarGrid(target, y, m);
    }
  }

  closeCouponModal(): void {
    this.showCouponModal.set(false);
  }

  private buildCalendarForClinic(clinic: ClinicItem, preselectDefault: boolean = true): void {
    const todayStr = new Date().toISOString().substring(0, 10);
    const refDateStr = (clinic.start_date && clinic.start_date > todayStr) ? clinic.start_date : todayStr;
    const refDate = new Date(refDateStr + 'T00:00:00');
    const year = refDate.getFullYear() || new Date().getFullYear();
    const month = !isNaN(refDate.getMonth()) ? refDate.getMonth() : new Date().getMonth();

    this.calendarYear.set(year);
    this.calendarMonth.set(month);
    this.renderCalendarGrid(clinic, year, month);

    if (preselectDefault) {
      const defDate = (todayStr >= clinic.start_date && todayStr <= clinic.end_date)
        ? todayStr
        : (clinic.start_date || todayStr);
      this.couponSelectedDates.set([defDate]);
    }
  }

  private renderCalendarGrid(clinic: ClinicItem, year: number, month: number): void {
    const monthNames = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    this.calendarMonthLabel.set(`${monthNames[month]} ${year}`);

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDayIndex = new Date(year, month, 1).getDay();
    const offset = (firstDayIndex + 6) % 7;

    const daysList: { day: number; dateStr: string; isAvailable: boolean; isCurrentMonth: boolean }[] = [];
    for (let i = 0; i < offset; i++) {
      daysList.push({ day: 0, dateStr: '', isAvailable: false, isCurrentMonth: false });
    }

    const cStartStr = clinic.start_date;
    const cEndStr = clinic.end_date;

    for (let d = 1; d <= daysInMonth; d++) {
      const dayPad = d < 10 ? '0' + d : String(d);
      const mPad = (month + 1) < 10 ? '0' + (month + 1) : String(month + 1);
      const dateStr = `${year}-${mPad}-${dayPad}`;
      const isInside = dateStr >= cStartStr && dateStr <= cEndStr;
      daysList.push({
        day: d,
        dateStr,
        isAvailable: isInside,
        isCurrentMonth: true
      });
    }

    this.calendarDays.set(daysList);
  }

  toggleCouponDate(dateStr: string): void {
    if (!dateStr) return;
    const current = [...this.couponSelectedDates()];
    const idx = current.indexOf(dateStr);
    if (idx > -1) {
      current.splice(idx, 1);
    } else {
      current.push(dateStr);
    }
    this.couponSelectedDates.set(current);
  }

  removeCouponDate(dateStr: string): void {
    const current = this.couponSelectedDates().filter(d => d !== dateStr);
    this.couponSelectedDates.set(current);
  }

  seleccionarHoy(): void {
    const todayStr = new Date().toISOString().substring(0, 10);
    const current = this.couponSelectedDates();
    if (!current.includes(todayStr)) {
      this.couponSelectedDates.set([...current, todayStr].sort());
    }
  }

  seleccionarSemanaCompleta(): void {
    const availables = this.calendarDays().filter(d => d.isAvailable && d.dateStr).map(d => d.dateStr);
    const subset = availables.length > 0
      ? availables.slice(0, 5)
      : this.calendarDays().filter(d => d.isCurrentMonth && d.dateStr).slice(0, 5).map(d => d.dateStr);
    this.couponSelectedDates.set(subset);
  }

  limpiarDiasSeleccionados(): void {
    this.couponSelectedDates.set([]);
  }

  submitCoupon(): void {
    const clinic = this.selectedClinic();
    if (!clinic) return;

    if (!this.couponStudentName.trim()) {
      this.triggerError('Debes ingresar o seleccionar el nombre del alumno/socio');
      return;
    }

    if (!this.couponReason.trim()) {
      this.triggerError('Debes ingresar el motivo obligatorio de la excepción');
      return;
    }

    if (this.couponSelectedDates().length === 0) {
      this.triggerError('Debes seleccionar al menos un día en el calendario');
      return;
    }

    this.isSavingCoupon.set(true);

    const datesList = [...this.couponSelectedDates()].sort();
    const validUntil = datesList[datesList.length - 1];
    const targetClinic = this.clinics().find(c => Number(c.id) === Number(this.couponTargetClinicId)) || clinic;

    const payload = {
      source_clinic_id: clinic.id,
      target_clinic_id: Number(this.couponTargetClinicId) || clinic.id,
      source_enrollment_id: this.couponSourceEnrollmentId,
      socio_id: this.couponSocioId,
      email: this.couponEmail.trim() || undefined,
      student_name: this.couponStudentName.trim(),
      reason: this.couponReason.trim(),
      authorized_dates: datesList,
      validity_type: datesList.length === 1 ? 'single_session' : 'specific_dates',
      valid_until: validUntil
    };

    this.http.post<{ success: boolean; message: string; data: any }>(`${this.apiUrl}/${clinic.id}/cupones`, payload)
      .subscribe({
        next: res => {
          this.isSavingCoupon.set(false);
          if (res.success) {
            this.triggerSuccess(res.message || 'Cupón de sobrecupo emitido con éxito');
            this.closeCouponModal();
            this.loadCoupons(clinic.id);
            if (res.data) {
              const linkedNote = res.data.master_qr_linked
                ? ' (También vinculado automáticamente a su QR Maestro)'
                : '';
              this.qrData.set({
                qrUrl: res.data.qr_url || `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(res.data.coupon_code)}`,
                token: res.data.coupon_code,
                title: `Cupón Sobrecupo: ${res.data.student_name}`,
                subtitle: `Destino: ${targetClinic.name} · Días: ${datesList.join(', ')}${linkedNote}`
              });
              this.showQrModal.set(true);
            }
          } else {
            this.triggerError(res.message || 'No se pudo emitir el cupón');
          }
        },
        error: err => {
          this.isSavingCoupon.set(false);
          this.triggerError(err.error?.message || 'Error al emitir el cupón');
        }
      });
  }

  viewCouponQr(cp: ClinicCouponItem): void {
    const qrUrl = cp.qr_url || `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(cp.coupon_code)}`;
    const dates = (cp.clinic_coupon_sessions || []).map(s => s.authorized_date).join(', ');
    const targetName = cp.target_clinic?.name || this.selectedClinic()?.name || 'Clínica';
    const linked = cp.source_enrollment?.qr_token ? ' · Vinculado a QR Maestro' : '';
    this.qrData.set({
      qrUrl,
      token: cp.coupon_code,
      title: `Cupón: ${cp.student_name}`,
      subtitle: `${targetName}${dates ? ' · Fechas: ' + dates : ''}${linked}`
    });
    this.showQrModal.set(true);
  }

  cancelCoupon(cp: ClinicCouponItem): void {
    if (!confirm(`¿Cancelar el cupón ${cp.coupon_code} de ${cp.student_name}? Ya no podrá utilizarse en el escáner QR.`)) {
      return;
    }
    const clinic = this.selectedClinic();
    this.busyCouponId.set(cp.id);
    this.http.post<{ success: boolean; message: string }>(`${this.apiUrl}/cupones/${cp.id}/cancel`, {})
      .subscribe({
        next: res => {
          this.busyCouponId.set(null);
          if (res.success) {
            this.triggerSuccess(res.message || 'Cupón cancelado correctamente');
            if (clinic) {
              this.loadCoupons(clinic.id);
            }
          } else {
            this.triggerError(res.message || 'No fue posible cancelar el cupón');
          }
        },
        error: err => {
          this.busyCouponId.set(null);
          this.triggerError(err.error?.message || 'Error al cancelar el cupón');
        }
      });
  }
}

