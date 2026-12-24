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
import { Subject, Subscription, of } from 'rxjs';
import { debounceTime, switchMap, catchError } from 'rxjs/operators';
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
  needsSpotSelection?: boolean;
  walkinUserPackageId?: number | null;
  walkinSocioName?: string | null;
  walkinMembership?: string | null;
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
  busyAttendanceKey = signal<string | null>(null);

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

  // ── Buscador / Escáner Unificado Spotlight (Patrón Servicio Médico) ───────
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
  qrNeedsPermissionBtn = signal<boolean>(false);
  qrTokenInput = signal<string>('');
  isValidatingQr = signal<boolean>(false);
  qrResult = signal<QrScanFeedback | null>(null);

  // Resultados Spotlight (búsqueda por número de socio/membresía o nombre + asignación walk-in)
  spotlightQuery = signal<string>('');
  isSearchingSpotlight = signal<boolean>(false);
  hasSearchedSpotlight = signal<boolean>(false);
  spotlightResults = signal<any[]>([]);
  spotlightAvailableSpots = signal<Array<{ position_id: number; etiqueta: string }>>([]);
  selectedWalkinPositionByPkg = signal<Record<number, number>>({});
  isProcessingWalkin = signal<boolean>(false);

  private spotlightSearchSubject = new Subject<string>();
  private spotlightSearchSub?: Subscription;

  private html5QrCode: Html5Qrcode | null = null;
  private isQrRunning = false;
  private lastDecodedToken = '';
  private lastDecodedTime = 0;
  private readonly QR_READER_ID = 'instructor-qr-reader';

  // ── Reloj sincronizado con servidor (para personal que NO refresca página) ─
  nowMs = signal<number>(Date.now());
  qrTargetWindowCloseMs = signal<number | null>(null);
  scheduleNotice = signal<string | null>(null);
  private serverOffsetMs = 0;
  private lastAgendaSyncAt = 0;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private silentRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private scheduleNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.handleResumeFromIdle();
    }
  };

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
    const now = this.nowMs();
    const todayStr = this.todayIsoDate();
    const items: any[] = [];

    const evalHorarioStatus = (startRaw?: string, endRaw?: string): 'open' | 'upcoming' | 'closed' => {
      if (!startRaw || !endRaw) return 'upcoming';
      const st = startRaw.length === 5 ? `${startRaw}:00` : startRaw;
      const en = endRaw.length === 5 ? `${endRaw}:00` : endRaw;
      const startMs = Date.parse(`${todayStr}T${st}`);
      let endMs = Date.parse(`${todayStr}T${en}`);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'upcoming';
      if (endMs <= startMs) endMs = startMs + 60 * 60_000;
      const openMs = startMs - 15 * 60_000;
      if (now < openMs) return 'upcoming';
      if (now > endMs) return 'closed';
      return 'open';
    };

    for (const c of ag?.clinics || []) {
      if (!c.runs_today) continue;
      const isSub = !!c.is_substitute || !!c.active_substitution;
      const timeStatus = this.getAttendanceWindowState(c).status;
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
        timeStatus,
        isPast: timeStatus === 'closed',
        raw: c,
        isSub,
      });
    }

    for (const ps of ag?.prepaid_sessions || []) {
      if (!ps.runs_today) continue;
      const isSub = !!ps.is_substitute;
      const timeStatus = this.getAttendanceWindowState(ps).status;
      items.push({
        entryType: 'prepaid',
        cardClass: isSub ? 'type-suplencia' : 'type-prepaid',
        pillClass: isSub ? 'pill-suplencia' : 'pill-prepaid',
        pillLabel: isSub ? 'Suplencia · Clase de Pago' : 'Clase de Pago · Prepagada',
        startTime: this.fmtTime(ps.start_time),
        endTime: this.fmtTime(ps.end_time),
        sortKey: String(ps.start_time || '00:00'),
        timeStatus,
        isPast: timeStatus === 'closed',
        raw: ps,
        isSub,
      });
    }

    for (const h of ag?.horarios || []) {
      if (!h.runs_today) continue;
      const timeStatus = evalHorarioStatus(h.hora_inicio, h.hora_fin);
      items.push({
        entryType: 'horario',
        cardClass: 'type-actividad',
        pillClass: 'pill-actividad',
        pillLabel: h.equipo_nombre ? 'Actividad / Entrenamiento' : 'Actividad Regular',
        startTime: this.fmtTime(h.hora_inicio),
        endTime: this.fmtTime(h.hora_fin),
        sortKey: String(h.hora_inicio || '00:00'),
        timeStatus,
        isPast: timeStatus === 'closed',
        raw: h,
        isSub: false,
      });
    }

    const orderRank: Record<string, number> = { open: 0, upcoming: 1, closed: 2 };
    return items.sort((a, b) => {
      const ra = orderRank[a.timeStatus] ?? 1;
      const rb = orderRank[b.timeStatus] ?? 1;
      if (ra !== rb) return ra - rb;
      return a.sortKey.localeCompare(b.sortKey);
    });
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

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.showQrModal()) {
      this.closeQrModal();
    }
  }

  @HostListener('window:focus')
  onWindowFocus(): void {
    this.handleResumeFromIdle();
  }

  ngOnInit(): void {
    this.setupSpotlightSearch();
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

    // Reloj reactivo cada 15s para abrir/cerrar clases automáticamente sin refrescar página
    this.clockTimer = setInterval(() => {
      const current = Date.now() + this.serverOffsetMs;
      this.nowMs.set(current);
      const closeMs = this.qrTargetWindowCloseMs();
      if (this.showQrModal() && closeMs !== null && current > closeMs) {
        this.closeQrModal();
        this.showScheduleNotice('El horario de esta clase finalizó. Se cerró el escáner automáticamente.');
      }
    }, 15_000);

    // Refresco silencioso cada 5 minutos si la pestaña está visible
    this.silentRefreshTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.loadAgenda(this.currentWeekStart() || undefined, true);
      }
    }, 5 * 60_000);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  ngOnDestroy(): void {
    this.spotlightSearchSub?.unsubscribe();
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.silentRefreshTimer) clearInterval(this.silentRefreshTimer);
    if (this.scheduleNoticeTimer) clearTimeout(this.scheduleNoticeTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.stopQrCamera();
    if (typeof document !== 'undefined') {
      document.body.classList.remove('modal-open');
      document.body.style.overflow = '';
    }
  }

  private syncServerClock(serverNowIso?: string | null): void {
    if (!serverNowIso) return;
    const parsed = Date.parse(serverNowIso);
    if (!Number.isNaN(parsed)) {
      this.serverOffsetMs = parsed - Date.now();
      this.nowMs.set(Date.now() + this.serverOffsetMs);
    }
  }

  private handleResumeFromIdle(): void {
    const current = Date.now() + this.serverOffsetMs;
    this.nowMs.set(current);

    const closeMs = this.qrTargetWindowCloseMs();
    if (this.showQrModal() && closeMs !== null && current > closeMs) {
      this.closeQrModal();
      this.showScheduleNotice('El horario de esta clase finalizó. Se cerró el escáner automáticamente.');
    }

    const nowDateStr = new Date(current).toISOString().slice(0, 10);
    const agendaDateStr = this.agendaData()?.date || '';
    const staleMs = Date.now() - this.lastAgendaSyncAt;
    if ((agendaDateStr && nowDateStr !== agendaDateStr) || staleMs > 5 * 60_000) {
      this.loadAgenda(undefined, true);
    }
  }

  showScheduleNotice(msg: string): void {
    this.scheduleNotice.set(msg);
    if (this.scheduleNoticeTimer) clearTimeout(this.scheduleNoticeTimer);
    this.scheduleNoticeTimer = setTimeout(() => {
      this.scheduleNotice.set(null);
    }, 5000);
  }

  getAttendanceWindowState(item: any): {
    status: 'upcoming' | 'open' | 'closed';
    canTakeAttendance: boolean;
    reason: string | null;
  } {
    const now = this.nowMs();
    const openAt = item?.window_open_at ? Date.parse(item.window_open_at) : NaN;
    const closeAt = item?.window_close_at ? Date.parse(item.window_close_at) : NaN;

    if (!Number.isNaN(openAt) && !Number.isNaN(closeAt)) {
      if (now < openAt) {
        const dt = new Date(openAt);
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        return {
          status: 'upcoming',
          canTakeAttendance: false,
          reason: `Disponible a partir de las ${hh}:${mm} hrs.`,
        };
      }
      if (now > closeAt) {
        const dt = new Date(closeAt);
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        return {
          status: 'closed',
          canTakeAttendance: false,
          reason: `Horario cerrado (finalizó a las ${hh}:${mm} hrs).`,
        };
      }
      return { status: 'open', canTakeAttendance: true, reason: null };
    }

    const status = (item?.attendance_status || 'open') as 'upcoming' | 'open' | 'closed';
    const can = item?.can_take_attendance !== undefined ? !!item.can_take_attendance : status === 'open';
    return {
      status,
      canTakeAttendance: can,
      reason: item?.window_reason || (can ? null : 'Fuera del horario permitido para pasar lista.'),
    };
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

  loadAgenda(weekStart?: string, silent = false): void {
    this.service.getAgenda(undefined, weekStart).subscribe({
      next: res => {
        if (res?.success && res?.data) {
          this.agendaData.set(res.data);
          this.syncServerClock(res.data.server_now);
          this.lastAgendaSyncAt = Date.now();
          this.currentWeekStart.set(res.data.week_start || '');
          if (!silent) {
            this.selectedWeekDate.set('');
          }
        }
        if (!silent) {
          this.isLoading.set(false);
        }
      },
      error: () => {
        if (!silent) {
          this.isLoading.set(false);
        }
      },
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
        ? `Presente ${this.fmtTimestampClock(sp.attended_at)}`
        : 'Presente'
      : isReserved
      ? 'Toca para lista'
      : 'Libre';

    return {
      kind: 'spot',
      key: `s-${sp.position_id || sp.etiqueta}`,
      positionId: sp.position_id ? Number(sp.position_id) : null,
      reservationId: sp.reservation_id ? Number(sp.reservation_id) : null,
      status: st,
      label: sp.etiqueta || 'Lugar',
      socioShort: shortName,
      tileClass,
      badgeClass,
      timeLabel,
    };
  }

  // ── Pase de Lista Escolar Directo (Niños sin celular / Reservados sin celular) ─
  toggleClinicManualAttendance(clinicId: number, student: any, present: boolean): void {
    const key = `clinic-enr-${student.id}`;
    if (this.busyAttendanceKey() === key) return;
    this.busyAttendanceKey.set(key);

    this.service
      .manualClinicAttendance(Number(clinicId), {
        enrollment_id: Number(student.id),
        present,
      })
      .subscribe({
        next: () => {
          this.busyAttendanceKey.set(null);
          if (present) this.playTone(880, 110);
          this.refreshClinicDetailSilently(Number(clinicId));
        },
        error: () => this.busyAttendanceKey.set(null),
      });
  }

  absentConfirmTarget = signal<{ clinicId: number; student: any } | null>(null);

  markClinicAbsent(clinicId: number, student: any): void {
    const key = `clinic-enr-${student.id}`;
    if (this.busyAttendanceKey() === key) return;
    this.absentConfirmTarget.set({ clinicId: Number(clinicId), student });
  }

  cancelClinicAbsent(): void {
    this.absentConfirmTarget.set(null);
  }

  confirmClinicAbsent(): void {
    const target = this.absentConfirmTarget();
    if (!target) return;
    const { clinicId, student } = target;
    const key = `clinic-enr-${student.id}`;
    if (this.busyAttendanceKey() === key) return;

    this.busyAttendanceKey.set(key);

    this.service
      .manualClinicAttendance(Number(clinicId), {
        enrollment_id: Number(student.id),
        status: 'absent',
      })
      .subscribe({
        next: () => {
          this.busyAttendanceKey.set(null);
          this.absentConfirmTarget.set(null);
          this.refreshClinicDetailSilently(Number(clinicId));
        },
        error: () => {
          this.busyAttendanceKey.set(null);
          this.absentConfirmTarget.set(null);
        },
      });
  }

  redeemClinicCouponManual(clinicId: number, coupon: any): void {
    const key = `clinic-coup-${coupon.coupon_id}`;
    if (this.busyAttendanceKey() === key) return;
    this.busyAttendanceKey.set(key);

    this.service
      .manualClinicAttendance(Number(clinicId), {
        coupon_id: Number(coupon.coupon_id),
        present: true,
      })
      .subscribe({
        next: () => {
          this.busyAttendanceKey.set(null);
          this.playTone(740, 130);
          this.refreshClinicDetailSilently(Number(clinicId));
        },
        error: () => this.busyAttendanceKey.set(null),
      });
  }

  togglePrepaidManualAttendance(sessionId: number, reservationId: number, present: boolean): void {
    const key = `prepaid-res-${reservationId}`;
    if (this.busyAttendanceKey() === key || !reservationId) return;
    this.busyAttendanceKey.set(key);

    this.service.manualPrepaidAttendance(Number(sessionId), Number(reservationId), present).subscribe({
      next: () => {
        this.busyAttendanceKey.set(null);
        if (present) this.playTone(880, 110);
        if (this.selectedPrepaidId() === Number(sessionId)) {
          this.refreshPrepaidDetailSilently(Number(sessionId));
        }
        this.loadAllPrepaidSessions();
      },
      error: () => this.busyAttendanceKey.set(null),
    });
  }

  selectedCouponSpotById = signal<Record<number, number>>({});

  setCouponSpotSelection(couponId: number, posId: number | string): void {
    this.selectedCouponSpotById.set({
      ...this.selectedCouponSpotById(),
      [Number(couponId)]: Number(posId),
    });
  }

  redeemPrepaidCouponManual(sessionId: number, coupon: any): void {
    const key = `prepaid-coup-${coupon.coupon_id}`;
    if (this.busyAttendanceKey() === key) return;
    this.busyAttendanceKey.set(key);

    const chosenPosId = this.selectedCouponSpotById()[Number(coupon.coupon_id)] || null;
    this.service.redeemPrepaidCouponManual(Number(sessionId), Number(coupon.coupon_id), chosenPosId).subscribe({
      next: () => {
        this.busyAttendanceKey.set(null);
        this.playTone(740, 130);
        if (this.selectedPrepaidId() === Number(sessionId)) {
          this.refreshPrepaidDetailSilently(Number(sessionId));
        }
        this.loadAllPrepaidSessions();
      },
      error: () => this.busyAttendanceKey.set(null),
    });
  }

  onSpotTileClick(cell: any): void {
    const sid = this.selectedPrepaidId();
    if (!sid || !cell || cell.kind !== 'spot') return;
    if (cell.status === 'reserved' && cell.reservationId) {
      this.togglePrepaidManualAttendance(sid, cell.reservationId, true);
    }
  }

  private refreshPrepaidDetailSilently(sessionId: number): void {
    this.service.getClasePagoSessionDetail(sessionId).subscribe({
      next: res => {
        if (res?.data) {
          this.selectedPrepaidDetail.set(res.data);
          if (Array.isArray(res.data.available_spots) && this.qrMode() === 'prepaid' && this.qrTargetId() === sessionId) {
            this.spotlightAvailableSpots.set(res.data.available_spots);
          }
        }
      },
      error: () => {},
    });
  }

  // ── Buscador / Escáner Unificado Spotlight (Patrón Servicio Médico) ────────
  private setupSpotlightSearch(): void {
    this.spotlightSearchSub = this.spotlightSearchSubject
      .pipe(
        debounceTime(240),
        switchMap(rawTerm => {
          const clean = (rawTerm || '').trim();
          if (!this.showQrModal()) return of(null);

          // Si parece lectura directa de pistola QR (MEMBER:..., CUP-..., URL o token largo)
          if (this.looksLikeDirectQrScan(clean)) {
            this.executeQrValidation(clean);
            return of(null);
          }

          const isNumeric = /^\d+$/.test(clean);
          if (!clean || (!isNumeric && clean.length < 2)) {
            this.isSearchingSpotlight.set(false);
            this.hasSearchedSpotlight.set(false);
            this.spotlightResults.set([]);
            return of(null);
          }

          this.isSearchingSpotlight.set(true);
          this.hasSearchedSpotlight.set(true);

          if (this.qrMode() === 'clinic') {
            return this.service
              .searchSociosForClinic(this.qrTargetId(), clean)
              .pipe(catchError(() => of({ success: false, data: { results: [] } })));
          }
          return this.service
            .searchSociosForPrepaidSession(this.qrTargetId(), clean)
            .pipe(catchError(() => of({ success: false, data: { results: [], available_spots: [] } })));
        })
      )
      .subscribe((res: any) => {
        this.isSearchingSpotlight.set(false);
        if (!res) return;

        const list = Array.isArray(res?.data?.results) ? res.data.results : [];
        this.spotlightResults.set(list);

        if (Array.isArray(res?.data?.available_spots)) {
          this.spotlightAvailableSpots.set(res.data.available_spots);
          const firstSpot = res.data.available_spots[0]?.position_id;
          if (firstSpot) {
            const nextMap = { ...this.selectedWalkinPositionByPkg() };
            for (const item of list) {
              if (item.user_prepaid_package_id && !nextMap[item.user_prepaid_package_id]) {
                nextMap[item.user_prepaid_package_id] = Number(firstSpot);
              }
            }
            this.selectedWalkinPositionByPkg.set(nextMap);
          }
        }
      });
  }

  private looksLikeDirectQrScan(val: string): boolean {
    if (!val) return false;
    const upper = val.toUpperCase();
    return (
      upper.startsWith('MEMBER:') ||
      upper.startsWith('CUP-') ||
      upper.startsWith('PCUP-') ||
      upper.startsWith('ENR-') ||
      upper.startsWith('PPK-') ||
      upper.startsWith('CLN-') ||
      val.includes('http://') ||
      val.includes('https://') ||
      (val.length >= 24 && !val.includes(' '))
    );
  }

  onSpotlightInputChange(val: string): void {
    this.spotlightQuery.set(val);
    this.qrTokenInput.set(val);
    this.spotlightSearchSubject.next(val);
  }

  onSpotlightEnter(): void {
    const val = (this.spotlightQuery() || '').trim();
    if (!val) return;
    if (this.looksLikeDirectQrScan(val)) {
      this.executeQrValidation(val);
      return;
    }
    // Si ya hay un único resultado elegible inmediato, ejecutar o forzar búsqueda
    this.spotlightSearchSubject.next(val);
  }

  clearSpotlightQuery(): void {
    this.spotlightQuery.set('');
    this.qrTokenInput.set('');
    this.spotlightResults.set([]);
    this.hasSearchedSpotlight.set(false);
    this.isSearchingSpotlight.set(false);
    this.focusSpotlightInput();
  }

  private focusSpotlightInput(): void {
    setTimeout(() => {
      if (typeof document !== 'undefined') {
        const el = document.getElementById('inst-spotlight-input') as HTMLInputElement | null;
        el?.focus();
      }
    }, 80);
  }

  setWalkinSpotForPkg(userPkgId: number, posId: any): void {
    this.selectedWalkinPositionByPkg.update(curr => ({
      ...curr,
      [Number(userPkgId)]: Number(posId),
    }));
  }

  checkInFromSpotlightItem(item: any): void {
    const targetId = this.qrTargetId();
    const nowStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

    if (this.qrMode() === 'clinic') {
      if (item.enrollment_id) {
        this.service
          .manualClinicAttendance(targetId, { enrollment_id: Number(item.enrollment_id), present: true })
          .subscribe({
            next: () => {
              this.playTone(880, 140);
              this.qrPresentCount.update(n => n + 1);
              this.qrResult.set({
                state: 'green',
                initials: this.makeInitials(item.full_name),
                statusHeader: 'PASE DE LISTA REGISTRADO · INSCRITO VIGENTE',
                name: item.full_name,
                meta: `${item.member_number ? 'Socio #' + item.member_number + ' · ' : ''}Entrada confirmada (${nowStr})`,
                icon: 'bi-check-circle-fill',
              });
              this.refreshClinicDetailSilently(targetId);
              this.spotlightSearchSubject.next(this.spotlightQuery());
            },
            error: err => {
              this.playTone(240, 220);
              this.qrResult.set({
                state: 'red',
                initials: '!',
                statusHeader: 'NO SE PUDO REGISTRAR ASISTENCIA',
                name: item.full_name,
                meta: err?.error?.message || 'Verifica la inscripción del alumno.',
                icon: 'bi-x-octagon-fill',
              });
            },
          });
      } else if (item.coupon_id) {
        this.service
          .manualClinicAttendance(targetId, { coupon_id: Number(item.coupon_id), present: true })
          .subscribe({
            next: () => {
              this.playTone(740, 150);
              this.qrPresentCount.update(n => n + 1);
              this.qrResult.set({
                state: 'blue',
                initials: this.makeInitials(item.full_name),
                statusHeader: 'PASE REGISTRADO · CUPÓN DE EXCEPCIÓN',
                name: item.full_name,
                meta: `Cupón ${item.member_number || ''} · Entrada confirmada (${nowStr})`,
                icon: 'bi-ticket-perforated-fill',
              });
              this.refreshClinicDetailSilently(targetId);
              this.spotlightSearchSubject.next(this.spotlightQuery());
            },
          });
      }
      return;
    }

    // Modo Clases de Pago: socio que ya tenía reserva activa en la sesión
    if (item.reservation_id) {
      this.service.manualPrepaidAttendance(targetId, Number(item.reservation_id), true).subscribe({
        next: res => {
          const d = res?.data || {};
          this.playTone(880, 140);
          this.qrPresentCount.update(n => n + 1);
          this.qrResult.set({
            state: 'green',
            initials: this.makeInitials(item.full_name),
            statusHeader: `ASISTENCIA CONFIRMADA · LUGAR: ${String(d.spot_label || item.spot_label || '').toUpperCase()}`,
            name: item.full_name,
            meta: `${item.member_number ? 'Socio #' + item.member_number + ' · ' : ''}Entrada manual (${nowStr})`,
            icon: 'bi-check-circle-fill',
          });
          if (this.selectedPrepaidId() === targetId) {
            this.refreshPrepaidDetailSilently(targetId);
          }
          this.loadAllPrepaidSessions();
          this.spotlightSearchSubject.next(this.spotlightQuery());
        },
      });
    } else if (this.qrMode() === 'prepaid' && item.coupon_id) {
      const chosenPosId =
        this.selectedCouponSpotById()[Number(item.coupon_id)] ||
        this.spotlightAvailableSpots()[0]?.position_id ||
        null;
      this.service.redeemPrepaidCouponManual(targetId, Number(item.coupon_id), chosenPosId).subscribe({
        next: res => {
          const d = res?.data || {};
          this.playTone(740, 150);
          this.qrPresentCount.update(n => n + 1);
          this.qrResult.set({
            state: 'green',
            initials: this.makeInitials(item.full_name),
            statusHeader: d.overcapacity
              ? 'CUPÓN CANJEADO · SOBRECUPO (AVISADO A COORDINACIÓN)'
              : `CUPÓN CANJEADO · LUGAR: ${String(d.spot_label || 'OK').toUpperCase()}`,
            name: item.full_name,
            meta: `${item.coupon_code || 'Cupón'} · Entrada confirmada (${nowStr})`,
            icon: 'bi-ticket-perforated-fill',
          });
          if (this.selectedPrepaidId() === targetId) {
            this.refreshPrepaidDetailSilently(targetId);
          }
          this.loadAllPrepaidSessions();
          this.spotlightSearchSubject.next(this.spotlightQuery());
        },
        error: err => {
          this.playTone(240, 220);
          this.qrResult.set({
            state: 'red',
            initials: '!',
            statusHeader: 'NO SE PUDO CANJEAR EL CUPÓN',
            name: item.full_name,
            meta: err?.error?.message || 'Error al canjear el cupón.',
            icon: 'bi-x-circle-fill',
          });
        },
      });
    }
  }

  confirmWalkInPrepaidFromSpotlight(userPkgId: number, socioName: string, memberNumber?: string): void {
    const sessionId = this.qrTargetId();
    const chosenPos =
      this.selectedWalkinPositionByPkg()[Number(userPkgId)] ||
      this.spotlightAvailableSpots()[0]?.position_id ||
      0;

    if (!userPkgId || !chosenPos || this.isProcessingWalkin()) return;
    this.isProcessingWalkin.set(true);

    this.service.walkInPrepaidSession(sessionId, Number(userPkgId), Number(chosenPos)).subscribe({
      next: res => {
        this.isProcessingWalkin.set(false);
        const d = res?.data || {};
        const nowStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
        this.playTone(880, 160);
        this.qrPresentCount.update(n => n + 1);
        this.qrTotalCount.update(n => n + 1);
        this.qrResult.set({
          state: 'green',
          initials: this.makeInitials(socioName || d.socio_name || 'SC'),
          statusHeader: `INGRESO Y LUGAR ASIGNADO: ${String(d.spot_label || '').toUpperCase()}`,
          name: d.socio_name || socioName,
          meta: `${(d.membership_number || memberNumber) ? 'Socio #' + (d.membership_number || memberNumber) + ' · ' : ''}1 clase descontada (quedan ${d.remaining_classes ?? 0}) · Entrada ${nowStr}`,
          icon: 'bi-check-circle-fill',
        });

        // Quitar el lugar recién ocupado de la lista local de disponibles
        this.spotlightAvailableSpots.update(spots =>
          spots.filter(s => Number(s.position_id) !== Number(chosenPos))
        );
        if (this.selectedPrepaidId() === sessionId) {
          this.refreshPrepaidDetailSilently(sessionId);
        }
        this.loadAllPrepaidSessions();
        if (this.spotlightQuery().trim()) {
          this.spotlightSearchSubject.next(this.spotlightQuery());
        }
      },
      error: err => {
        this.isProcessingWalkin.set(false);
        this.playTone(240, 240);
        this.qrResult.set({
          state: 'red',
          initials: '!',
          statusHeader: 'NO SE PUDO ASIGNAR EL LUGAR',
          name: socioName,
          meta: err?.error?.message || 'Verifica que aún haya lugares libres y saldo activo.',
          icon: 'bi-x-octagon-fill',
        });
      },
    });
  }

  openClinicQrScanner(clinic: any, openCameraImmediately = false): void {
    const win = this.getAttendanceWindowState(clinic);
    if (!win.canTakeAttendance) {
      this.showScheduleNotice(win.reason || 'Solo puedes pasar lista en el horario actual de esta clase.');
      return;
    }

    const total = Number(clinic.current_enrolled_count || 0);
    const present =
      this.selectedClinicDetail()?.clinic?.id === clinic.id
        ? this.clinicPresentTodayCount()
        : 0;
    const closeAt = clinic?.window_close_at ? Date.parse(clinic.window_close_at) : NaN;
    this.qrTargetWindowCloseMs.set(Number.isNaN(closeAt) ? null : closeAt);

    this.openQrOverlay(
      'clinic',
      Number(clinic.id),
      clinic.name,
      `Ciclo ${clinic.current_cycle || 1}`,
      clinic.area_name || clinic.location_name || 'Área asignada',
      present,
      total,
      openCameraImmediately
    );

    this.service.startScanSession('clinic', Number(clinic.id), 'qr_modal').subscribe({
      error: (err) => {
        if (err?.status === 403 && err?.error?.code === 'OUTSIDE_SCHEDULE_WINDOW') {
          this.closeQrModal();
          this.showScheduleNotice(err?.error?.message || 'Fuera del horario permitido.');
        }
      },
    });
  }

  openPrepaidQrScanner(session: any, openCameraImmediately = false): void {
    const win = this.getAttendanceWindowState(session);
    if (!win.canTakeAttendance) {
      this.showScheduleNotice(win.reason || 'Solo puedes pasar lista en el horario actual de esta clase.');
      return;
    }

    const sid = Number(session.session_id);
    const total = Number(session.booked_count || 0);
    const present =
      this.selectedPrepaidId() === sid
        ? this.prepaidAttendedCount()
        : Number(session.attended_count || 0);
    const closeAt = session?.window_close_at ? Date.parse(session.window_close_at) : NaN;
    this.qrTargetWindowCloseMs.set(Number.isNaN(closeAt) ? null : closeAt);

    this.openQrOverlay(
      'prepaid',
      sid,
      session.package_name,
      `Clase de Pago · ${this.fmtTime(session.start_time)} – ${this.fmtTime(session.end_time)}`,
      session.area_name || session.location_name || 'Salón asignado',
      present,
      total,
      openCameraImmediately
    );

    this.service.startScanSession('prepaid_session', sid, 'qr_modal').subscribe({
      error: (err) => {
        if (err?.status === 403 && err?.error?.code === 'OUTSIDE_SCHEDULE_WINDOW') {
          this.closeQrModal();
          this.showScheduleNotice(err?.error?.message || 'Fuera del horario permitido.');
        }
      },
    });

    // Pre-cargar lugares libres reales de la sesión para asignaciones walk-in inmediatas
    this.service.searchSociosForPrepaidSession(sid, '').subscribe({
      next: res => {
        if (Array.isArray(res?.data?.available_spots)) {
          this.spotlightAvailableSpots.set(res.data.available_spots);
        }
      },
      error: () => {},
    });
  }

  private openQrOverlay(
    mode: 'clinic' | 'prepaid',
    targetId: number,
    title: string,
    badge: string,
    area: string,
    present: number,
    total: number,
    openCameraImmediately = false
  ): void {
    this.qrMode.set(mode);
    this.qrTargetId.set(targetId);
    this.qrTargetTitle.set(title);
    this.qrTargetBadge.set(badge);
    this.qrTargetArea.set(area);
    this.qrPresentCount.set(present);
    this.qrTotalCount.set(total);
    this.qrTokenInput.set('');
    this.spotlightQuery.set('');
    this.spotlightResults.set([]);
    this.hasSearchedSpotlight.set(false);
    this.isSearchingSpotlight.set(false);
    this.qrResult.set(null);
    this.qrCameraError.set(null);
    this.qrNeedsPermissionBtn.set(false);
    this.lastDecodedToken = '';
    this.showQrModal.set(true);

    this.focusSpotlightInput();
    if (openCameraImmediately) {
      setTimeout(() => this.startQrCamera(), 180);
    }
  }

  closeQrModal(): void {
    const targetId = this.qrTargetId();
    if (this.showQrModal() && targetId > 0) {
      const targetType = this.qrMode() === 'clinic' ? 'clinic' : 'prepaid_session';
      this.service.endScanSession(targetType, targetId).subscribe({ error: () => {} });
    }
    this.qrTargetWindowCloseMs.set(null);
    this.stopQrCamera();
    this.showQrModal.set(false);
  }

  toggleSpotlightCamera(): void {
    if (this.qrCameraActive() || this.qrCameraStarting()) {
      this.stopQrCamera();
    } else {
      this.startQrCamera();
    }
  }

  requestCameraPermissionExplicit(): void {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: true })
        .then(stream => {
          stream.getTracks().forEach(t => t.stop());
          this.qrNeedsPermissionBtn.set(false);
          this.startQrCamera();
        })
        .catch(() => {
          this.qrCameraError.set('El navegador bloqueó el permiso de cámara. Usa el buscador por número de socio o pistola arriba.');
        });
    } else {
      this.startQrCamera();
    }
  }

  startQrCamera(): void {
    if (this.isQrRunning || this.qrCameraStarting() || !this.showQrModal()) return;

    this.qrCameraError.set(null);
    this.qrNeedsPermissionBtn.set(false);
    this.qrCameraStarting.set(true);

    setTimeout(() => {
      if (typeof document === 'undefined' || !document.getElementById(this.QR_READER_ID)) {
        this.qrCameraStarting.set(false);
        return;
      }

      try {
        this.html5QrCode = new Html5Qrcode(this.QR_READER_ID);
        const config = { fps: 10, qrbox: { width: 220, height: 220 } };

        const tryStart = (facingMode: 'environment' | 'user') =>
          this.html5QrCode!.start(
            { facingMode },
            config,
            (decodedText: string) => {
              this.ngZone.run(() => this.onCameraQrDecoded(decodedText));
            },
            () => {}
          );

        // Igual que el Escáner de Servicio Médico: intenta trasera ('environment') y si falla cae a frontal ('user')
        tryStart('environment')
          .catch(() => tryStart('user'))
          .then(() => {
            this.ngZone.run(() => {
              this.isQrRunning = true;
              this.qrCameraActive.set(true);
              this.qrCameraStarting.set(false);
            });
          })
          .catch((err: any) => {
            this.ngZone.run(() => {
              this.isQrRunning = false;
              this.qrCameraActive.set(false);
              this.qrCameraStarting.set(false);
              const isPerm =
                err?.name === 'NotAllowedError' ||
                String(err?.message || '').toLowerCase().includes('permission');
              if (isPerm) {
                this.qrNeedsPermissionBtn.set(true);
                this.qrCameraError.set('La cámara está bloqueada por el navegador. Autoriza el acceso o busca por número de socio arriba.');
              } else {
                this.qrCameraError.set('No se detectó cámara disponible. Puedes buscar por número de socio, nombre o usar pistola lectora arriba.');
              }
              this.html5QrCode = null;
            });
          });
      } catch {
        this.isQrRunning = false;
        this.qrCameraActive.set(false);
        this.qrCameraStarting.set(false);
        this.qrCameraError.set('No se pudo inicializar el lector de cámara. Usa el buscador de socio arriba.');
        this.html5QrCode = null;
      }
    }, 120);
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
    const token = this.extractQrToken(this.qrTokenInput() || this.spotlightQuery());
    if (!token || this.isValidatingQr()) return;
    this.executeQrValidation(token);
  }

  /**
   * Parseo de códigos QR idéntico a Servicio Médico (`openDirectQrToken` / `onScan`):
   *  - Preserva formato `MEMBER:xxx:id` para que el backend identifique el carnet del socio
   *  - Extrae parámetro final tras `=` o segmento final tras `/` en URLs
   */
  private extractQrToken(raw: string): string {
    let trimmed = (raw || '').trim();
    if (!trimmed) return '';
    try {
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        trimmed = String(parsed.qr_token || parsed.token || parsed.code || trimmed).trim();
      }
    } catch {}
    if (trimmed.toUpperCase().startsWith('MEMBER:')) {
      return trimmed;
    }
    if (trimmed.includes('=')) {
      trimmed = trimmed.split('=').pop()?.trim() || trimmed;
    } else if (trimmed.includes('/')) {
      trimmed = trimmed.replace(/\/+$/, '').split('/').pop()?.trim() || trimmed;
    }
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
        this.spotlightQuery.set('');
        this.spotlightResults.set([]);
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
            meta: `${mem ? 'Socio #' + mem + ' · ' : ''}${d.already_checked ? 'Entrada ya registrada hoy' : 'Entrada QR sellada (' + nowStr + ')'} · ${this.qrTargetArea()}`,
            icon: 'bi-check-circle-fill',
          });
          if (this.selectedPrepaidId() === this.qrTargetId()) {
            this.refreshPrepaidDetailSilently(this.qrTargetId());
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
            meta: `${mem ? 'Socio #' + mem + ' · ' : ''}Ciclo ${d.cycle_number || ''} · ${d.already_checked ? 'Ya registrado hoy' : 'Entrada ' + nowStr + ' hrs'}`,
            icon: 'bi-check-circle-fill',
          });
          if (this.selectedClinicDetail()?.clinic?.id === this.qrTargetId()) {
            this.refreshClinicDetailSilently(this.qrTargetId());
          }
        }
      },
      error: err => {
        this.isValidatingQr.set(false);
        const errPayload = err?.error || {};
        if (errPayload?.needs_spot_selection && errPayload?.user_prepaid_package_id) {
          this.playTone(620, 140);
          const pkgId = Number(errPayload.user_prepaid_package_id);
          const firstSpot = this.spotlightAvailableSpots()[0]?.position_id;
          if (firstSpot && !this.selectedWalkinPositionByPkg()[pkgId]) {
            this.setWalkinSpotForPkg(pkgId, firstSpot);
          }
          this.qrResult.set({
            state: 'blue',
            initials: this.makeInitials(errPayload.socio_name || 'SC'),
            statusHeader: 'PAQUETE ACTIVO SIN LUGAR APARTADO · ASIGNAR LUGAR',
            name: errPayload.socio_name || 'Socio con saldo',
            meta: errPayload.message || 'Selecciona un lugar libre para registrar su entrada.',
            icon: 'bi-geo-alt-fill',
            needsSpotSelection: true,
            walkinUserPackageId: pkgId,
            walkinSocioName: errPayload.socio_name,
            walkinMembership: errPayload.membership_number,
          });
          return;
        }

        this.playTone(240, 260);
        const msg =
          errPayload?.message ||
          (this.qrMode() === 'prepaid'
            ? 'No cuenta con reserva ni paquete vigente para esta sesión.'
            : 'Código QR no válido o pertenece a un ciclo vencido.');
        this.qrResult.set({
          state: 'red',
          initials: 'QR',
          statusHeader:
            this.qrMode() === 'prepaid'
              ? 'ACCESO DENEGADO · SIN RESERVA O SIN CRÉDITOS'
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

  private isEndTimePassedToday(endTime?: string | null): boolean {
    if (!endTime) return false;
    const parts = String(endTime).trim().split(':');
    if (parts.length < 2) return false;
    const endMins = Number(parts[0]) * 60 + Number(parts[1]);
    if (Number.isNaN(endMins)) return false;
    const now = new Date(this.nowMs());
    const nowMins = now.getHours() * 60 + now.getMinutes();
    return nowMins > endMins;
  }

  canNotifyChangeForPrepaidSession(session: any): boolean {
    if (!session) return false;
    const today = this.todayIsoDate();
    const sDate = String(session.session_date || '').substring(0, 10);
    if (!sDate) return true;
    if (sDate < today) return false;
    if (sDate === today && this.isEndTimePassedToday(session.end_time)) return false;
    return true;
  }

  canNotifyChangeForClinic(clinic: any): boolean {
    if (!clinic) return false;
    const today = this.todayIsoDate();
    const endDate = String(clinic.end_date || '').substring(0, 10);
    if (endDate && endDate < today) return false;
    if (this.isEndTimePassedToday(clinic.end_time)) return false;
    return true;
  }

  canNotifyChangeForActivity(act: any): boolean {
    if (!act) return false;
    const schedules = Array.isArray(act.schedules) ? act.schedules : [];
    if (schedules.length === 0) return true;
    return schedules.some((s: any) => !this.isEndTimePassedToday(s?.hora_fin || s?.end_time));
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
