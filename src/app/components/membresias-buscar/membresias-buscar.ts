import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, catchError, debounceTime, distinctUntilChanged, of, switchMap, takeUntil } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ContentMenu } from '../content-menu/content-menu';
import { MembresiaService } from '../../services/membresia.service';
import {
  BuscarEstado,
  MembresiaResumen,
  MembresiaSugerencia,
  MensajeMembresia,
  SocioMembresia,
} from '../../models/membresia.model';

@Component({
  selector: 'app-membresias-buscar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ContentMenu],
  templateUrl: './membresias-buscar.html',
  styleUrls: ['./membresias-buscar.scss'],
})
export class MembresiasBuscarComponent {
  // ── Servicios ───────────────────────────────────────────────────────────────
  private readonly svc = inject(MembresiaService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('searchWrap') searchWrapRef?: ElementRef<HTMLElement>;

  // ── Estado de la UI ─────────────────────────────────────────────────────────
  estado: BuscarEstado = 'initial';
  query = '';

  // ── Sugerencias / Autocompletado ────────────────────────────────────────────
  sugerencias: MembresiaSugerencia[] = [];
  buscandoSugerencias = false;
  dropdownOpen = false;
  activeIndex = -1;
  private lastSugerenciasQuery = '';
  private readonly searchInput$ = new Subject<string>();
  private readonly cancelSuggestions$ = new Subject<void>();

  // ── Datos actuales ──────────────────────────────────────────────────────────
  membresia: MembresiaResumen | null = null;
  mensaje: MensajeMembresia | null = null;
  socios: SocioMembresia[] = [];

  // ── Tabla: ordenamiento y filas expandidas ──────────────────────────────────
  sortCol: keyof SocioMembresia | null = null;
  sortAsc = true;
  expandedRows: Record<string, boolean> = {};

  // ── Toast ───────────────────────────────────────────────────────────────────
  toastMsg = '';
  toastColor = '#16a34a';
  toastVisible = false;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Sync ────────────────────────────────────────────────────────────────────
  sincronizando = false;

  constructor() {
    this.searchInput$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((term) => {
          const clean = term.trim();
          if (clean.length < 2) {
            this.sugerencias = [];
            this.lastSugerenciasQuery = '';
            this.buscandoSugerencias = false;
            this.dropdownOpen = false;
            this.activeIndex = -1;
            this.cdr.markForCheck();
            return of(null);
          }

          this.buscandoSugerencias = true;
          this.dropdownOpen = true;
          this.cdr.markForCheck();

          return this.svc.sugerencias(clean, 15).pipe(
            takeUntil(this.cancelSuggestions$),
            catchError(() => of({ success: false, message: '', data: [] as MembresiaSugerencia[] }))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (!res) return;
        this.buscandoSugerencias = false;
        this.sugerencias = res.success ? res.data : [];
        this.lastSugerenciasQuery = this.query.trim();
        this.activeIndex = this.sugerencias.length > 0 ? 0 : -1;
        this.dropdownOpen = true;
        this.cdr.markForCheck();
      });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Búsqueda y desplegable de opciones
  // ─────────────────────────────────────────────────────────────────────────────

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const wrap = this.searchWrapRef?.nativeElement;
    if (wrap && !wrap.contains(event.target as Node)) {
      if (this.dropdownOpen) {
        this.dropdownOpen = false;
        this.cdr.markForCheck();
      }
    }
  }

  onQueryChange(): void {
    const clean = this.query.trim();
    if (!clean) {
      this.cancelSuggestions$.next();
      this.estado = 'initial';
      this.sugerencias = [];
      this.lastSugerenciasQuery = '';
      this.buscandoSugerencias = false;
      this.dropdownOpen = false;
      this.activeIndex = -1;
      this.searchInput$.next('');
      this.cdr.markForCheck();
      return;
    }

    if (clean.length < 2) {
      this.cancelSuggestions$.next();
      this.sugerencias = [];
      this.lastSugerenciasQuery = '';
      this.buscandoSugerencias = false;
      this.dropdownOpen = false;
      this.activeIndex = -1;
      this.searchInput$.next('');
      this.cdr.markForCheck();
      return;
    }

    this.searchInput$.next(clean);
  }

  onInputFocus(): void {
    const clean = this.query.trim();
    if (clean.length >= 2 && this.lastSugerenciasQuery === clean && (this.sugerencias.length > 0 || this.buscandoSugerencias)) {
      this.dropdownOpen = true;
      this.cdr.markForCheck();
    }
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      if (this.sugerencias.length > 0) {
        event.preventDefault();
        this.dropdownOpen = true;
        this.activeIndex = (this.activeIndex + 1) % this.sugerencias.length;
        this.cdr.markForCheck();
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      if (this.sugerencias.length > 0) {
        event.preventDefault();
        this.dropdownOpen = true;
        this.activeIndex = this.activeIndex <= 0 ? this.sugerencias.length - 1 : this.activeIndex - 1;
        this.cdr.markForCheck();
      }
      return;
    }

    if (event.key === 'Escape') {
      if (this.dropdownOpen) {
        event.preventDefault();
        this.dropdownOpen = false;
        this.cdr.markForCheck();
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.dropdownOpen && this.activeIndex >= 0 && this.sugerencias[this.activeIndex]) {
        this.seleccionarSugerencia(this.sugerencias[this.activeIndex]);
      } else {
        this.buscar();
      }
    }
  }

  seleccionarSugerencia(opt: MembresiaSugerencia): void {
    this.cancelSuggestions$.next();
    this.buscandoSugerencias = false;
    this.query = opt.numeroHumano;
    this.dropdownOpen = false;
    this.activeIndex = -1;
    if (this.lastSugerenciasQuery !== opt.numeroHumano) {
      this.sugerencias = [];
      this.lastSugerenciasQuery = '';
    }
    this.cargarMembresiaPorId(opt.id);
  }

  buscar(): void {
    const q = this.query.trim();
    if (!q) {
      this.showToast('Escribe un número o nombre de titular', '#d97706');
      return;
    }

    // Si ya tenemos las sugerencias actualizadas para esta consulta, usarlas directamente
    if (this.lastSugerenciasQuery === q && !this.buscandoSugerencias) {
      this.procesarOpcionesBusqueda(this.sugerencias);
      return;
    }

    this.buscandoSugerencias = true;
    this.dropdownOpen = true;
    this.cdr.markForCheck();

    this.svc.sugerencias(q, 15).subscribe({
      next: (res) => {
        this.buscandoSugerencias = false;
        this.sugerencias = res.success ? res.data : [];
        this.lastSugerenciasQuery = q;
        this.procesarOpcionesBusqueda(this.sugerencias);
      },
      error: () => {
        this.buscandoSugerencias = false;
        this.dropdownOpen = false;
        this.estado = 'empty';
        this.showToast('Error al buscar la membresía', '#dc2626');
        this.cdr.markForCheck();
      },
    });
  }

  private procesarOpcionesBusqueda(opciones: MembresiaSugerencia[]): void {
    if (opciones.length === 0) {
      this.dropdownOpen = false;
      this.estado = 'empty';
      this.cdr.markForCheck();
      return;
    }

    if (opciones.length === 1) {
      this.seleccionarSugerencia(opciones[0]);
      return;
    }

    // Hay múltiples coincidencias: mostrar el listado para que el usuario elija cuál consultar
    this.dropdownOpen = true;
    this.activeIndex = 0;
    this.showToast(
      `Se encontraron ${opciones.length} coincidencias. Selecciona una opción de la lista.`,
      '#2563eb'
    );
    this.cdr.markForCheck();
  }

  private cargarMembresiaPorId(id: number): void {
    this.estado = 'loading';
    this.expandedRows = {};
    this.sortCol = null;
    this.sortAsc = true;
    this.cdr.markForCheck();

    this.svc.buscarPorId(id).subscribe({
      next: (res) => {
        if (!res.success || !res.data) {
          this.estado = 'empty';
        } else {
          this.membresia = res.data.membresia;
          this.mensaje   = res.data.mensaje;
          this.socios    = res.data.socios;
          this.estado    = 'results';
        }
        this.cdr.markForCheck();
      },
      error: () => {
        this.estado = 'empty';
        this.showToast('Error al cargar la membresía', '#dc2626');
        this.cdr.markForCheck();
      },
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Tabla: expandir / colapsar fila de detalle
  // ─────────────────────────────────────────────────────────────────────────────

  toggleDetalle(num: string): void {
    this.expandedRows[num] = !this.expandedRows[num];
    this.cdr.markForCheck();
  }

  isExpanded(num: string): boolean {
    return !!this.expandedRows[num];
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Tabla: ordenamiento de columnas
  // ─────────────────────────────────────────────────────────────────────────────

  sortBy(col: keyof SocioMembresia): void {
    if (this.sortCol === col) {
      this.sortAsc = !this.sortAsc;
    } else {
      this.sortCol = col;
      this.sortAsc = true;
    }

    this.socios = [...this.socios].sort((a, b) => {
      const va = (a[col] ?? '') as string;
      const vb = (b[col] ?? '') as string;
      const cmp = String(va).localeCompare(String(vb), 'es', { numeric: true });
      return this.sortAsc ? cmp : -cmp;
    });
    this.cdr.markForCheck();
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Sincronizar
  // ─────────────────────────────────────────────────────────────────────────────

  sincronizar(): void {
    // Si no hay membresía activa, no hay nada que sincronizar
    if (this.estado !== 'results' || !this.membresia?.id) {
      this.showToast('⚠️ Busca una membresía primero', '#d97706');
      return;
    }

    if (this.sincronizando) return;
    this.sincronizando = true;
    this.cdr.markForCheck();

    const membresiaId  = this.membresia.id;
    const numeroHumano = this.membresia.numeroHumano;

    this.svc.refrescarMembresia(membresiaId).subscribe({
      next: (res) => {
        this.sincronizando = false;

        if (!res?.success) {
          this.showToast(
            `⚠️ ${res?.message || 'No se pudo actualizar la membresía'}`,
            '#d97706'
          );
          this.cdr.markForCheck();
          return;
        }

        const data      = res.data || {};
        const bio       = data.biobridge || {};
        const updated   = Number(bio.updated ?? 0);
        const inserted  = Number(bio.inserted ?? 0);
        const errors    = Number(bio.errors ?? 0);
        const totalSync = updated + inserted;

        const detalles: string[] = [];
        if (inserted > 0) detalles.push(`${inserted} nuevo(s) en BioBridge`);
        if (updated > 0)  detalles.push(`${updated} actualizado(s)`);
        if (errors > 0)   detalles.push(`${errors} con error en BioBridge`);

        const sufijo = detalles.length > 0 ? ` (${detalles.join(', ')})` : '';

        if (errors > 0) {
          this.showToast(
            `⚠️ Membresía ${numeroHumano} actualizada desde NetSuite${sufijo}`,
            '#d97706'
          );
        } else {
          this.showToast(
            `✅ Membresía ${numeroHumano} sincronizada: ${totalSync} socio(s)${sufijo}`,
            '#16a34a'
          );
        }

        // Recargar la membresía exacta para mostrar integrantes nuevos y estados frescos
        this.cargarMembresiaPorId(membresiaId);
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.sincronizando = false;
        const msg = err?.error?.message || 'Error de conexión al actualizar la membresía';
        this.showToast(`❌ ${msg}`, '#dc2626');
        this.cdr.markForCheck();
      },
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Helpers de UI
  // ─────────────────────────────────────────────────────────────────────────────

  /** Clase CSS del borde de la card según estado de la membresía y acceso del titular */
  cardBorderClass(estado: string): string {
    const titularBloqueado = this.socios.some(
      s => s.parentesco === 'Titular' && !s.acceso.cumple
    );
    if (titularBloqueado) return 'card-borde-baja';
    const key = this.badgeEstadoClass(estado);
    return key ? `card-borde-${key}` : '';
  }

  /** Clase CSS del badge de estado de la membresía */
  badgeEstadoClass(estado: string): string {
    const map: Record<string, string> = {
      ACTIVO:     'activo',
      Activo:     'activo',
      CANCELADO:  'baja',
      Cancelado:  'baja',
      SUSPENDIDO: 'suspendido',
      Suspendido: 'suspendido',
      AUSENTE:    'suspendido',
      Ausente:    'suspendido',
    };
    return map[estado] ?? '';
  }

  /** Clase CSS del badge de condición administrativa del socio */
  badgeCondClass(cond: string): string {
    const map: Record<string, string> = {
      Activo:     'activo',
      ACTIVO:     'activo',
      Baja:       'baja',
      BAJA:       'baja',
      Suspendido: 'suspendido',
      SUSPENDIDO: 'suspendido',
      Fallecido:  'baja',
      FALLECIDO:  'baja',
    };
    return map[cond] ?? '';
  }

  get hasMensajes(): boolean {
    return !!(
      this.mensaje?.cumplimiento ||
      this.mensaje?.acuerdo ||
      this.mensaje?.desacuerdo
    );
  }

  showToast(msg: string, color = '#16a34a'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastMsg     = msg;
    this.toastColor   = color;
    this.toastVisible = true;
    this.cdr.markForCheck();
    this.toastTimer = setTimeout(() => {
      this.toastVisible = false;
      this.cdr.markForCheck();
    }, 3500);
  }
}
