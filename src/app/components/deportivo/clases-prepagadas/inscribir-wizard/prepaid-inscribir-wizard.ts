import {
  Component, Input, Output, EventEmitter,
  ChangeDetectionStrategy, signal, computed, OnDestroy, inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject, debounceTime, distinctUntilChanged, switchMap, of, catchError, takeUntil } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { PrepaidPackage, UserPrepaidPackage } from '../prepaid-class.model';

export type WizardPaso = 'search' | 'family' | 'confirm' | 'done';

export interface PrepaidSocioSearchResult {
  id: number;
  entityid: string;
  fullname: string;
  email?: string;
  phone?: string;
  membership_id?: number;
  titular_id?: number | null;
  titular_name?: string | null;
  family?: {
    id: number;
    entityid: string;
    fullname: string;
    email?: string;
    phone?: string;
    parentesco: string;
    is_titular: boolean;
  }[];
}

export interface PrepaidPendingMember {
  socio_id: number;
  entityid: string;
  fullname: string;
  email?: string;
  phone?: string;
  parentesco: string;
  is_titular: boolean;
  selected: boolean;
  alreadyEnrolled: boolean;
  unitPrice: number;
  totalClasses: number;
}

@Component({
  selector: 'app-prepaid-inscribir-wizard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './prepaid-inscribir-wizard.html',
  styleUrls: ['./prepaid-inscribir-wizard.scss']
})
export class PrepaidInscribirWizardComponent implements OnDestroy {
  private http = inject(HttpClient);
  private searchApiUrl = `${environment.apiUrl}/deportivo/clinicas`;
  private prepaidApiUrl = `${environment.apiUrl}/deportivo/clases-prepagadas`;

  @Input({ required: true }) pkg!: PrepaidPackage;
  @Input() existingEnrollments: UserPrepaidPackage[] = [];
  @Output() inscripcionGuardada = new EventEmitter<void>();
  @Output() cerrar = new EventEmitter<void>();

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();

  readonly paso = signal<WizardPaso>('search');
  readonly searchTerm = signal<string>('');
  readonly buscando = signal<boolean>(false);
  readonly resultados = signal<PrepaidSocioSearchResult[]>([]);

  readonly selectedHostSocio = signal<PrepaidSocioSearchResult | null>(null);
  readonly pendingMembers = signal<PrepaidPendingMember[]>([]);
  readonly guardando = signal<boolean>(false);
  readonly alertMessage = signal<{ title: string; text: string; type?: 'success' | 'warning' | 'error' | 'info' } | null>(null);

  readonly paymentMethod = signal<'karlo_pay' | 'cash_register' | 'pos_terminal' | 'bank_transfer' | 'complimentary'>('karlo_pay');
  readonly sendPaymentLink = signal<boolean>(true);
  readonly billingEmail = signal<string>('');
  readonly billingPhone = signal<string>('');

  readonly nsSoId = signal<string | null>(null);
  readonly nsSoError = signal<string | null>(null);
  readonly checkoutPaymentUrl = signal<string | null>(null);
  readonly emailSent = signal<boolean>(false);
  readonly linkCopied = signal<boolean>(false);

  readonly miembrosActivos = computed(() =>
    this.pendingMembers().filter(m => m.selected && m.totalClasses > 0)
  );

  readonly totalPaquete = computed(() => {
    if (this.paymentMethod() === 'complimentary') {
      return 0;
    }
    return this.miembrosActivos().reduce((sum, m) => sum + (m.totalClasses * m.unitPrice), 0);
  });

  readonly totalClasesSeleccionadas = computed(() =>
    this.miembrosActivos().reduce((sum, m) => sum + m.totalClasses, 0)
  );

  constructor() {
    this.searchInput$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(q => {
        if (!q || q.trim().length < 2) {
          this.buscando.set(false);
          return of({ data: [] });
        }
        this.buscando.set(true);
        return this.http.get<{ success: boolean; data: PrepaidSocioSearchResult[] }>(
          `${this.searchApiUrl}/socios/buscar?q=${encodeURIComponent(q.trim())}`
        ).pipe(
          catchError(() => of({ success: false, data: [] }))
        );
      }),
      takeUntil(this.destroy$)
    ).subscribe(res => {
      this.resultados.set(res.data || []);
      this.buscando.set(false);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onSearchInput(q: string): void {
    this.searchTerm.set(q);
    this.searchInput$.next(q);
  }

  cleanDisplayName(raw: string): string {
    return (raw || '').replace(/^[A-Z0-9_-]+\s+/i, '').trim() || raw;
  }

  seleccionarSocio(socio: PrepaidSocioSearchResult): void {
    this.selectedHostSocio.set(socio);
    this.alertMessage.set(null);
    this.billingEmail.set(socio.email || '');
    this.billingPhone.set(socio.phone || '');

    const unitPrice = Number(this.pkg?.price_per_class || 0);
    const familia = (socio.family && socio.family.length > 0)
      ? socio.family
      : [{
          id: socio.id,
          entityid: socio.entityid,
          fullname: socio.fullname,
          email: socio.email,
          phone: socio.phone,
          parentesco: 'Titular',
          is_titular: true,
        }];

    const activeSocioIds = new Set(
      (this.existingEnrollments || [])
        .filter(e => ['active_unused', 'active', 'pending_payment'].includes(e.status))
        .map(e => Number(e.socio_id))
    );

    const mapped: PrepaidPendingMember[] = familia.map(f => {
      const hasActive = activeSocioIds.has(Number(f.id));
      return {
        socio_id: f.id,
        entityid: f.entityid,
        fullname: this.cleanDisplayName(f.fullname),
        email: f.email,
        phone: f.phone,
        parentesco: f.parentesco || (f.is_titular ? 'Titular' : 'Familiar'),
        is_titular: !!f.is_titular,
        selected: !hasActive && Number(f.id) === Number(socio.id),
        alreadyEnrolled: hasActive,
        unitPrice,
        totalClasses: 10,
      };
    });

    this.pendingMembers.set(mapped);
    this.paso.set('family');
  }

  toggleMiembro(m: PrepaidPendingMember): void {
    if (m.alreadyEnrolled) return;
    this.pendingMembers.update(list =>
      list.map(item => item.socio_id === m.socio_id ? { ...item, selected: !item.selected } : item)
    );
  }

  setMemberClasses(m: PrepaidPendingMember, count: number): void {
    const valid = Math.max(1, Math.min(100, Number(count) || 1));
    this.pendingMembers.update(list =>
      list.map(item => item.socio_id === m.socio_id ? { ...item, totalClasses: valid } : item)
    );
  }

  volver(): void {
    this.alertMessage.set(null);
    if (this.paso() === 'family') {
      this.paso.set('search');
    } else if (this.paso() === 'confirm') {
      this.paso.set('family');
    }
  }

  avanzarAConfirm(): void {
    if (this.miembrosActivos().length === 0) return;
    this.alertMessage.set(null);
    this.paso.set('confirm');
  }

  confirmarInscripcion(): void {
    const activos = this.miembrosActivos();
    if (activos.length === 0) return;

    if (this.paymentMethod() === 'karlo_pay' && this.sendPaymentLink() && !this.billingEmail().trim()) {
      this.alertMessage.set({
        title: 'Correo requerido',
        text: 'Ingresa un correo de contacto para enviar el enlace de pago Karlo Pay.',
        type: 'warning'
      });
      return;
    }

    this.guardando.set(true);
    this.alertMessage.set(null);

    const host = this.selectedHostSocio();
    const payload = {
      titular_id: host?.titular_id || host?.id || activos[0].socio_id,
      payment_method: this.paymentMethod(),
      send_payment_link: this.sendPaymentLink(),
      email: this.billingEmail().trim(),
      phone: this.billingPhone().trim(),
      attendees: activos.map(m => ({
        socio_id: m.socio_id,
        member_number: m.entityid,
        full_name: m.fullname,
        total_classes: m.totalClasses,
      })),
    };

    this.http.post<any>(`${this.prepaidApiUrl}/${this.pkg.id}/inscribir`, payload).subscribe({
      next: (res) => {
        this.guardando.set(false);
        const d = res?.data || {};
        this.nsSoId.set(d.ns_so_id || d.netsuite?.ns_so_id || null);
        this.nsSoError.set(d.ns_so_error || d.netsuite?.error || null);
        this.checkoutPaymentUrl.set(d.payment_url || d.karlopay?.payment_url || null);
        this.emailSent.set(!!d.email_sent);
        this.inscripcionGuardada.emit();
        this.paso.set('done');
      },
      error: (err) => {
        this.guardando.set(false);
        this.alertMessage.set({
          title: 'Error al inscribir',
          text: err?.error?.message || 'No se pudo completar la inscripción.',
          type: 'error'
        });
      }
    });
  }

  copiarEnlace(url: string): void {
    navigator.clipboard?.writeText(url);
    this.linkCopied.set(true);
    setTimeout(() => this.linkCopied.set(false), 2500);
  }

  cerrarModal(): void {
    this.cerrar.emit();
  }
}
