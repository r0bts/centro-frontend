import {
  Component,
  OnInit,
  OnDestroy,
  Output,
  EventEmitter,
  inject,
  signal,
  effect,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-instructor-request-review-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe],
  template: `
    @if (showModal() && isLoading()) {
      <div
        class="position-fixed top-0 start-0 w-100 h-100 d-flex justify-content-center align-items-center bg-white"
        style="z-index: 9999;"
      >
        <div class="text-center">
          <div class="spinner-border text-primary" style="width: 3rem; height: 3rem;" role="status">
            <span class="visually-hidden">Cargando...</span>
          </div>
          <p class="mt-3 text-muted fw-semibold mb-0">Cargando solicitud de cambio de profesor...</p>
        </div>
      </div>
    }

    @if (showModal() && !isLoading()) {
      <div
        class="modal fade show d-block"
        tabindex="-1"
        style="background: rgba(15, 23, 42, 0.65); backdrop-filter: blur(4px); z-index: 1085;"
      >
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg">
          <div class="modal-content border-0 rounded-4 shadow-lg overflow-hidden bg-white">
            <div class="modal-header border-bottom p-3 px-4" style="background: #fffbeb;">
              <div>
                <span class="badge bg-warning text-dark mb-1">Confirmación de Coordinación Deportiva</span>
                <h5 class="modal-title fw-bold text-dark mb-0">
                  <i class="bi bi-person-exclamation text-warning-emphasis me-2"></i>
                  Solicitud de Ausencia / Cambio de Profesor
                  @if (activeRequest()) {
                    <span>#{{ activeRequest().id }}</span>
                  }
                </h5>
              </div>
              <button type="button" class="btn-close" (click)="closeModal()"></button>
            </div>

            <div class="modal-body p-4">
              @if (!activeRequest()) {
                <div class="alert alert-warning mb-0">
                  No se encontró la solicitud indicada.
                </div>
              } @else {
                @let req = activeRequest();

                <div class="d-flex align-items-center justify-content-between mb-3 p-3 rounded-3 bg-light border">
                  <div>
                    <div class="small text-muted">Instructor solicitante</div>
                    <div class="fw-bold text-dark">{{ req.instructor_name || ('Usuario #' + req.instructor_id) }}</div>
                  </div>
                  <span
                    class="badge rounded-pill px-3 py-2 fs-6"
                    [class.bg-warning]="req.status === 'pending'"
                    [class.text-dark]="req.status === 'pending'"
                    [class.bg-success]="req.status === 'approved'"
                    [class.bg-danger]="req.status === 'rejected'"
                  >
                    {{ req.status === 'pending' ? 'En espera de confirmación' : (req.status === 'approved' ? 'Autorizada' : 'Rechazada') }}
                  </span>
                </div>

                <div class="row g-2 mb-3 small">
                  <div class="col-12 col-sm-6">
                    <div class="p-2 px-3 bg-light rounded-3 h-100">
                      <div class="text-muted">Clase / Actividad</div>
                      <div class="fw-semibold text-dark">
                        {{ req.clinic_name || req.prepaid_package_name || req.actividad_name || 'Clase asignada' }}
                        @if (req.prepaid_session_date) {
                          <span class="text-muted">({{ req.prepaid_session_date }} {{ (req.prepaid_session_time || '').slice(0, 5) }})</span>
                        }
                      </div>
                    </div>
                  </div>
                  <div class="col-12 col-sm-6">
                    <div class="p-2 px-3 bg-light rounded-3 h-100">
                      <div class="text-muted">Fecha(s) solicitadas</div>
                      <div class="fw-semibold text-dark">
                        {{ req.start_date }}@if (req.end_date && req.end_date !== req.start_date) { al {{ req.end_date }} }
                      </div>
                    </div>
                  </div>
                  <div class="col-12">
                    <div class="p-2 px-3 bg-light rounded-3">
                      <div class="text-muted">Causa oficial del catálogo</div>
                      <div class="fw-semibold text-dark">{{ req.reason_name || ('Causa #' + req.reason_id) }}</div>
                    </div>
                  </div>
                  <div class="col-12">
                    <div class="p-2 px-3 bg-light rounded-3">
                      <div class="text-muted">Motivo detallado del profesor</div>
                      <div class="text-dark">{{ req.reason_detail }}</div>
                    </div>
                  </div>
                </div>

                @if (req.status === 'pending') {
                  <div class="border-top pt-3">
                    @if (reqError()) {
                      <div class="alert alert-danger py-2 px-3 small mb-3">
                        <i class="bi bi-exclamation-triangle-fill me-1"></i>{{ reqError() }}
                      </div>
                    }

                    <div class="mb-3">
                      <label class="form-label fw-semibold small">
                        Asignar Profesor Suplente <span class="text-danger">*</span>
                        <span class="text-muted fw-normal">(obligatorio para confirmar/autorizar)</span>
                      </label>
                      <select
                        class="form-select"
                        [ngModel]="substituteId()"
                        (ngModelChange)="substituteId.set($event ? +$event : null); reqError.set(null)"
                      >
                        <option [ngValue]="null">-- Seleccionar suplente --</option>
                        @for (prof of profesores(); track prof.id) {
                          <option [ngValue]="prof.id">{{ prof.first_name }} {{ prof.last_name }}</option>
                        }
                      </select>
                    </div>

                    <div class="mb-2">
                      <label class="form-label fw-semibold small">
                        Observaciones / Motivo de Rechazo <span class="text-danger">*</span>
                        <span class="text-muted fw-normal">(obligatorio para autorizar o rechazar)</span>
                      </label>
                      <textarea
                        class="form-control"
                        rows="2"
                        [ngModel]="notes()"
                        (ngModelChange)="notes.set($event); reqError.set(null)"
                        placeholder="Ej. Autorizado, cubre Prof. suplente asignado / Rechazado porque no hay cobertura disponible..."
                      ></textarea>
                    </div>
                  </div>
                } @else {
                  <div
                    class="rounded-3 p-3 mt-2 border small"
                    [class.bg-success-subtle]="req.status === 'approved'"
                    [class.border-success-subtle]="req.status === 'approved'"
                    [class.bg-danger-subtle]="req.status === 'rejected'"
                    [class.border-danger-subtle]="req.status === 'rejected'"
                  >
                    <div class="fw-bold mb-1">
                      <i class="bi me-1" [class.bi-shield-check]="req.status === 'approved'" [class.bi-shield-x]="req.status === 'rejected'"></i>
                      {{ req.status === 'approved' ? 'Confirmada / Autorizada por:' : 'Rechazada por:' }}
                      <span>{{ req.resolved_by_name || ('Usuario #' + req.resolved_by) }}</span>
                    </div>
                    @if (req.resolved_at) {
                      <div class="text-muted mb-1">
                        <i class="bi bi-clock me-1"></i>Fecha y hora: {{ req.resolved_at | date:'dd/MM/yyyy HH:mm' }}
                      </div>
                    }
                    @if (req.status === 'approved' && req.substitute_name) {
                      <div class="mb-1">
                        <strong>Profesor Suplente asignado:</strong> {{ req.substitute_name }}
                      </div>
                    }
                    @if (req.resolution_notes) {
                      <div>
                        <strong>{{ req.status === 'approved' ? 'Observaciones:' : 'Motivo del rechazo:' }}</strong> {{ req.resolution_notes }}
                      </div>
                    }
                  </div>
                }
              }
            </div>

            <div class="modal-footer border-top p-3 bg-light d-flex justify-content-between align-items-center">
              <button type="button" class="btn btn-outline-secondary px-3" (click)="closeModal()">
                Cerrar
              </button>

              @if (activeRequest()?.status === 'pending') {
                <div class="d-flex gap-2">
                  <button
                    type="button"
                    class="btn btn-outline-danger fw-semibold px-3"
                    [disabled]="isResolving() || !notes().trim()"
                    (click)="resolveRequest('reject')"
                  >
                    <i class="bi bi-x-circle me-1"></i>Rechazar Solicitud
                  </button>
                  <button
                    type="button"
                    class="btn btn-success fw-bold px-4"
                    [disabled]="isResolving() || !substituteId() || !notes().trim()"
                    (click)="resolveRequest('approve')"
                  >
                    @if (isResolving()) {
                      <span class="spinner-border spinner-border-sm me-1"></span>
                    } @else {
                      <i class="bi bi-check-circle me-1"></i>
                    }
                    Confirmar / Autorizar
                  </button>
                </div>
              }
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class InstructorRequestReviewModalComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private readonly requestsApiUrl = `${environment.apiUrl}/deportivo/solicitudes-instructor`;

  @Output() resolved = new EventEmitter<any>();

  showModal = signal<boolean>(false);
  isLoading = signal<boolean>(false);
  isResolving = signal<boolean>(false);
  activeRequest = signal<any | null>(null);
  profesores = signal<any[]>([]);
  substituteId = signal<number | null>(null);
  notes = signal<string>('');
  reqError = signal<string | null>(null);

  private qpSub?: Subscription;

  constructor() {
    effect(() => {
      const open = this.showModal();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('modal-open', open);
      }
    });
  }

  ngOnInit(): void {
    this.qpSub = this.route.queryParams.subscribe(params => {
      const solicitudId = Number(params['solicitud_id']);
      if (solicitudId > 0) {
        this.ensureProfesoresLoaded();
        this.openRequest(solicitudId);
      }
    });
  }

  ngOnDestroy(): void {
    this.qpSub?.unsubscribe();
    if (typeof document !== 'undefined') {
      document.body.classList.remove('modal-open');
    }
  }

  private ensureProfesoresLoaded(): void {
    if (this.profesores().length > 0) return;
    this.http
      .get<any>(`${environment.apiUrl}/deportivo/profesores/form-data`)
      .subscribe({
        next: res => {
          const users = res?.data?.users || res?.data?.profesores || [];
          if (users.length > 0) {
            this.profesores.set(users);
          } else {
            this.loadFallbackProfesores();
          }
        },
        error: () => this.loadFallbackProfesores(),
      });
  }

  private loadFallbackProfesores(): void {
    this.http.get<any>(`${environment.apiUrl}/deportivo/profesores`).subscribe({
      next: res => {
        const list = res?.data?.profesores || res?.data || [];
        if (Array.isArray(list)) this.profesores.set(list);
      },
      error: () => {},
    });
  }

  openRequest(solicitudId: number): void {
    this.showModal.set(true);
    this.isLoading.set(true);
    this.activeRequest.set(null);
    this.substituteId.set(null);
    this.notes.set('');
    this.reqError.set(null);

    this.http.get<any>(`${this.requestsApiUrl}?status=all`).subscribe({
      next: res => {
        const list: any[] = res?.data || [];
        const found = list.find(r => Number(r.id) === solicitudId) || null;
        this.activeRequest.set(found);
        if (found?.assigned_substitute_id) {
          this.substituteId.set(Number(found.assigned_substitute_id));
        }
        if (found?.resolution_notes) {
          this.notes.set(found.resolution_notes);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
      },
    });
  }

  closeModal(): void {
    this.showModal.set(false);
    this.activeRequest.set(null);
    this.reqError.set(null);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { solicitud_id: null, package_id: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  resolveRequest(action: 'approve' | 'reject'): void {
    const req = this.activeRequest();
    if (!req || this.isResolving()) return;

    const subId = this.substituteId();
    const text = this.notes().trim();

    if (action === 'approve') {
      if (!subId) {
        this.reqError.set('Para confirmar/autorizar debes seleccionar obligatoriamente un profesor suplente.');
        return;
      }
      if (!text) {
        this.reqError.set('Para confirmar/autorizar debes escribir las observaciones de Coordinación.');
        return;
      }
    } else if (!text) {
      this.reqError.set('Para rechazar la solicitud debes escribir obligatoriamente el motivo del rechazo.');
      return;
    }

    this.isResolving.set(true);
    this.reqError.set(null);

    this.http
      .post<any>(`${this.requestsApiUrl}/${req.id}/resolver`, {
        action,
        substitute_instructor_id: action === 'approve' ? subId : null,
        resolution_notes: text,
      })
      .subscribe({
        next: res => {
          this.isResolving.set(false);
          if (res?.data) {
            this.activeRequest.update(curr => ({
              ...curr,
              ...res.data,
            }));
          }
          this.resolved.emit(res?.data || null);
        },
        error: err => {
          this.isResolving.set(false);
          this.reqError.set(err?.error?.message || 'No fue posible procesar la solicitud.');
        },
      });
  }
}
