import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { InstructorPortalService } from '../../../services/instructor-portal/instructor-portal.service';

@Component({
  selector: 'app-instructor-portal-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  template: `
    <div class="login-container">
      <div class="login-overlay"></div>

      <div class="login-content d-flex align-items-center justify-content-center min-vh-100">
        <div class="container">
          <div class="row justify-content-center">
            <div class="col-12 col-sm-9 col-md-7 col-lg-5 col-xl-4">

              <!-- Banner de Ambiente (igual al patrón de login.html y 01-login-instructor.html) -->
              <div *ngIf="isPruebas()" class="pruebas-banner">
                <i class="bi bi-award-fill me-1"></i>
                ENTORNO DE PRUEBAS — PORTAL EXCLUSIVO DE INSTRUCTORES
              </div>

              <!-- Card del Formulario -->
              <div class="login-card" [class.no-banner]="!isPruebas()">
                <div class="login-header text-center mb-4">
                  <div class="mb-3">
                    <img
                      src="/assets/images/logo-centro-libanes.png"
                      alt="Centro Libanés"
                      class="login-logo"
                      (error)="logoError.set(true)"
                      *ngIf="!logoError()"
                    />
                    <div *ngIf="logoError()" class="d-inline-flex align-items-center justify-content-center rounded-circle bg-success bg-opacity-10 p-3">
                      <i class="bi bi-tree-fill fs-1" style="color: #145a43;"></i>
                    </div>
                  </div>
                  <div class="portal-badge">
                    <i class="bi bi-person-badge-fill"></i> Coordinación Deportiva
                  </div>
                  <h2 class="login-title">Portal de Instructores</h2>
                  <p class="login-subtitle">Centro Libanés — Agenda, Clínicas y Actividades</p>
                </div>

                <!-- Alerta de error global -->
                <div *ngIf="errorMessage()" class="alert alert-danger alert-dismissible fade show py-2 px-3 small rounded-3" role="alert">
                  <i class="bi bi-exclamation-triangle-fill me-1"></i>
                  {{ errorMessage() }}
                  <button type="button" class="btn-close py-2" (click)="errorMessage.set(null)" aria-label="Cerrar"></button>
                </div>

                <!-- Formulario reactivo (mismo patrón que Arzsuite login.html) -->
                <form [formGroup]="loginForm" (ngSubmit)="onSubmit()" novalidate>
                  <div class="mb-3">
                    <label for="inst-username" class="form-label">
                      <i class="bi bi-person-fill me-1"></i>Usuario
                    </label>
                    <input
                      type="text"
                      class="form-control form-control-lg"
                      [class.is-invalid]="isFieldInvalid('username')"
                      id="inst-username"
                      formControlName="username"
                      placeholder="Ingresa tu usuario, correo o No. de empleado"
                      autocomplete="username"
                    />
                    <div *ngIf="isFieldInvalid('username')" class="invalid-feedback">
                      <i class="bi bi-exclamation-circle me-1"></i>El usuario es requerido
                    </div>
                  </div>

                  <div class="mb-4">
                    <label for="inst-password" class="form-label">
                      <i class="bi bi-lock-fill me-1"></i>Contraseña
                    </label>
                    <div class="position-relative">
                      <input
                        [type]="showPassword() ? 'text' : 'password'"
                        class="form-control form-control-lg pe-5"
                        [class.is-invalid]="isFieldInvalid('password')"
                        id="inst-password"
                        formControlName="password"
                        placeholder="Ingresa tu contraseña"
                        autocomplete="current-password"
                      />
                      <button
                        type="button"
                        class="btn password-toggle"
                        (click)="showPassword.set(!showPassword())"
                        title="Mostrar / ocultar contraseña"
                        tabindex="-1"
                      >
                        <i class="bi" [class.bi-eye]="!showPassword()" [class.bi-eye-slash]="showPassword()"></i>
                      </button>
                      <div *ngIf="isFieldInvalid('password')" class="invalid-feedback">
                        <i class="bi bi-exclamation-circle me-1"></i>La contraseña debe tener al menos 6 caracteres
                      </div>
                    </div>
                  </div>

                  <div class="d-grid">
                    <button type="submit" class="btn btn-cl-primary btn-lg" [disabled]="isLoading()">
                      <span *ngIf="isLoading()" class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                      <i *ngIf="!isLoading()" class="bi bi-box-arrow-in-right me-2"></i>
                      {{ isLoading() ? 'Iniciando sesión...' : 'Iniciar Sesión' }}
                    </button>
                  </div>
                </form>

                <div class="login-footer-note text-center">
                  <i class="bi bi-shield-lock-fill me-1 text-success"></i>
                  Acceso exclusivo para profesores e instructores activos del Club.
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      --cl-green-dark: #0c3b2e;
      --cl-green: #145a43;
      --cl-green-light: #1e7a5c;
      --cl-gold: #c5a059;
      --cl-gold-soft: #f5ecd8;
    }

    .login-container {
      min-height: 100vh;
      background:
        url('/assets/images/f_atala.jpg') center center / cover no-repeat,
        linear-gradient(135deg, #0c3b2e 0%, #145a43 100%);
      position: relative;
      overflow: hidden;
    }

    .login-overlay {
      position: absolute;
      inset: 0;
      background: linear-gradient(
        135deg,
        rgba(10, 42, 32, 0.78) 0%,
        rgba(12, 59, 46, 0.62) 50%,
        rgba(8, 28, 22, 0.85) 100%
      );
      z-index: 1;
    }

    .login-content {
      position: relative;
      z-index: 2;
      padding: 2rem 1rem;
    }

    .pruebas-banner {
      background: rgba(197, 160, 89, 0.95);
      color: #1c1917;
      font-weight: 700;
      font-size: 0.78rem;
      letter-spacing: 0.03em;
      text-align: center;
      padding: 0.55rem 1rem;
      border-radius: 1rem 1rem 0 0;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    }

    .login-card {
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(20px);
      border-radius: 0 0 1.75rem 1.75rem;
      padding: 2.6rem 2.25rem;
      box-shadow:
        0 2rem 4rem rgba(0, 0, 0, 0.35),
        0 0 0 1px rgba(255, 255, 255, 0.18);
      border-top: 3px solid var(--cl-gold);
      animation: slideUp 0.55s ease-out;
    }

    .login-card.no-banner {
      border-radius: 1.75rem;
    }

    @keyframes slideUp {
      from { opacity: 0; transform: translateY(18px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @media (max-width: 576px) {
      .login-card {
        padding: 2rem 1.4rem;
        border-radius: 0 0 1.35rem 1.35rem;
      }
      .login-card.no-banner {
        border-radius: 1.35rem;
      }
    }

    .login-logo {
      height: 74px;
      max-width: 210px;
      object-fit: contain;
      filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.08));
    }

    .portal-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      background: var(--cl-gold-soft);
      color: #7c5c1e;
      border: 1px solid rgba(197, 160, 89, 0.45);
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 0.32rem 0.85rem;
      border-radius: 999px;
      margin-bottom: 0.65rem;
    }

    .login-title {
      color: var(--cl-green-dark);
      font-weight: 800;
      font-size: 1.65rem;
      margin-bottom: 0.25rem;
    }

    .login-subtitle {
      color: #64748b;
      font-size: 0.94rem;
      font-weight: 500;
      margin-bottom: 0;
    }

    .form-label {
      font-weight: 600;
      color: #334155;
      margin-bottom: 0.5rem;
      font-size: 0.92rem;
    }

    .form-label i {
      color: var(--cl-green);
    }

    .form-control {
      border: 2px solid #e2e8f0;
      border-radius: 0.85rem;
      padding: 0.8rem 1.1rem;
      font-size: 1rem;
      transition: all 0.2s ease;
      background: #ffffff;
    }

    .form-control:focus {
      border-color: var(--cl-green);
      box-shadow: 0 0 0 0.22rem rgba(20, 90, 67, 0.16);
    }

    .password-toggle {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      border: none;
      background: transparent;
      color: #64748b;
      padding: 0.4rem 0.65rem;
      z-index: 4;
    }

    .password-toggle:hover {
      color: var(--cl-green-dark);
      background: transparent;
    }

    .btn-cl-primary {
      background: linear-gradient(135deg, var(--cl-green) 0%, var(--cl-green-dark) 100%);
      border: none;
      color: #fff;
      font-weight: 700;
      border-radius: 0.85rem;
      padding: 0.85rem 1.25rem;
      box-shadow: 0 8px 20px rgba(12, 59, 46, 0.28);
      transition: all 0.2s ease;
    }

    .btn-cl-primary:hover:not(:disabled) {
      background: linear-gradient(135deg, var(--cl-green-light) 0%, var(--cl-green) 100%);
      color: #fff;
      transform: translateY(-1px);
    }

    .btn-cl-primary:disabled {
      opacity: 0.8;
    }

    .login-footer-note {
      border-top: 1px solid #e2e8f0;
      padding-top: 1rem;
      margin-top: 1.25rem;
      font-size: 0.82rem;
      color: #64748b;
    }
  `]
})
export class InstructorPortalLoginComponent {
  private service = inject(InstructorPortalService);
  private router = inject(Router);
  private fb = inject(FormBuilder);

  readonly isPruebas = signal(
    typeof window !== 'undefined'
      ? !['arzsuite.centrolibanes.org.mx', 'instructores.centrolibanes.org.mx'].includes(window.location.hostname)
      : false
  );

  loginForm: FormGroup = this.fb.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  showPassword = signal(false);
  isLoading = signal(false);
  logoError = signal(false);
  errorMessage = signal<string | null>(null);

  isFieldInvalid(field: string): boolean {
    const c = this.loginForm.get(field);
    return !!(c && c.invalid && (c.dirty || c.touched));
  }

  onSubmit(): void {
    this.loginForm.markAllAsTouched();
    if (this.loginForm.invalid || this.isLoading()) return;

    const username = String(this.loginForm.value.username || '').trim();
    const password = String(this.loginForm.value.password || '');

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.service.login(username, password).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res?.success) {
          this.router.navigate(['/instructor-portal/agenda']);
        } else {
          this.errorMessage.set(res?.message || 'No se pudo iniciar sesión.');
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err?.error?.message || 'Credenciales inválidas o usuario sin acceso.');
      },
    });
  }
}
