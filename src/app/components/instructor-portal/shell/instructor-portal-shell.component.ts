import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  signal,
  computed,
  effect,
  NgZone,
  HostListener,
  ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Html5Qrcode } from 'html5-qrcode';
import { InstructorPortalService } from '../../../services/instructor-portal/instructor-portal.service';

export type PortalTab = 'agenda' | 'clinicas' | 'clases-pago' | 'actividades';

export interface AvisoTargetOption {
  key: string;
  target_type: 'clinic' | 'prepaid_session' | 'schedule' | 'activity';
  clinic_id?: number | null;
  prepaid_package_id?: number | null;
  prepaid_session_id?: number | null;
  horario_id?: number | null;
  actividad_id?: number | null;
  label: string;
}

export interface QrScanFeedback {
  state: 'green' | 'blue' | 'red';
  initials: string;
  statusHeader: string;
  name: string;
  meta: string;
  icon: string;
}

@Component({
  selector: 'app-instructor-portal-shell',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './instructor-portal-shell.component.html',
  styleUrls: ['./instructor-portal-shell.component.scss'],
})
export class InstructorPortalShellComponent implements OnInit, OnDestroy {
  private service = inject(InstructorPortalService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private ngZone = inject(NgZone);
  private hostEl = inject(ElementRef);

  profile = this.service.profile;
  activeTab = signal<PortalTab>('agenda');
  isLoading = signal<boolean>(true);
  showAvatarMenu = signal<boolean>(false);

  coordinators = signal<any[]>([]);
  coordinatorsByActivity = signal<Record<number, any[]>>({});

  // ── Sección 1: Agenda y Horario Semanal ───────────────────────────────────
  agendaMode = signal<'hoy' | 'semana'>('hoy');
  currentWeekStart = signal<string>('');
  selectedWeekDate = signal<string>('');
  agendaData = signal<any>({
    date: new Date().toISOString().slice(0, 10),
    week_start: '',
    week_end: '',
    clinics: [],
    prepaid_sessions: [],
    horarios: [],
    week_days: [],
    notices: [],
    pending_requests: 0,
  });

  // ── Sección 2: Mis Clínicas ───────────────────────────────────────────────
  allClinicas = signal<any[]>([]);
  clinicsFilter = signal<'active' | 'substitutions'>('active');
  selectedClinicDetail = signal<any | null>(null);
  isLoadingClinicDetail = signal<boolean>(false);
  studentSearchQuery = signal<string>('');

  // ── Sección 3: Mis Clases de Pago (Prepagadas) ────────────────────────────
  prepaidAllList = signal<any[]>([]);
  prepaidFilter = signal<'today' | 'upcoming' | 'all'>('today');
  selectedPrepaidId = signal<number | null>(null);
  selectedPrepaidDetail = signal<any | null>(null);
  isLoadingPrepaidDetail = signal<boolean>(false);

  // ── Sección 4: Mis Actividades + Catálogos / Avisos ───────────────────────
  actividades = signal<any[]>([]);
  causasCambio = signal<any[]>([]);
  avisosCambio = signal<any[]>([]);

  // ── Escáner QR de Pantalla Completa (Html5Qrcode + Fallback Manual) ───────
  showQrModal = signal<boolean>(false);
  qrMode = signal<'clinic' | 'prepaid'>('clinic');
  qrTargetId = signal<number>(0);
  qrTargetTitle = signal<string>('');
  qrTargetBadge = signal<string>('');
  qrTargetArea = signal<string>('');
  qrPresentCount = signal<number>(0);
  qrTotalCount = signal<number>(0);
  qrCameraActive = signal<boolean>(false);
  qrCameraStarting = signal<boolean>(false);
  qrCameraError = signal<string | null>(null);
  qrTokenInput = signal<string>('');
  isValidatingQr = signal<boolean>(false);
  qrResult = signal<QrScanFeedback | null>(null);

  private html5QrCode: Html5Qrcode | null = null;
  private isQrRunning = false;
  private lastDecodedToken = '';
  private lastDecodedTime = 0;
  private readonly QR_READER_ID = 'instructor-qr-reader';

  // ── Modal Avisar Cambio / Ausencia + WhatsApp Directo wa.me ───────────────
  showAvisoModal = signal<boolean>(false);
  showMisAvisosModal = signal<boolean>(false);
  selectedAvisoOptionKey = signal<string>('');
  avisoStartDate = signal<string>(new Date().toISOString().slice(0, 10));
  avisoEndDate = signal<string>(new Date().toISOString().slice(0, 10));
  avisoReasonId = signal<number | null>(null);
  avisoReasonDetail = signal<string>('');
  isSendingAviso = signal<boolean>(false);
  avisoError = signal<string | null>(null);
  avisoSuccessData = signal<any | null>(null);

  // ── Modal Perfil y Cambio de Contraseña ───────────────────────────────────
  showProfileModal = signal<boolean>(false);
  currentPassword = '';
  newPassword = '';
  passwordMsg = signal<string | null>(null);
  passwordErr = signal<string | null>(null);
  isChangingPassword = signal<boolean>(false);

  // ── Computed Signals ──────────────────────────────────────────────────────
  todayIsoDate = computed(() => this.agendaData()?.date || new Date().toISOString().slice(0, 10));

  pendingCount = computed(() => {
    const list = this.avisosCambio();
    if (list.length > 0) {
      return list.filter(a => a.status === 'pending').length;
    }
    return Number(this.agendaData()?.pending_requests || 0);
  });

  initials = computed(() => this.makeInitials(this.profile()?.full_name || this.profile()?.username || 'IN'));

  greetingName = computed(() => {
    const full = (this.profile()?.full_name || this.profile()?.username || 'Instructor').trim();
    const first = full.split(/\s+/)[0] || full;
    return this.profile()?.is_instructor ? `Prof. ${first}` : full;
  });

  todayDayLabel = computed(() => {
    const dStr = this.todayIsoDate();
    const [y, m, d] = dStr.split('-').map(Number);
    if (!y || !m || !d) return dStr;
    const dt = new Date(y, m - 1, d);
    const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${days[dt.getDay()]} ${String(d).padStart(2, '0')} ${months[m - 1]}`;
  });

  todayTimelineItems = computed(() => {
    const ag = this.agendaData();
    const items: any[] = [];

    for (const c of ag?.clinics || []) {
      if (!c.runs_today) continue;
      const isSub = !!c.is_substitute || !!c.active_substitution;
      items.push({
        entryType: 'clinic',
        cardClass: isSub ? 'type-suplencia' : 'type-clinica',
        pillClass: isSub ? 'pill-suplencia' : 'pill-clinica',
        pillLabel: isSub
          ? `Suplencia Clínica · Ciclo ${c.current_cycle || 1}`
          : `Clínica Titular · Ciclo ${c.current_cycle || 1}`,
        startTime: this.fmtTime(c.start_time),
        endTime: this.fmtTime(c.end_time),
        sortKey: String(c.start_time || '00:00'),
        raw: c,
        isSub,
      });
    }

    for (const ps of ag?.prepaid_sessions || []) {
      if (!ps.runs_today) continue;
      const isSub = !!ps.is_substitute;
      items.push({
        entryType: 'prepaid',
        cardClass: isSub ? 'type-suplencia' : 'type-prepaid',
        pillClass: isSub ? 'pill-suplencia' : 'pill-prepaid',
        pillLabel: isSub ? 'Suplencia · Clase de Pago' : 'Clase de Pago · Prepagada',
        startTime: this.fmtTime(ps.start_time),
        endTime: this.fmtTime(ps.end_time),
        sortKey: String(ps.start_time || '00:00'),
        raw: ps,
        isSub,
      });
    }

    for (const h of ag?.horarios || []) {
      if (!h.runs_today) continue;
      items.push({
        entryType: 'horario',
        cardClass: 'type-actividad',
        pillClass: 'pill-actividad',
        pillLabel: h.equipo_nombre ? 'Actividad / Entrenamiento' : 'Actividad Regular',
        startTime: this.fmtTime(h.hora_inicio),
        endTime: this.fmtTime(h.hora_fin),
        sortKey: String(h.hora_inicio || '00:00'),
        raw: h,
        isSub: false,
      });
    }

    return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  });

  todaySubstitutionsCount = computed(() => this.todayTimelineItems().filter(i => i.isSub).length);

  activeClinicsList = computed(() => this.allClinicas().filter(c => !c.is_substitute));
  subClinicsList = computed(() => this.allClinicas().filter(c => !!c.is_substitute));
  displayedClinics = computed(() =>
    this.clinicsFilter() === 'substitutions' ? this.subClinicsList() : this.activeClinicsList()
  );

  filteredClinicStudents = computed(() => {
    const students: any[] = this.selectedClinicDetail()?.students || [];
    const q = this.studentSearchQuery().toLowerCase().trim();
    if (!q) return students;
    return students.filter(st => {
      const hay = `${st.full_name || ''} ${st.member_number || ''}`.toLowerCase();
      return hay.includes(q);
    });
  });

  clinicPresentTodayCount = computed(() => {
    const students: any[] = this.selectedClinicDetail()?.students || [];
    return students.filter(st => !!st.attended_today_at).length;
  });

  clinicPendingTodayCount = computed(() => {
    const total = (this.selectedClinicDetail()?.students || []).length;
    return Math.max(0, total - this.clinicPresentTodayCount());
  });

  prepaidTodayList = computed(() => {
    const t = this.todayIsoDate();
    return this.prepaidAllList().filter(s => s.session_date === t);
  });

  prepaidUpcomingList = computed(() => {
    const t = this.todayIsoDate();
    return this.prepaidAllList().filter(s => s.session_date > t);
  });

  displayedPrepaidSessions = computed(() => {
    const f = this.prepaidFilter();
    if (f === 'today') return this.prepaidTodayList();
    if (f === 'upcoming') return this.prepaidUpcomingList();
    return this.prepaidAllList();
  });

  prepaidAttendedCount = computed(() => {
    const res: any[] = this.selectedPrepaidDetail()?.reservations || [];
    return res.filter(r => r.status === 'attended').length;
  });

  salonGridCols = computed(() => {
    const cols = Number(this.selectedPrepaidDetail()?.layout?.columnas || 0);
    return cols > 0 ? cols : 5;
  });

  salonGridCells = computed(() => {
    const detail = this.selectedPrepaidDetail();
    if (!detail) return [];
    const layout = detail.layout;
    const spots: any[] = detail.spots || [];

    if (layout && Number(layout.filas) > 0 && Number(layout.columnas) > 0 && spots.length > 0) {
      const rows = Number(layout.filas);
      const cols = Number(layout.columnas);
      const byCoord = new Map<string, any>();
      for (const sp of spots) {
        byCoord.set(`${sp.fila_index}:${sp.columna_index}`, sp);
      }
      const cells: any[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const sp = byCoord.get(`${r}:${c}`);
          if (!sp || sp.tipo === 'vacio') {
            cells.push({ kind: 'empty', key: `e-${r}-${c}` });
          } else if (sp.tipo === 'instructor') {
            cells.push({
              kind: 'instructor',
              key: `i-${sp.position_id}`,
              label: sp.etiqueta || 'Instructor',
            });
          } else {
            cells.push(this.formatSpotTile(sp));
          }
        }
      }
      return cells;
    }

    if (spots.length > 0) {
      return spots.map(sp => this.formatSpotTile(sp));
    }

    // Fallback cuando el salón aún no tiene area_layouts configurado
    const cap = Number(detail.session?.max_capacity || 10);
    const reservations: any[] = detail.reservations || [];
    const fallback: any[] = [];
    for (let i = 0; i < cap; i++) {
      const r = reservations[i] || null;
      fallback.push(
        this.formatSpotTile({
          position_id: i + 1,
          etiqueta: r?.spot_label || `Lugar ${i + 1}`,
          status: r ? r.status : 'available',
          socio_name: r?.socio_name || null,
          attended_at: r?.attended_at || null,
        })
      );
    }
    return fallback;
  });

  avisoTargetOptions = computed<AvisoTargetOption[]>(() => {
    const opts: AvisoTargetOption[] = [];
    const seen = new Set<string>();

    for (const c of this.allClinicas()) {
      const key = `clinic:${c.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hrs = c.start_time ? ` — ${this.fmtTime(c.start_time)} a ${this.fmtTime(c.end_time)}` : '';
      opts.push({
        key,
        target_type: 'clinic',
        clinic_id: Number(c.id),
        actividad_id: c.activity_id ? Number(c.activity_id) : null,
        label: `Clínica: ${c.name} (Ciclo ${c.current_cycle || 1})${hrs}`,
      });
    }

    for (const s of this.prepaidAllList()) {
      const key = `prepaid_session:${s.session_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      opts.push({
        key,
        target_type: 'prepaid_session',
        prepaid_session_id: Number(s.session_id),
        prepaid_package_id: s.package_id ? Number(s.package_id) : null,
        actividad_id: s.activity_id ? Number(s.activity_id) : null,
        label: `Clase de Pago: ${s.package_name} — ${s.session_date} (${this.fmtTime(s.start_time)} a ${this.fmtTime(s.end_time)})`,
      });
    }

    for (const h of this.agendaData()?.horarios || []) {
      const key = `schedule:${h.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const title = `${h.actividad_nombre || 'Actividad'}${h.equipo_nombre ? ' — ' + h.equipo_nombre : ''}`;
      opts.push({
        key,
        target_type: 'schedule',
        horario_id: Number(h.id),
        actividad_id: h.actividad_id ? Number(h.actividad_id) : null,
        label: `Actividad: ${title} (${this.dayShortName(h.dia_semana)} ${this.fmtTime(h.hora_inicio)} a ${this.fmtTime(h.hora_fin)})`,
      });
    }

    for (const a of this.actividades()) {
      const key = `activity:${a.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      opts.push({
        key,
        target_type: 'activity',
        actividad_id: Number(a.id),
        label: `Actividad General: ${a.nombre}${a.time_summary ? ' — ' + a.time_summary : ''}`,
      });
    }

    return opts;
  });

  selectedAvisoOption = computed<AvisoTargetOption | null>(() => {
    const k = this.selectedAvisoOptionKey();
    const list = this.avisoTargetOptions();
    return list.find(o => o.key === k) || list[0] || null;
  });

  resolvedModalRecipients = computed(() => {
    const opt = this.selectedAvisoOption();
    const aid = opt?.actividad_id ? Number(opt.actividad_id) : 0;
    const byAct = aid ? this.coordinatorsByActivity()[aid] || [] : [];
    const bosses = this.coordinators() || [];

    const merged: any[] = [];
    const seenIds = new Set<number>();

    for (const c of byAct) {
      if (!seenIds.has(Number(c.id))) {
        seenIds.add(Number(c.id));
        merged.push({ ...c, level: 'activity' });
      }
    }
    for (const b of bosses) {
      if (!seenIds.has(Number(b.id))) {
        seenIds.add(Number(b.id));
        merged.push({ ...b, level: 'boss' });
      }
    }
    return merged.slice(0, 4);
  });

  constructor() {
    // Bloqueo limpio de scroll en body cuando cualquier modal o escáner está abierto
    effect(() => {
      const anyOpen =
        this.showQrModal() ||
        this.showAvisoModal() ||
        this.showMisAvisosModal() ||
        this.showProfileModal();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('modal-open', anyOpen);
        document.body.style.overflow = anyOpen ? 'hidden' : '';
      }
    });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.showAvatarMenu()) return;
    const dropdownWrap = this.hostEl.nativeElement.querySelector('.avatar-dropdown-wrap');
    if (dropdownWrap && !dropdownWrap.contains(event.target as Node)) {
      this.showAvatarMenu.set(false);
    }
  }

  ngOnInit(): void {
    const validTabs: PortalTab[] = ['agenda', 'clinicas', 'clases-pago', 'actividades'];
    this.route.paramMap.subscribe(pm => {
      const rawTab = (pm.get('tab') || 'agenda') as PortalTab;
      if (validTabs.includes(rawTab)) {
        this.activeTab.set(rawTab);
      } else {
        this.activeTab.set('agenda');
        this.router.navigate(['/instructor-portal/agenda'], { replaceUrl: true });
      }
    });
    this.loadInitialData();
  }

  ngOnDestroy(): void {
    this.stopQrCamera();
    if (typeof document !== 'undefined') {
      document.body.classList.remove('modal-open');
      document.body.style.overflow = '';
    }
  }

  toggleAvatarMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.showAvatarMenu.update(v => !v);
  }

  loadInitialData(): void {
    this.isLoading.set(true);

    this.service.getMe().subscribe({
      next: res => {
        if (res?.data?.coordinators) {
          this.coordinators.set(res.data.coordinators);
        }
        if (res?.data?.coordinators_by_activity) {
          this.coordinatorsByActivity.set(res.data.coordinators_by_activity);
        }
      },
      error: () => {},
    });

    this.loadAgenda();

    this.service.getClinicas('all').subscribe({
      next: res => {
        if (res?.success) {
          const rows = res.data || [];
          this.allClinicas.set(rows);
          if (rows.length > 0 && rows.every((r: any) => !!r.is_substitute)) {
            this.clinicsFilter.set('substitutions');
          }
        }
      },
      error: () => {},
    });

    this.loadAllPrepaidSessions();

    this.service.getActividades().subscribe({
      next: res => {
        if (res?.success) this.actividades.set(res.data || []);
      },
      error: () => {},
    });

    this.service.getCausasCambio().subscribe({
      next: res => {
        if (res?.success) {
          const rows = res.data || [];
          this.causasCambio.set(rows);
          if (!this.avisoReasonId() && rows.length > 0) {
            this.avisoReasonId.set(Number(rows[0].id));
          }
        }
      },
      error: () => {},
    });

    this.loadAvisos();
  }

  loadAgenda(weekStart?: string): void {
    this.service.getAgenda(undefined, weekStart).subscribe({
      next: res => {
        if (res?.success && res?.data) {
          this.agendaData.set(res.data);
          this.currentWeekStart.set(res.data.week_start || '');
          this.selectedWeekDate.set('');
        }
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false),
    });
  }

  shiftWeek(deltaWeeks: number): void {
    const base = this.currentWeekStart() || this.todayIsoDate();
    const [y, m, d] = base.split('-').map(Number);
    if (!y || !m || !d) return;
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + deltaWeeks * 7);
    const nextWs = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    this.loadAgenda(nextWs);
  }

  resetToCurrentWeek(): void {
    this.loadAgenda();
  }

  selectWeekDayPill(dateStr: string): void {
    this.selectedWeekDate.update(curr => (curr === dateStr ? '' : dateStr));
  }

  switchTab(tab: PortalTab): void {
    this.activeTab.set(tab);
    this.showAvatarMenu.set(false);
    if (tab === 'clinicas') {
      this.selectedClinicDetail.set(null);
    }
    const targetUrl = `/instructor-portal/${tab}`;
    if (this.router.url.split('?')[0] !== targetUrl) {
      this.router.navigate([targetUrl], { replaceUrl: true });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  switchAgendaMode(mode: 'hoy' | 'semana'): void {
    this.agendaMode.set(mode);
  }

  // ── Clínicas ───────────────────────────────────────────────────────────────
  setClinicsFilter(filter: 'active' | 'substitutions'): void {
    this.clinicsFilter.set(filter);
  }

  occupationPercent(enrolled: any, maxCap: any): number {
    const e = Number(enrolled || 0);
    const m = Number(maxCap || 0);
    if (m <= 0) return 0;
    return Math.min(100, Math.round((e / m) * 100));
  }

  openClinicDetail(clinicId: number): void {
    this.switchTab('clinicas');
    this.studentSearchQuery.set('');
    this.isLoadingClinicDetail.set(true);
    this.selectedClinicDetail.set(null);
    this.service.getClinicaDetail(clinicId).subscribe({
      next: res => {
        this.selectedClinicDetail.set(res?.data || null);
        this.isLoadingClinicDetail.set(false);
      },
      error: () => this.isLoadingClinicDetail.set(false),
    });
  }

  closeClinicDetail(): void {
    this.selectedClinicDetail.set(null);
    this.studentSearchQuery.set('');
  }

  // ── Clases de Pago (Múltiples sesiones + Mapa del Salón) ───────────────────
  loadAllPrepaidSessions(): void {
    this.service.getClasesPago('all').subscribe({
      next: res => {
        const list = res?.data || [];
        this.prepaidAllList.set(list);
        const today = this.todayIsoDate();
        const hasToday = list.some((s: any) => s.session_date === today);
        const hasUpcoming = list.some((s: any) => s.session_date > today);
        if (hasToday) {
          this.prepaidFilter.set('today');
        } else if (hasUpcoming) {
          this.prepaidFilter.set('upcoming');
        } else {
          this.prepaidFilter.set('all');
        }
        this.syncSelectedPrepaidWithFilter();
      },
      error: () => {},
    });
  }

  setPrepaidFilter(filter: 'today' | 'upcoming' | 'all'): void {
    this.prepaidFilter.set(filter);
    this.syncSelectedPrepaidWithFilter();
  }

  private syncSelectedPrepaidWithFilter(): void {
    const visible = this.displayedPrepaidSessions();
    if (visible.length > 0) {
      const current = this.selectedPrepaidId();
      const stillVisible = visible.some(s => Number(s.session_id) === current);
      this.selectPrepaidSession(stillVisible && current ? current : Number(visible[0].session_id));
    } else {
      this.selectedPrepaidId.set(null);
      this.selectedPrepaidDetail.set(null);
    }
  }

  openPrepaidMapFromAgenda(sessionId: number): void {
    this.switchTab('clases-pago');
    const sess = this.prepaidAllList().find(s => Number(s.session_id) === Number(sessionId));
    if (sess) {
      const today = this.todayIsoDate();
      if (sess.session_date === today) this.prepaidFilter.set('today');
      else if (sess.session_date > today) this.prepaidFilter.set('upcoming');
      else this.prepaidFilter.set('all');
    }
    this.selectPrepaidSession(Number(sessionId));
  }

  selectPrepaidSession(sessionId: number): void {
    this.selectedPrepaidId.set(sessionId);
    this.isLoadingPrepaidDetail.set(true);
    this.service.getClasePagoSessionDetail(sessionId).subscribe({
      next: res => {
        this.selectedPrepaidDetail.set(res?.data || null);
        this.isLoadingPrepaidDetail.set(false);
      },
      error: () => this.isLoadingPrepaidDetail.set(false),
    });
  }

  private formatSpotTile(sp: any): any {
    const st = sp.status;
    const isAttended = st === 'attended';
    const isReserved = st === 'reserved';
    const tileClass = isAttended ? 'spot-attended' : isReserved ? 'spot-reserved' : 'spot-free';
    const badgeClass = isAttended
      ? 'bg-success text-white'
      : isReserved
      ? 'bg-warning text-dark'
      : 'bg-secondary-subtle text-secondary';
    const shortName =
      isAttended || isReserved
        ? String(sp.socio_name || 'Reservado')
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .join(' ')
        : 'Disponible';
    const timeLabel = isAttended
      ? sp.attended_at
        ? `QR ${this.fmtTimestampClock(sp.attended_at)}`
        : 'Presente QR'
      : isReserved
      ? 'Esperando QR'
      : 'Libre';

    return {
      kind: 'spot',
      key: `s-${sp.position_id || sp.etiqueta}`,
      label: sp.etiqueta || 'Lugar',
      socioShort: shortName,
      tileClass,
      badgeClass,
      timeLabel,
    };
  }

  // ── Escáner QR de Pantalla Completa (Cámara Html5Qrcode + Beep + 3 Estados) ─
  openClinicQrScanner(clinic: any): void {
    const total = Number(clinic.current_enrolled_count || 0);
    const present =
      this.selectedClinicDetail()?.clinic?.id === clinic.id
        ? this.clinicPresentTodayCount()
        : 0;
    this.openQrOverlay(
      'clinic',
      Number(clinic.id),
      clinic.name,
      `Ciclo ${clinic.current_cycle || 1}`,
      clinic.area_name || clinic.location_name || 'Área asignada',
      present,
      total
    );
  }

  openPrepaidQrScanner(session: any): void {
    const sid = Number(session.session_id);
    const total = Number(session.booked_count || 0);
    const present =
      this.selectedPrepaidId() === sid
        ? this.prepaidAttendedCount()
        : Number(session.attended_count || 0);
    this.openQrOverlay(
      'prepaid',
      sid,
      session.package_name,
      `Clase de Pago · ${this.fmtTime(session.start_time)} – ${this.fmtTime(session.end_time)}`,
      session.area_name || session.location_name || 'Salón asignado',
      present,
      total
    );
  }

  private openQrOverlay(
    mode: 'clinic' | 'prepaid',
    targetId: number,
    title: string,
    badge: string,
    area: string,
    present: number,
    total: number
  ): void {
    this.qrMode.set(mode);
    this.qrTargetId.set(targetId);
    this.qrTargetTitle.set(title);
    this.qrTargetBadge.set(badge);
    this.qrTargetArea.set(area);
    this.qrPresentCount.set(present);
    this.qrTotalCount.set(total);
    this.qrTokenInput.set('');
    this.qrResult.set(null);
    this.qrCameraError.set(null);
    this.lastDecodedToken = '';
    this.showQrModal.set(true);

    setTimeout(() => this.startQrCamera(), 180);
  }

  closeQrModal(): void {
    this.stopQrCamera();
    this.showQrModal.set(false);
  }

  startQrCamera(): void {
    if (this.isQrRunning || this.qrCameraStarting() || !this.showQrModal()) return;
    if (typeof document === 'undefined' || !document.getElementById(this.QR_READER_ID)) return;

    this.qrCameraError.set(null);
    this.qrCameraStarting.set(true);

    try {
      this.html5QrCode = new Html5Qrcode(this.QR_READER_ID);
      this.html5QrCode
        .start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText: string) => {
            this.ngZone.run(() => this.onCameraQrDecoded(decodedText));
          },
          () => {}
        )
        .then(() => {
          this.ngZone.run(() => {
            this.isQrRunning = true;
            this.qrCameraActive.set(true);
            this.qrCameraStarting.set(false);
          });
        })
        .catch(() => {
          this.ngZone.run(() => {
            this.isQrRunning = false;
            this.qrCameraActive.set(false);
            this.qrCameraStarting.set(false);
            this.qrCameraError.set('Cámara no disponible en este dispositivo. Puedes validar el código debajo.');
            this.html5QrCode = null;
          });
        });
    } catch {
      this.isQrRunning = false;
      this.qrCameraActive.set(false);
      this.qrCameraStarting.set(false);
      this.qrCameraError.set('Cámara no disponible en este navegador.');
      this.html5QrCode = null;
    }
  }

  stopQrCamera(): void {
    const inst = this.html5QrCode;
    const wasRunning = this.isQrRunning;
    this.html5QrCode = null;
    this.isQrRunning = false;
    this.qrCameraActive.set(false);
    this.qrCameraStarting.set(false);

    if (inst && wasRunning) {
      inst
        .stop()
        .then(() => {
          try {
            inst.clear();
          } catch {}
        })
        .catch(() => {});
    }
  }

  private onCameraQrDecoded(rawText: string): void {
    const cleaned = this.extractQrToken(rawText);
    if (!cleaned || this.isValidatingQr()) return;
    const now = Date.now();
    if (cleaned === this.lastDecodedToken && now - this.lastDecodedTime < 2600) {
      return;
    }
    this.lastDecodedToken = cleaned;
    this.lastDecodedTime = now;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([90, 40, 90]);
      } catch {}
    }
    this.executeQrValidation(cleaned);
  }

  submitQrValidation(): void {
    const token = this.extractQrToken(this.qrTokenInput());
    if (!token || this.isValidatingQr()) return;
    this.executeQrValidation(token);
  }

  private extractQrToken(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    try {
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        return String(parsed.qr_token || parsed.token || parsed.code || trimmed).trim();
      }
    } catch {}
    return trimmed;
  }

  private executeQrValidation(token: string): void {
    this.isValidatingQr.set(true);

    const obs =
      this.qrMode() === 'clinic'
        ? this.service.validateClinicQr(this.qrTargetId(), token)
        : this.service.validatePrepaidQr(this.qrTargetId(), token);

    obs.subscribe({
      next: res => {
        this.isValidatingQr.set(false);
        this.qrTokenInput.set('');
        const d = res?.data || {};
        const isCoupon = d.type === 'coupon';
        const personName = d.student_name || d.socio_name || 'Socio Verificado';
        const mem = d.member_number || d.membership_number || '';
        const nowStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

        if (!d.already_checked) {
          this.qrPresentCount.update(n => n + 1);
        }

        if (this.qrMode() === 'prepaid') {
          this.playTone(880, 140);
          this.qrResult.set({
            state: 'green',
            initials: this.makeInitials(personName),
            statusHeader: `ACCESO PERMITIDO · LUGAR ASIGNADO: ${String(d.spot_label || 'VERIFICADO').toUpperCase()}`,
            name: personName,
            meta: `${mem ? 'Membresía ' + mem + ' · ' : ''}${d.already_checked ? 'Entrada ya registrada hoy' : 'Entrada QR sellada (' + nowStr + ')'} · ${this.qrTargetArea()}`,
            icon: 'bi-check-circle-fill',
          });
          if (this.selectedPrepaidId() === this.qrTargetId()) {
            this.selectPrepaidSession(this.qrTargetId());
          }
          this.loadAllPrepaidSessions();
        } else if (isCoupon) {
          this.playTone(740, 160);
          this.qrResult.set({
            state: 'blue',
            initials: this.makeInitials(personName),
            statusHeader: 'ACCESO PERMITIDO · CUPÓN DE EXCEPCIÓN',
            name: personName,
            meta: `${d.coupon_code ? 'Cupón ' + d.coupon_code + ' · ' : ''}${d.reason || 'Reposición autorizada'} · Entrada ${nowStr}`,
            icon: 'bi-ticket-perforated-fill',
          });
          if (this.selectedClinicDetail()?.clinic?.id === this.qrTargetId()) {
            this.refreshClinicDetailSilently(this.qrTargetId());
          }
        } else {
          this.playTone(880, 140);
          this.qrResult.set({
            state: 'green',
            initials: this.makeInitials(personName),
            statusHeader: 'ACCESO PERMITIDO · INSCRITO VIGENTE',
            name: personName,
            meta: `${mem ? 'Membresía ' + mem + ' · ' : ''}Ciclo ${d.cycle_number || ''} · ${d.already_checked ? 'Ya registrado hoy' : 'Entrada ' + nowStr + ' hrs'}`,
            icon: 'bi-check-circle-fill',
          });
          if (this.selectedClinicDetail()?.clinic?.id === this.qrTargetId()) {
            this.refreshClinicDetailSilently(this.qrTargetId());
          }
        }
      },
      error: err => {
        this.isValidatingQr.set(false);
        this.playTone(240, 260);
        const msg =
          err?.error?.message ||
          (this.qrMode() === 'prepaid'
            ? 'No cuenta con lugar reservado en esta sesión o su vigencia expiró. Solo el socio puede reservar.'
            : 'Código QR no válido o pertenece a un ciclo vencido.');
        this.qrResult.set({
          state: 'red',
          initials: 'QR',
          statusHeader:
            this.qrMode() === 'prepaid'
              ? 'ACCESO DENEGADO · SIN RESERVA O SIN VIGENCIA'
              : 'ACCESO DENEGADO · PASE NO VÁLIDO / CICLO VENCIDO',
          name: 'Validación Rechazada',
          meta: msg,
          icon: 'bi-x-octagon-fill',
        });
      },
    });
  }

  private refreshClinicDetailSilently(clinicId: number): void {
    this.service.getClinicaDetail(clinicId).subscribe({
      next: res => {
        if (res?.data) this.selectedClinicDetail.set(res.data);
      },
      error: () => {},
    });
  }

  private playTone(freq: number, durationMs: number): void {
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        try {
          osc.stop();
          ctx.close();
        } catch {}
      }, durationMs);
    } catch {}
  }

  // ── Avisos de Cambio / Ausencia + Enlace Directo wa.me ─────────────────────
  loadAvisos(): void {
    this.service.getAvisosCambio().subscribe({
      next: res => {
        if (res?.success) this.avisosCambio.set(res.data || []);
      },
      error: () => {},
    });
  }

  openAvisoModal(
    type?: 'clinic' | 'prepaid_session' | 'schedule' | 'activity',
    id?: number | null
  ): void {
    this.showAvatarMenu.set(false);
    const opts = this.avisoTargetOptions();
    if (type && id) {
      const wantedKey = `${type}:${id}`;
      const match = opts.find(o => o.key === wantedKey);
      if (match) {
        this.selectedAvisoOptionKey.set(match.key);
      } else if (opts.length > 0) {
        this.selectedAvisoOptionKey.set(opts[0].key);
      }
    } else if (!this.selectedAvisoOptionKey() && opts.length > 0) {
      this.selectedAvisoOptionKey.set(opts[0].key);
    }

    const today = this.todayIsoDate();
    this.avisoStartDate.set(today);
    this.avisoEndDate.set(today);
    this.avisoReasonDetail.set('');
    this.avisoError.set(null);
    this.avisoSuccessData.set(null);
    this.showAvisoModal.set(true);
  }

  closeAvisoModal(): void {
    this.showAvisoModal.set(false);
  }

  openMisAvisosFromDropdown(): void {
    this.showAvatarMenu.set(false);
    this.loadAvisos();
    this.showMisAvisosModal.set(true);
  }

  openProfileFromDropdown(): void {
    this.showAvatarMenu.set(false);
    this.passwordErr.set(null);
    this.passwordMsg.set(null);
    this.showProfileModal.set(true);
  }

  onAvisoStartDateChange(val: string): void {
    this.avisoStartDate.set(val);
    if (this.avisoEndDate() < val) {
      this.avisoEndDate.set(val);
    }
  }

  submitAvisoCambio(): void {
    const opt = this.selectedAvisoOption();
    const reasonId = this.avisoReasonId();
    const detail = this.avisoReasonDetail().trim();
    const start = this.avisoStartDate();
    const end = this.avisoEndDate() || start;

    if (!opt) {
      this.avisoError.set('Selecciona la clínica, clase de pago o actividad afectada.');
      return;
    }
    if (!start || end < start) {
      this.avisoError.set('La fecha fin no puede ser anterior a la fecha de inicio.');
      return;
    }
    if (!reasonId || !detail) {
      this.avisoError.set('Selecciona una causa oficial del catálogo y escribe el motivo detallado.');
      return;
    }

    this.avisoError.set(null);
    this.isSendingAviso.set(true);

    this.service
      .createAvisoCambio({
        target_type: opt.target_type,
        clinic_id: opt.clinic_id ?? null,
        prepaid_package_id: opt.prepaid_package_id ?? null,
        prepaid_session_id: opt.prepaid_session_id ?? null,
        horario_id: opt.horario_id ?? null,
        actividad_id: opt.actividad_id ?? null,
        start_date: start,
        end_date: end,
        reason_id: Number(reasonId),
        reason_detail: detail,
      })
      .subscribe({
        next: res => {
          this.isSendingAviso.set(false);
          this.avisoSuccessData.set(res?.data || null);
          this.loadAvisos();
          this.loadAgenda(this.currentWeekStart() || undefined);
        },
        error: err => {
          this.isSendingAviso.set(false);
          this.avisoError.set(err?.error?.message || 'No se pudo enviar el aviso a Coordinación.');
        },
      });
  }

  // ── Perfil / Contraseña / Logout ───────────────────────────────────────────
  submitChangePassword(): void {
    if (!this.currentPassword || this.newPassword.length < 6) {
      this.passwordErr.set('Ingresa tu contraseña actual y una nueva de mínimo 6 caracteres.');
      return;
    }
    this.passwordErr.set(null);
    this.passwordMsg.set(null);
    this.isChangingPassword.set(true);

    this.service.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: res => {
        this.isChangingPassword.set(false);
        this.passwordMsg.set(res?.message || 'Contraseña actualizada correctamente.');
        this.currentPassword = '';
        this.newPassword = '';
      },
      error: err => {
        this.isChangingPassword.set(false);
        this.passwordErr.set(err?.error?.message || 'No se pudo actualizar la contraseña.');
      },
    });
  }

  logout(): void {
    this.showAvatarMenu.set(false);
    this.stopQrCamera();
    this.service.logout(true);
  }

  // ── Helpers de Formato ─────────────────────────────────────────────────────
  makeInitials(name: string): string {
    return (name || 'IN')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() || '')
      .join('');
  }

  fmtTime(val: string | null | undefined): string {
    if (!val) return '';
    return String(val).slice(0, 5);
  }

  fmtTimestampClock(ts: string | null | undefined): string {
    if (!ts) return '';
    const m = String(ts).match(/(\d{2}:\d{2})/);
    return m ? m[1] : String(ts).slice(0, 5);
  }

  dayShortName(isoDay: any): string {
    const map: Record<number, string> = {
      1: 'Lun',
      2: 'Mar',
      3: 'Mié',
      4: 'Jue',
      5: 'Vie',
      6: 'Sáb',
      7: 'Dom',
    };
    return map[Number(isoDay)] || '';
  }

  avisoTargetTitle(a: any): string {
    if (a.clinic_name) return `Clínica: ${a.clinic_name}`;
    if (a.prepaid_package_name) {
      const extra = a.prepaid_session_date ? ` (${a.prepaid_session_date} ${this.fmtTime(a.prepaid_session_time)})` : '';
      return `Clase de Pago: ${a.prepaid_package_name}${extra}`;
    }
    if (a.actividad_name) return `Actividad: ${a.actividad_name}`;
    return 'Clase / Actividad asignada';
  }
}
