import { Component, OnInit, ChangeDetectorRef, Directive, ElementRef, HostListener, AfterViewInit, OnDestroy, Optional, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgModel } from '@angular/forms';
import { Subscription } from 'rxjs';

@Directive({
  selector: '[appAutosize]',
  standalone: true
})
export class AutosizeDirective implements AfterViewInit, OnDestroy {
  private resizeObserver: ResizeObserver | null = null;
  private modelSub: Subscription | null = null;

  constructor(
    private el: ElementRef,
    @Optional() private ngModel: NgModel
  ) {}

  ngAfterViewInit() {
    this.adjust();
    // Re-adjust after a slight delay for initial binding, slide-over animations and accordions
    setTimeout(() => this.adjust(), 50);
    setTimeout(() => this.adjust(), 250);
    setTimeout(() => this.adjust(), 450);

    // Listen to programmatic ngModel updates (e.g., syncFromNetSuite or profile load)
    if (this.ngModel && this.ngModel.valueChanges) {
      this.modelSub = this.ngModel.valueChanges.subscribe(() => {
        setTimeout(() => this.adjust(), 0);
      });
    }

    // Listen to width changes (window resize, DevTools responsive mode, accordion expand)
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.adjust();
      });
      this.resizeObserver.observe(this.el.nativeElement);
    }
  }

  ngOnDestroy() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.modelSub) {
      this.modelSub.unsubscribe();
    }
  }

  @HostListener('input')
  onInput() {
    this.adjust();
  }

  @HostListener('window:resize')
  onWindowResize() {
    this.adjust();
  }

  private adjust() {
    const textarea = this.el.nativeElement as HTMLTextAreaElement;
    if (textarea && (textarea.offsetParent !== null || textarea.getClientRects().length > 0)) {
      textarea.style.overflow = 'hidden';
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(textarea.scrollHeight, 33) + 'px';
    }
  }
}

import { TextFieldModule } from '@angular/cdk/text-field';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ServicioMedicoService } from '../../../../services/servicio-medico';
import { AuthService } from '../../../../services/auth.service';
import { ContentMenu } from '../../../content-menu/content-menu';
import { ServicioMedicoPvmeComponent } from '../pvme-nom036/servicio-medico-pvme';
import { finalize } from 'rxjs/operators';
import Swal from 'sweetalert2';

@Component({
  selector: 'app-servicio-medico-expediente',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ContentMenu, TextFieldModule, AutosizeDirective, ServicioMedicoPvmeComponent],
  templateUrl: './servicio-medico-expediente.html',
  styleUrl: './servicio-medico-expediente.scss'
})
export class ServicioMedicoExpediente implements OnInit {
  token: string = '';
  medicalProfile: any = null;
  consultas: any[] = [];
  locations: any[] = [];
  medicos: any[] = [];
  filteredMedicos: any[] = [];
  medicoSearchTerm: string = '';
  medicoDropdownOpen: boolean = false;
  
  enfermeras: any[] = [];
  filteredEnfermeras: any[] = [];
  enfermeraSearchTerm: string = '';
  enfermeraDropdownOpen: boolean = false;

  products: any[] = [];
  filteredProducts: any[] = [];
  productsLoading: boolean = false;
  productDropdownOpen: boolean = false;
  productSearchTerm: string = '';
  
  isLoadingProfile: boolean = true;
  isLoadingConsultas: boolean = true;
  isSavingProfile: boolean = false;
  isSavingConsulta: boolean = false;
  isNotifyingAdmin: boolean = false;
  isSyncingNetSuite: boolean = false;
  
  errorProfile: string = '';
  
  // Tab control: 'expediente', 'historial', 'pvme', 'nueva_consulta', 'editar_consulta'
  activeTab: string = 'expediente';
  isPvmeEditorOpen: boolean = false;
  tabSlideDirection: 'forward' | 'backward' = 'forward';
  @ViewChild('tabsContainer') tabsContainerRef?: ElementRef<HTMLElement>;
  gliderLeft: number = 8;
  gliderWidth: number = 0;
  gliderReady: boolean = false;
  private readonly tabOrder: string[] = ['expediente', 'historial', 'pvme', 'nueva_consulta', 'editar_consulta'];
  private touchStartX: number = 0;
  private touchStartY: number = 0;
  private touchIgnore: boolean = false;

  get isFullWidthCapture(): boolean {
    return (
      this.activeTab === 'nueva_consulta' ||
      this.activeTab === 'editar_consulta' ||
      (this.activeTab === 'pvme' && this.isPvmeEditorOpen)
    );
  }

  onPvmeEditorModeChange(isOpen: boolean): void {
    this.isPvmeEditorOpen = isOpen;
    this.cdr.detectChanges();
    if (!isOpen) {
      setTimeout(() => this.updateTabGlider(), 20);
    }
  }

  @HostListener('window:resize')
  onViewportResize(): void {
    this.updateTabGlider();
  }

  updateTabGlider(): void {
    const ul = this.tabsContainerRef?.nativeElement;
    if (!ul) return;
    const activeLi = ul.querySelector('li.nav-item.active') as HTMLElement | null;
    if (activeLi && activeLi.offsetWidth > 0) {
      this.gliderLeft = activeLi.offsetLeft;
      this.gliderWidth = activeLi.offsetWidth;
      this.gliderReady = true;
      this.cdr.detectChanges();
    }
  }

  setTab(nextTab: string, tabEl?: HTMLElement): void {
    if (nextTab === this.activeTab) return;
    const prevIdx = this.tabOrder.indexOf(this.activeTab);
    const nextIdx = this.tabOrder.indexOf(nextTab);
    const direction: 'forward' | 'backward' = (nextIdx === -1 || prevIdx === -1 || nextIdx >= prevIdx) ? 'forward' : 'backward';
    this.tabSlideDirection = direction;

    this.activeTab = nextTab;
    this.cdr.detectChanges();
    setTimeout(() => this.updateTabGlider(), 0);

    if (tabEl && typeof tabEl.scrollIntoView === 'function') {
      tabEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }

  onTabTouchStart(event: TouchEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && target.closest('input, textarea, select, button, canvas, .table-responsive, .pvme-sig-modal')) {
      this.touchIgnore = true;
      return;
    }
    this.touchIgnore = false;
    if (event.touches && event.touches.length === 1) {
      this.touchStartX = event.touches[0].clientX;
      this.touchStartY = event.touches[0].clientY;
    }
  }

  onTabTouchEnd(event: TouchEvent): void {
    if (this.touchIgnore || !event.changedTouches || event.changedTouches.length === 0) return;
    const dx = event.changedTouches[0].clientX - this.touchStartX;
    const dy = event.changedTouches[0].clientY - this.touchStartY;

    if (Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

    const isEmpleado = !!(this.medicalProfile?.is_empleado || this.medicalProfile?.patient_type === 'empleado');
    const availableTabs = isEmpleado ? ['expediente', 'historial', 'pvme'] : ['expediente', 'historial'];
    const currentIdx = availableTabs.indexOf(this.activeTab);
    if (currentIdx === -1) return;

    if (dx < 0 && currentIdx < availableTabs.length - 1) {
      this.setTab(availableTabs[currentIdx + 1]);
    } else if (dx > 0 && currentIdx > 0) {
      this.setTab(availableTabs[currentIdx - 1]);
    }
  }

  nuevaConsultaData: any = {};
  
  // Materiales temporales
  nuevoMaterial: any = { product_id: null, product_name: '', cantidad: 0, descuenta_inventario: true };

  consultaSeleccionada: any = null;
  isEditingConsulta = false;
  consultaEditId: number | null = null;
  
  showValidationErrors = false;
  backButtonText: string = 'Regresar al Escáner';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private servicioMedico: ServicioMedicoService,
    private authService: AuthService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.nuevaConsultaData = this.getDefaultConsultaData();
    this.route.paramMap.subscribe(params => {
      const tokenParam = params.get('token');
      if (tokenParam) {
        this.token = tokenParam;
        this.loadProfile();
        this.loadConsultas();
        this.loadLocations();
        this.loadProducts();
        this.loadMedicos();
        this.loadEnfermeras();
      } else {
        this.errorProfile = 'Token no proporcionado';
        this.isLoadingProfile = false;
        this.isLoadingConsultas = false;
      }
    });

    this.route.queryParamMap.subscribe(params => {
      const source = params.get('source');
      if (source === 'visitas') {
        this.backButtonText = 'Regresar a Visitas';
      } else if (source === 'dashboard') {
        this.backButtonText = 'Regresar al Portal';
      } else {
        this.backButtonText = 'Regresar al Escáner';
      }
      const tab = params.get('tab');
      if (tab === 'pvme') {
        this.activeTab = 'pvme';
      }
    });
  }

  loadLocations() {
    this.servicioMedico.getLocations().subscribe({
      next: (res: any) => {
        if (res.success) {
          const allLocs = res.data.locations || res.data;
          // Se cambió para obtener desde acceso_clubes. Ya no se filtra por "Servicio Médico"
          this.locations = Array.isArray(allLocs) ? allLocs : [];
          this.cdr.detectChanges();
        }
      },
      error: (err) => console.error('Error al cargar locations', err)
    });
  }

  getLocationName(id: string | number | null | undefined): string {
    if (!id) return 'Servicio Médico';
    const loc = this.locations.find(l => String(l.id) === String(id));
    return loc ? loc.name : String(id);
  }

  loadMedicos() {
    this.servicioMedico.getMedicos().subscribe({
      next: (res: any) => {
        if (res.success) {
          this.medicos = res.data.map((m: any) => ({...m, fullName: `${m.first_name} ${m.last_name}`}));
          this.filteredMedicos = [...this.medicos];
          if (this.nuevaConsultaData.medico_user_id) {
            this.medicoSearchTerm = this.getMedicoName(this.nuevaConsultaData.medico_user_id);
          }
        }
      },
      error: (err) => console.error('Error al cargar medicos', err)
    });
  }

  loadEnfermeras() {
    this.servicioMedico.getEnfermeras().subscribe({
      next: (res: any) => {
        if (res.success) {
          this.enfermeras = res.data.map((e: any) => ({...e, fullName: `${e.first_name} ${e.last_name}`}));
          this.filteredEnfermeras = [...this.enfermeras];
          if (this.nuevaConsultaData.enfermera_user_id) {
            this.enfermeraSearchTerm = this.getEnfermeraName(this.nuevaConsultaData.enfermera_user_id);
          }
        }
      },
      error: (err) => console.error('Error al cargar enfermeras', err)
    });
  }

  loadProducts() {
    this.productsLoading = true;
    const locationId = this.nuevaConsultaData.ubicacion_netsuite || '';
    if (!locationId) {
      this.products = [];
      this.filteredProducts = [];
      this.productsLoading = false;
      return;
    }
    this.servicioMedico.getProducts('', locationId).subscribe({
      next: (res: any) => {
        if (res.success) {
          this.products = res.data.products || res.data;
          this.filteredProducts = [...this.products];
        }
        this.productsLoading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error(err);
        this.productsLoading = false;
        Swal.fire('Error', 'No se pudieron cargar los productos. Verifique conexión con NetSuite.', 'error');
      }
    });
  }

  onUbicacionChange() {
    this.nuevoMaterial.product_id = null;
    this.nuevoMaterial.product_name = '';
    this.loadProducts();
  }

  onProductSearchInput(event: any) {
    if (!this.nuevaConsultaData.ubicacion_netsuite) {
      event.target.value = '';
      setTimeout(() => {
        this.productDropdownOpen = false;
        this.nuevoMaterial.product_name = '';
      });
      Swal.fire('Atención', 'Por favor selecciona la ubicación antes de buscar materiales.', 'warning');
      return;
    }

    const term = event.target.value.toLowerCase();
    this.nuevoMaterial.product_id = null; // reset if typing
    this.productDropdownOpen = true;
    
    // Búsqueda en servidor si hay al menos 3 caracteres
    if (term.length >= 3) {
      this.productsLoading = true;
      const locationId = this.nuevaConsultaData.ubicacion_netsuite || '';
      this.servicioMedico.getProducts(term, locationId).subscribe({
        next: (res: any) => {
          if (res.success) {
            this.products = res.data.products || res.data;
            this.filteredProducts = [...this.products];
          }
          this.productsLoading = false;
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error(err);
          this.productsLoading = false;
          Swal.fire('Error', 'Error al buscar productos en NetSuite.', 'error');
        }
      });
    } else {
      // Filtrado local si hay menos de 3 caracteres
      this.filteredProducts = this.products.filter(p => {
        const name = (p.name || p.displayname || '').toLowerCase();
        return name.includes(term);
      });
    }
  }

  selectProduct(prod: any) {
    this.nuevoMaterial.product_id = prod.id;
    this.nuevoMaterial.product_name = prod.name || prod.displayname;
    // Set descuenta_inventario to inverse of no_incluir_ajuste if available, else true
    this.nuevoMaterial.descuenta_inventario = prod.no_incluir_ajuste !== undefined ? !prod.no_incluir_ajuste : true;
    this.productDropdownOpen = false;
  }

  openProductDropdown() {
    this.productDropdownOpen = true;
  }

  onBlurProductDropdown() {
    this.productDropdownOpen = false;
    // Revert if no valid selection was made
    if (!this.nuevoMaterial.product_id) {
      this.nuevoMaterial.product_name = '';
    }
  }

  getMedicoName(id: number | null): string {
    if (!id) return '';
    const med = this.medicos.find(m => m.id === id);
    return med ? `${med.first_name} ${med.last_name}` : '';
  }

  getEnfermeraName(id: number | null): string {
    if (!id) return '';
    const enf = this.enfermeras.find(e => e.id === id);
    return enf ? `${enf.first_name} ${enf.last_name}` : '';
  }

  onMedicoSearchInput(event: any) {
    const term = event.target.value.toLowerCase();
    this.nuevaConsultaData.medico_user_id = null; // reset if typing
    this.medicoDropdownOpen = true;
    this.filteredMedicos = this.medicos.filter(m => 
      `${m.first_name} ${m.last_name}`.toLowerCase().includes(term)
    );
  }

  selectMedico(med: any) {
    this.nuevaConsultaData.medico_user_id = med ? med.id : null;
    this.medicoSearchTerm = med ? `${med.first_name} ${med.last_name}` : '';
    this.medicoDropdownOpen = false;
  }

  openMedicoDropdown() {
    this.medicoDropdownOpen = true; 
    this.medicoSearchTerm = '';
    this.filteredMedicos = [...this.medicos];
  }

  onBlurMedicoDropdown() {
    this.medicoDropdownOpen = false;
    if (!this.nuevaConsultaData.medico_user_id) {
      this.medicoSearchTerm = '';
    } else {
      this.medicoSearchTerm = this.getMedicoName(this.nuevaConsultaData.medico_user_id);
    }
  }

  onEnfermeraSearchInput(event: any) {
    const term = event.target.value.toLowerCase();
    this.nuevaConsultaData.enfermera_user_id = null;
    this.enfermeraDropdownOpen = true;
    this.filteredEnfermeras = this.enfermeras.filter(e => 
      `${e.first_name} ${e.last_name}`.toLowerCase().includes(term)
    );
  }

  selectEnfermera(enf: any) {
    this.nuevaConsultaData.enfermera_user_id = enf ? enf.id : null;
    this.enfermeraSearchTerm = enf ? `${enf.first_name} ${enf.last_name}` : '';
    this.enfermeraDropdownOpen = false;
  }

  openEnfermeraDropdown() {
    this.enfermeraDropdownOpen = true; 
    this.enfermeraSearchTerm = '';
    this.filteredEnfermeras = [...this.enfermeras];
  }

  onBlurEnfermeraDropdown() {
    this.enfermeraDropdownOpen = false;
    if (!this.nuevaConsultaData.enfermera_user_id) {
      this.enfermeraSearchTerm = '';
    } else {
      this.enfermeraSearchTerm = this.getEnfermeraName(this.nuevaConsultaData.enfermera_user_id);
    }
  }

  loadProfile() {
    this.isLoadingProfile = true;
    this.errorProfile = '';
    
    const type = this.route.snapshot.queryParamMap.get('type');
    const uid = this.route.snapshot.queryParamMap.get('uid');
    const request$ = type === 'socio' 
      ? this.servicioMedico.getSocioMedicalProfile(this.token)
      : this.servicioMedico.getMedicalProfileByQr(this.token, type || undefined, uid);

    request$
      .pipe(finalize(() => {
        this.isLoadingProfile = false;
        this.cdr.detectChanges();
        setTimeout(() => this.updateTabGlider(), 20);
        setTimeout(() => this.updateTabGlider(), 150);
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            this.medicalProfile = res.data;
          } else {
            this.errorProfile = res.message || 'No se encontró el expediente.';
          }
        },
        error: (err: any) => {
          this.errorProfile = err?.error?.message || 'Error al cargar el expediente.';
        }
      });
  }

  loadConsultas() {
    this.isLoadingConsultas = true;
    const type = this.route.snapshot.queryParamMap.get('type');
    const uid = this.route.snapshot.queryParamMap.get('uid');
    const filters: any = {};
    if (type) filters.patient_type = type;
    if (uid) filters.user_id = uid;
    this.servicioMedico.getConsultas(this.token, Object.keys(filters).length > 0 ? filters : undefined)
      .pipe(finalize(() => {
        setTimeout(() => {
          this.isLoadingConsultas = false;
          
          // Auto-open consultation if query param is present
          const consultaId = this.route.snapshot.queryParamMap.get('consulta_id');
          if (consultaId && this.consultas.length > 0) {
            const cToEdit = this.consultas.find(c => String(c.id) === consultaId);
            if (cToEdit && !this.isEditingConsulta) {
              this.editarConsulta(cToEdit);
            }
          }
          this.cdr.detectChanges();
        });
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            this.consultas = res.data;
          }
        },
        error: (err) => console.error('Error al cargar consultas', err)
      });
  }

  goBack() {
    const source = this.route.snapshot.queryParamMap.get('source');
    if (source === 'dashboard') {
      this.router.navigate(['/servicio-medico/dashboard']);
      return;
    }
    if (source === 'visitas') {
      this.router.navigate(['/servicio-medico/visitas']);
      return;
    }

    const type = this.route.snapshot.queryParamMap.get('type');
    if (type === 'socio') {
      this.router.navigate(['/servicio-medico/socios']);
      return;
    }

    this.router.navigate(['/servicio-medico/escaner']);
  }

  guardarDatosGenerales() {
    this.isSavingProfile = true;
    const type = this.route.snapshot.queryParamMap.get('type') || this.medicalProfile?.patient_type;
    
    let payload: any = {
      blood_type: this.medicalProfile.blood_type,
      allergies: this.medicalProfile.allergies,
      antecedentes_enfermedades: this.medicalProfile.antecedentes_enfermedades,
      antecedentes_hospitalizaciones: this.medicalProfile.antecedentes_hospitalizaciones,
      antecedentes_cirugias: this.medicalProfile.antecedentes_cirugias,
      antecedentes_traumatismos: this.medicalProfile.antecedentes_traumatismos,
      antecedentes_transfusiones: this.medicalProfile.antecedentes_transfusiones,
      antecedentes_inmunizaciones: this.medicalProfile.antecedentes_inmunizaciones,
      nopat_estilo_vida: this.medicalProfile.nopat_estilo_vida,
      nopat_dieta: this.medicalProfile.nopat_dieta,
      nopat_actividades: this.medicalProfile.nopat_actividades,
      nopat_higiene: this.medicalProfile.nopat_higiene,
      medical_notes: this.medicalProfile.medical_notes
    };

    if (type === 'socio') {
      payload.id = this.token;
    } else {
      payload.token = this.token;
      if (type) {
        payload.type = type;
      }
      const uid = this.route.snapshot.queryParamMap.get('uid') || this.medicalProfile?.id || this.medicalProfile?.patient_id;
      if ((type === 'empleado' || type === 'colaborador') && uid) {
        payload.user_id = uid;
      }
    }

    const request$ = type === 'socio'
      ? this.servicioMedico.updateSocioMedicalProfile(payload)
      : this.servicioMedico.updateMedicalProfile(payload);

    request$
      .pipe(finalize(() => {
        this.isSavingProfile = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            Swal.fire('Éxito', 'Datos generales guardados correctamente.', 'success');
          } else {
            Swal.fire('Error', 'Error: ' + res.message, 'error');
          }
        },
        error: (err) => {
          console.error(err);
          Swal.fire('Error', 'Error al guardar datos generales.', 'error');
        }
      });
  }

  syncFromNetSuite() {
    if (!this.token) return;
    
    this.isSyncingNetSuite = true;
    this.servicioMedico.syncSocioHealth(this.token, this.medicalProfile?.patient_type)
      .pipe(finalize(() => {
        this.isSyncingNetSuite = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            Swal.fire({
              toast: true,
              position: 'top-end',
              icon: 'success',
              title: 'Datos médicos sincronizados',
              showConfirmButton: false,
              timer: 3000
            });
            // Reload the profile to show the new data
            this.loadProfile();
          } else {
            Swal.fire('Atención', res.message || 'El socio no tiene expediente en NetSuite', 'info');
          }
        },
        error: (err) => {
          console.error(err);
          const errorMessage = err?.error?.message || 'No se pudo conectar con NetSuite';
          Swal.fire('Error', errorMessage, 'error');
        }
      });
  }

  notifyAdmin() {
    if (!this.medicalProfile) return;
    
    this.isNotifyingAdmin = true;
    const fullName = `${this.medicalProfile.first_name || this.medicalProfile.firstName || ''} ${this.medicalProfile.last_name || this.medicalProfile.lastName || ''}`.trim();
    
    this.servicioMedico.notificarAdminCursos({ name: fullName })
      .pipe(finalize(() => {
        this.isNotifyingAdmin = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            Swal.fire({
              icon: 'success',
              title: 'Notificación Enviada',
              text: 'Se ha notificado al administrador exitosamente.',
              timer: 2500,
              showConfirmButton: false
            });
          } else {
            Swal.fire('Error', res.message || 'No se pudo enviar la notificación.', 'error');
          }
        },
        error: (err) => {
          console.error(err);
          Swal.fire('Error', 'Error de conexión al enviar WhatsApp.', 'error');
        }
      });
  }

  iniciarNuevaConsulta() {
    this.nuevaConsultaData = this.getDefaultConsultaData();
    this.isEditingConsulta = false;
    this.consultaEditId = null;
    this.medicoSearchTerm = this.getMedicoName(this.nuevaConsultaData.medico_user_id);
    this.enfermeraSearchTerm = '';
    this.setTab('nueva_consulta');
    this.loadProducts();
  }

  eliminarConsulta(consulta: any, event: Event) {
    event.stopPropagation();
    Swal.fire({
      title: '¿Eliminar consulta?',
      text: 'Esta acción no se puede deshacer.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.servicioMedico.deleteConsulta(consulta.id).subscribe({
          next: (res: any) => {
            if (res.success) {
              Swal.fire('Eliminado', 'La consulta ha sido eliminada.', 'success');
              this.consultas = this.consultas.filter(c => c.id !== consulta.id);
            } else {
              Swal.fire('Error', res.message, 'error');
            }
          },
          error: (err) => {
            Swal.fire('Error', 'No se pudo eliminar la consulta.', 'error');
          }
        });
      }
    });
  }

  enviarANetsuite(consulta: any, event: Event) {
    event.stopPropagation();
    if (!consulta.motivo_consulta && !consulta.motivo) {
      Swal.fire('Atención', 'El motivo de la consulta es obligatorio antes de cerrar.', 'warning');
      return;
    }

    Swal.fire({
      title: '¿Enviar a NetSuite?',
      text: 'Esto cerrará la consulta y afectará inventario si hay materiales. Ya no podrás editarla.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, enviar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        const payload = { ...consulta, status: 'cerrada' };
        // Parse materiales just in case for the backend
        if (typeof payload.materiales_json === 'string') {
          try { payload.materiales_json = JSON.parse(payload.materiales_json); } catch(e) {}
        }
        
        this.servicioMedico.updateConsulta(consulta.id, payload).subscribe({
          next: (res: any) => {
            if (res.success) {
              Swal.fire('Éxito', 'Consulta enviada a NetSuite y cerrada.', 'success');
              const index = this.consultas.findIndex(c => c.id === consulta.id);
              if (index !== -1) {
                this.consultas[index] = res.data;
              }
            } else {
              Swal.fire('Error', res.message, 'error');
            }
          },
          error: (err) => {
            console.error(err);
            const errorMsg = err.error && err.error.message ? err.error.message : 'No se pudo enviar la consulta.';
            Swal.fire('Error', errorMsg, 'error');
          }
        });
      }
    });
  }

  editarConsulta(consulta: any) {
    console.log('Editando consulta:', consulta);
    this.isEditingConsulta = true;
    this.consultaEditId = consulta.id;
    
    // Parse materials if they come as string
    let parsedMateriales = [];
    if (consulta.materiales_json) {
      if (typeof consulta.materiales_json === 'string') {
        try {
          parsedMateriales = JSON.parse(consulta.materiales_json);
        } catch(e) {
          console.error("Error parsing materiales_json", e);
        }
      } else if (Array.isArray(consulta.materiales_json)) {
        parsedMateriales = consulta.materiales_json;
      }
    }

    this.nuevaConsultaData = {
      ...this.getDefaultConsultaData(),
      ...consulta,
      ubicacion_netsuite: consulta.ubicacion_netsuite ? String(consulta.ubicacion_netsuite) : '',
      materiales_json: parsedMateriales
    };
    this.medicoSearchTerm = this.getMedicoName(this.nuevaConsultaData.medico_user_id);
    this.enfermeraSearchTerm = this.getEnfermeraName(this.nuevaConsultaData.enfermera_user_id);
    this.setTab('editar_consulta');
    this.loadProducts();
  }

  cancelarConsulta() {
    this.setTab('expediente');
  }

  getDefaultConsultaData() {
    const currentUser = this.authService.getCurrentUser();
    return {
      ubicacion_netsuite: '',
      medico_user_id: currentUser ? currentUser.id : null,
      enfermera_user_id: null,
      tipo_atencion_id: 1, // 1 = Rutina, 2 = Urgencia
      se_requirio_ambulancia: false,
      nivel_atencion: false,
      status: 'abierta',
      ta_sistolica: null,
      ta_diastolica: null,
      fc: null,
      fr: null,
      temperatura: null,
      peso: null,
      talla: null,
      imc: null,
      saturacion_o2: null,
      glucosa: null,
      notas_enfermeria: '',
      motivo_consulta: '',
      padecimiento_actual: '',
      exploracion_fisica: '',
      diagnostico: '',
      plan_tratamiento: '',
      materiales_json: []
    };
  }

  toggleTipoAtencion(event: any) {
    this.nuevaConsultaData.tipo_atencion_id = event.target.checked ? 2 : 1;
  }

  calcularIMC() {
    if (this.nuevaConsultaData.peso && this.nuevaConsultaData.talla) {
      const peso = parseFloat(this.nuevaConsultaData.peso);
      const tallaMetros = parseFloat(this.nuevaConsultaData.talla) / 100;
      if (tallaMetros > 0) {
        const imc = peso / (tallaMetros * tallaMetros);
        this.nuevaConsultaData.imc = imc.toFixed(2);
      }
    } else {
      this.nuevaConsultaData.imc = null;
    }
  }

  agregarMaterial() {
    if (!this.nuevoMaterial.product_id || this.nuevoMaterial.cantidad <= 0) {
      Swal.fire('Atención', 'Debe seleccionar un producto válido de NetSuite y una cantidad mayor a 0', 'warning');
      return;
    }
    this.nuevaConsultaData.materiales_json.push({ 
      ...this.nuevoMaterial,
      no_incluir: !this.nuevoMaterial.descuenta_inventario 
    });
    this.nuevoMaterial = { product_id: null, product_name: '', cantidad: 0, descuenta_inventario: true };
  }

  removerMaterial(index: number) {
    this.nuevaConsultaData.materiales_json.splice(index, 1);
  }

  guardarConsulta(cerrar: boolean) {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    
    if (!this.nuevaConsultaData.motivo_consulta || 
        !this.nuevaConsultaData.ubicacion_netsuite || 
        !this.nuevaConsultaData.medico_user_id) {
      this.showValidationErrors = true;
      Swal.fire('Atención', 'Por favor complete todos los campos obligatorios (*).', 'warning');
      return;
    }

    this.showValidationErrors = false;
    this.isSavingConsulta = true;
    const payload = {
      ...this.nuevaConsultaData,
      status: cerrar ? 'cerrada' : 'abierta',
      patient_token: this.token,
      patient_type: this.medicalProfile?.patient_type
    };

    const request$ = this.isEditingConsulta && this.consultaEditId
      ? this.servicioMedico.updateConsulta(this.consultaEditId, payload)
      : this.servicioMedico.createConsulta(payload);

    request$
      .pipe(finalize(() => {
        this.isSavingConsulta = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res: any) => {
          if (res.success) {
            Swal.fire('Éxito', this.isEditingConsulta ? 'Consulta actualizada correctamente' : 'Consulta registrada correctamente', 'success');
            if (cerrar || !this.isEditingConsulta) {
              this.cancelarConsulta();
            } else {
              // Es una edición de borrador ("Solo Guardar"), nos quedamos en la pantalla.
              // No hacemos nada para que el usuario pueda seguir editando.
            }
            this.loadConsultas(); // Recargar historial
          } else {
            Swal.fire('Error', 'Error: ' + res.message, 'error');
          }
        },
        error: (err) => {
          console.error(err);
          const errorMsg = err.error && err.error.message ? err.error.message : 'Error al guardar la consulta';
          Swal.fire('Error', errorMsg, 'error');
        }
      });
  }

  hasRisk(value: string | null | undefined): boolean {
    if (!value) return false;
    const valLow = value.toLowerCase().trim();
    if (valLow === 'ninguna' || valLow === 'ninguno' || valLow === 'no' || valLow === 'na' || valLow === 'n/a') {
      return false;
    }
    return true;
  }

  /**
   * Normaliza fechas/horas recibidas del backend (que guarda en UTC) para que Angular DatePipe
   * siempre muestre la hora local real de México (evita desfases de +6h o de -1 día en YYYY-MM-DD).
   */
  normalizeUtcDate(val: any): string | Date | null {
    if (!val) return null;
    if (val instanceof Date) return val;
    const s = String(val).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return `${s}T12:00:00`;
    }
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
      return s.replace(' ', 'T') + 'Z';
    }
    return s;
  }

  isDateOnlyRecord(c: any): boolean {
    if (!c) return false;
    if (c.from_netsuite_date_only) return true;
    const s = String(c.created || '').trim();
    return /^\d{4}-\d{2}-\d{2}(T12:00:00)?$/.test(s) && Number(c.id) < 0;
  }
}
