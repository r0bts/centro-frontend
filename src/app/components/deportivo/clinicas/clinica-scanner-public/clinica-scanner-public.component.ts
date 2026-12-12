import {
  Component, OnInit, OnDestroy, signal, inject,
  ChangeDetectorRef, NgZone, ViewEncapsulation
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Html5Qrcode } from 'html5-qrcode';
import { environment } from '../../../../../environments/environment';
import Swal from 'sweetalert2';

export interface ClinicPublicInfo {
  id: number;
  scanner_token: string;
  name: string;
  disciplina: string;
  instructor: string;
  location: string;
  area: string;
  days_of_week: string;
  start_time: string | null;
  end_time: string | null;
  start_date: string;
  end_date: string;
  max_capacity: number;
  current_cycle: number;
  enrolled_count: number;
  today_attendances: number;
  status: string;
}

export interface AttendanceRecord {
  id?: number;
  attendee_name: string;
  member_number?: string;
  checkin_time: string;
  type: string;
  notes?: string;
}

@Component({
  selector: 'app-clinica-scanner-public',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, RouterModule],
  templateUrl: './clinica-scanner-public.component.html',
  styleUrl: './clinica-scanner-public.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class ClinicaScannerPublicComponent implements OnInit, OnDestroy {
  private route  = inject(ActivatedRoute);
  private http   = inject(HttpClient);
  private cdr    = inject(ChangeDetectorRef);
  private ngZone = inject(NgZone);

  private readonly baseUrl = `${environment.apiUrl}/public/clinica-scan`;

  token = signal<string>('');
  clinic = signal<ClinicPublicInfo | null>(null);
  loading = signal<boolean>(true);
  errorMessage = signal<string | null>(null);

  // Escáner
  scanning = signal<boolean>(false);
  processing = signal<boolean>(false);
  cameraError = signal<string | null>(null);
  manualCode = signal<string>('');

  // Resultado de escaneo
  lastScanResult = signal<{
    success: boolean;
    access_granted: boolean;
    already_checked?: boolean;
    type: string;
    message: string;
    student_name?: string;
    member_number?: string;
    reason?: string;
    checkin_time?: string;
  } | null>(null);

  // Historial de la jornada
  history = signal<AttendanceRecord[]>([]);

  private html5QrCode: Html5Qrcode | null = null;
  private readonly QR_ELEMENT_ID = 'clinica-reader';

  ngOnInit(): void {
    const routeToken = this.route.snapshot.paramMap.get('token') || '';
    this.token.set(routeToken);

    if (!routeToken) {
      this.errorMessage.set('Enlace de escáner inválido. No se especificó el token de la clínica.');
      this.loading.set(false);
      return;
    }

    this.loadClinicInfo(routeToken);
    this.loadTodayHistory(routeToken);
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }

  loadClinicInfo(token: string): void {
    this.loading.set(true);
    this.http.get<{ success: boolean; data: ClinicPublicInfo; message?: string }>(`${this.baseUrl}/info/${token}`).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.clinic.set(res.data);
          this.errorMessage.set(null);
        } else {
          this.errorMessage.set(res.message || 'No fue posible cargar los datos de la clínica.');
        }
        this.loading.set(false);
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.errorMessage.set(err.error?.message || 'Token inválido o clínica inexistente.');
        this.loading.set(false);
        this.cdr.detectChanges();
      }
    });
  }

  loadTodayHistory(token: string): void {
    this.http.get<{ success: boolean; data: any[] }>(`${this.baseUrl}/history/${token}`).subscribe({
      next: (res) => {
        if (res.success && Array.isArray(res.data)) {
          const list: AttendanceRecord[] = res.data.map((item: any) => ({
            id: item.id,
            attendee_name: item.attendee_name,
            checkin_time: item.checkin_time,
            type: item.coupon_id ? 'coupon' : 'regular',
            notes: item.notes,
          }));
          this.history.set(list);
          this.cdr.detectChanges();
        }
      },
      error: () => {}
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CÁMARA Y ESCÁNER QR
  // ═══════════════════════════════════════════════════════════════════════════

  toggleCamera(): void {
    if (this.scanning()) {
      this.stopCamera();
    } else {
      this.startCamera();
    }
  }

  startCamera(): void {
    this.cameraError.set(null);
    this.scanning.set(true);
    this.cdr.detectChanges();

    setTimeout(() => {
      this.html5QrCode = new Html5Qrcode(this.QR_ELEMENT_ID);
      const config = { fps: 10, qrbox: { width: 250, height: 250 } };

      this.html5QrCode
        .start(
          { facingMode: 'environment' },
          config,
          (decodedText: string) => {
            this.ngZone.run(() => {
              this.handleScannedQr(decodedText);
            });
          },
          () => {} // Ignorar errores de frame no-QR
        )
        .catch((err: any) => {
          this.ngZone.run(() => {
            console.error('Error al iniciar cámara:', err);
            this.cameraError.set('No se pudo acceder a la cámara. Revisa los permisos de tu navegador.');
            this.scanning.set(false);
            this.cdr.detectChanges();
          });
        });
    }, 150);
  }

  stopCamera(): void {
    if (this.html5QrCode) {
      this.html5QrCode
        .stop()
        .then(() => {
          this.html5QrCode?.clear();
          this.html5QrCode = null;
        })
        .catch(() => {
          this.html5QrCode = null;
        });
    }
    this.scanning.set(false);
  }

  handleScannedQr(qrData: string): void {
    if (this.processing()) return;
    this.processing.set(true);

    // Sonido o vibración de feedback háptico si el dispositivo lo soporta
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([100, 50, 100]);
    }

    this.sendValidation(qrData);
  }

  submitManualCode(): void {
    const code = this.manualCode().trim();
    if (!code) return;
    this.processing.set(true);
    this.sendValidation(code);
  }

  private sendValidation(qrCode: string): void {
    const payload = {
      scanner_token: this.token(),
      qr_data: qrCode
    };

    this.http.post<any>(`${this.baseUrl}/validate-qr`, payload).subscribe({
      next: (res) => {
        this.lastScanResult.set(res);
        this.processing.set(false);
        this.manualCode.set('');

        if (res.access_granted) {
          // Agregar a historial visual
          const isCouponScan = res.type === 'coupon' || res.type === 'coupon_exception' || res.type === 'master_qr_coupon' || !!res.coupon_code;
          const newRec: AttendanceRecord = {
            attendee_name: res.student_name || 'Alumno',
            member_number: res.member_number,
            checkin_time: new Date().toISOString(),
            type: isCouponScan ? 'coupon' : 'regular',
            notes: res.reason,
          };
          this.history.update((h) => [newRec, ...h.filter(x => x.attendee_name !== newRec.attendee_name)]);

          // Incrementar contador local
          if (!res.already_checked) {
            this.clinic.update(c => c ? { ...c, today_attendances: c.today_attendances + 1 } : null);
          }
        }

        this.cdr.detectChanges();

        // En caso de éxito, pausar 2 segundos antes de volver a aceptar escaneos
        setTimeout(() => {
          this.processing.set(false);
        }, 2000);
      },
      error: (err) => {
        this.processing.set(false);
        const errData = err.error || {};
        this.lastScanResult.set({
          success: false,
          access_granted: false,
          type: errData.type || 'error',
          message: errData.message || 'Error al validar el código QR.',
          student_name: errData.student_name,
        });
        this.cdr.detectChanges();
      }
    });
  }

  clearResult(): void {
    this.lastScanResult.set(null);
  }
}
