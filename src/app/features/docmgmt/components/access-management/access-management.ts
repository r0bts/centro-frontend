import { Component, OnInit, Input, Output, EventEmitter, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DocmgmtService } from '../../docmgmt.service';
import { DocmgmtProcedure, DocmgmtPermission } from '../../models/docmgmt.model';
import { forkJoin, Observable, of } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { DepartmentLimitsService } from '../../../../services/department-limits.service';
import { UserService } from '../../../../services/user.service';

@Component({
  selector: 'app-access-management',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './access-management.html',
  styleUrls: ['./access-management.scss']
})
export class AccessManagementComponent implements OnInit {
  private docmgmtService = inject(DocmgmtService);
  private deptLimitsService = inject(DepartmentLimitsService);
  private userService = inject(UserService);
  private cdr = inject(ChangeDetectorRef);

  @Input() procedureId!: number;
  @Output() close = new EventEmitter<boolean>(); // Emit true if saved, false if cancelled

  procedure: DocmgmtProcedure | null = null;
  loading = true;
  saving = false;
  error: string | null = null;

  isVisibleToAll = false;
  originalVisibleToAll = false;
  originalAllPermId: number | null = null;

  departments: any[] = [];

  // Department search
  searchDeptTerm = '';
  deptSearchResults: any[] = [];

  get selectedDepartments(): any[] {
    return this.departments.filter(d => d.selected);
  }

  get hasVisibilityConfigured(): boolean {
    return this.isVisibleToAll || this.selectedDepartmentsCount > 0 || this.selectedUsers.length > 0;
  }

  toggleVisibleToAll() {
    this.isVisibleToAll = !this.isVisibleToAll;
    this.error = null;
  }

  searchDept() {
    if (!this.searchDeptTerm.trim()) {
      this.deptSearchResults = [];
      return;
    }
    const term = this.searchDeptTerm.toLowerCase();
    this.deptSearchResults = this.departments.filter(d => !d.selected && d.name.toLowerCase().includes(term));
  }

  addDepartment(dept: any) {
    dept.selected = true;
    this.searchDeptTerm = '';
    this.deptSearchResults = [];
    this.error = null;
  }

  removeDepartment(dept: any) {
    dept.selected = false;
  }

  searchUserTerm = '';
  usersSearchResults: any[] = [];
  selectedUsers: any[] = []; // { id, name, permId }

  // Original list to calculate diffs
  originalPermissions: DocmgmtPermission[] = [];

  ngOnInit() {
    this.loadDepartments();
  }

  loadDepartments() {
    this.docmgmtService.getDepartments().subscribe({
      next: (res: any) => {
        const depts = res.data?.departments || res.departments || res.data || [];
        this.departments = depts.map((d: any) => ({
          id: d.id || d.department_id,
          name: d.name || d.department_name,
          icon: 'bi-building',
          selected: false,
          original: false,
          permId: null
        }));
        
        // After loading departments, load the procedure
        if (this.procedureId) {
          this.loadProcedure(this.procedureId);
        } else {
          setTimeout(() => {
            this.loading = false;
            this.cdr.detectChanges();
          });
        }
      },
      error: () => {
        this.error = 'Error al cargar departamentos.';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  loadProcedure(id: number) {
    this.docmgmtService.getProcedure(id).subscribe({
      next: (res: any) => {
        if (res.docmgmtProcedure) {
          const proc = res.docmgmtProcedure;
          this.procedure = {
            ...proc,
            name: proc.name || proc.title || '',
            status: proc.status || (proc.is_active === false ? 'archived' : 'published')
          };
          this.originalPermissions = res.docmgmtProcedure.docmgmt_procedure_permissions || [];
          this.mapPermissions();
        } else {
          this.error = 'Procedimiento no encontrado.';
        }
        setTimeout(() => {
          this.loading = false;
          this.cdr.detectChanges();
        });
      },
      error: () => {
        this.error = 'Error de conexión.';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  mapPermissions() {
    this.isVisibleToAll = false;
    this.originalVisibleToAll = false;
    this.originalAllPermId = null;
    this.selectedUsers = [];

    this.originalPermissions.forEach(p => {
      if (p.permission_type === 'all') {
        this.isVisibleToAll = true;
        this.originalVisibleToAll = true;
        this.originalAllPermId = p.id || null;
      } else if (p.permission_type === 'department') {
        let dept = this.departments.find(d => Number(d.id) === Number(p.department_id));
        if (!dept) {
          dept = {
            id: p.department_id,
            name: p.displayName || (p as any).department_name || ('Depto ' + p.department_id),
            icon: 'bi-building',
            selected: true,
            original: true,
            permId: p.id || null
          };
          this.departments.push(dept);
        } else {
          dept.selected = true;
          dept.original = true;
          dept.permId = p.id || null;
          if (p.displayName || (p as any).department_name) {
            dept.name = p.displayName || (p as any).department_name;
          }
        }
      } else if (p.permission_type === 'user') {
        const initialName = p.displayName || (p as any).user_name || null;
        const userObj = {
          id: p.user_id,
          name: initialName || 'Cargando...',
          permId: p.id,
          original: true
        };
        this.selectedUsers.push(userObj);
        
        if (!initialName && p.user_id) {
          this.userService.getUserById(p.user_id.toString()).subscribe({
            next: (res: any) => {
              if (res && res.user) {
                userObj.name = `${res.user.firstName || res.user.first_name || ''} ${res.user.lastName || res.user.last_name || ''}`.trim() || res.user.username;
                this.cdr.detectChanges();
              } else {
                userObj.name = 'Usuario ' + p.user_id;
                this.cdr.detectChanges();
              }
            },
            error: () => {
              userObj.name = 'Usuario ' + p.user_id;
              this.cdr.detectChanges();
            }
          });
        }
      }
    });
  }

  toggleDepartment(dept: any) {
    dept.selected = !dept.selected;
    this.error = null;
  }

  searchUserTimer: any;

  searchUser() {
    if (this.searchUserTimer) {
      clearTimeout(this.searchUserTimer);
    }
    
    this.searchUserTimer = setTimeout(() => {
      if (!this.searchUserTerm.trim() || this.searchUserTerm.length < 2) {
        this.usersSearchResults = [];
        this.cdr.detectChanges();
        return;
      }
      
      this.userService.getAllUsers(20, 1, this.searchUserTerm).subscribe({
        next: (users) => {
          this.usersSearchResults = users.map(u => ({
            ...u,
            name: `${u.firstName || (u as any).first_name || ''} ${u.lastName || (u as any).last_name || ''}`.trim() || u.username || u.email
          }));
          this.cdr.detectChanges();
        },
        error: () => {
          this.usersSearchResults = [];
          this.cdr.detectChanges();
        }
      });
    }, 300);
  }

  addUser(user: any) {
    if (!this.selectedUsers.find(u => Number(u.id) === Number(user.id))) {
      const displayName = user.name || `${user.firstName || user.first_name || ''} ${user.lastName || user.last_name || ''}`.trim() || user.username || ('Usuario ' + user.id);
      this.selectedUsers.push({
        id: user.id,
        name: displayName,
        permId: null,
        original: false
      });
    }
    this.searchUserTerm = '';
    this.usersSearchResults = [];
    this.error = null;
  }

  removeUser(index: number) {
    this.selectedUsers.splice(index, 1);
  }

  getInitials(name: string): string {
    if (!name || !name.trim()) return 'US';
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.trim().substring(0, 2).toUpperCase();
  }

  goBack(saved = false) {
    this.close.emit(saved);
  }

  saveAccess() {
    if (!this.procedure) return;

    if (!this.hasVisibilityConfigured) {
      this.error = 'No se puede guardar sin visibilidad configurada. Activa "Todos" o selecciona al menos un departamento o usuario.';
      this.cdr.detectChanges();
      return;
    }

    this.error = null;
    this.saving = true;

    const addOps: Observable<any>[] = [];
    const deleteOps: Observable<any>[] = [];

    if (this.isVisibleToAll) {
      if (!this.originalVisibleToAll) {
        addOps.push(this.docmgmtService.addPermission({
          procedure_id: this.procedure.id!,
          permission_type: 'all'
        }));
      }
      // Eliminar permisos individuales previos (departamentos/usuarios) para dejar solo 'all'
      for (const p of this.originalPermissions) {
        if (p.permission_type !== 'all' && p.id) {
          deleteOps.push(this.docmgmtService.deletePermission(p.id));
        }
      }
    } else {
      // Quitar permiso 'all' si existía antes
      if (this.originalVisibleToAll && this.originalAllPermId) {
        deleteOps.push(this.docmgmtService.deletePermission(this.originalAllPermId));
      }

      // Diff para departamentos
      for (const dept of this.departments) {
        if (dept.selected && !dept.original) {
          addOps.push(this.docmgmtService.addPermission({
            procedure_id: this.procedure.id!,
            permission_type: 'department',
            department_id: dept.id
          }));
        } else if (!dept.selected && dept.original && dept.permId) {
          deleteOps.push(this.docmgmtService.deletePermission(dept.permId));
        }
      }

      // Diff para usuarios
      for (const user of this.selectedUsers) {
        if (!user.original) {
          addOps.push(this.docmgmtService.addPermission({
            procedure_id: this.procedure.id!,
            permission_type: 'user',
            user_id: user.id
          }));
        }
      }
      for (const p of this.originalPermissions) {
        if (p.permission_type === 'user') {
          const stillSelected = this.selectedUsers.find(u => Number(u.id) === Number(p.user_id));
          if (!stillSelected && p.id) {
            deleteOps.push(this.docmgmtService.deletePermission(p.id));
          }
        }
      }
    }

    if (addOps.length === 0 && deleteOps.length === 0) {
      this.saving = false;
      this.goBack();
      return;
    }

    // Ejecutar altas primero y luego bajas para no dejar el procedimiento sin reglas intermedias
    const addPhase$ = addOps.length > 0 ? forkJoin(addOps) : of([]);
    addPhase$.pipe(
      switchMap((addResults: any[]) => {
        const failedAdd = addResults.find(r => r && r.success === false);
        if (failedAdd) {
          throw { error: { message: failedAdd.message || 'No se pudieron guardar los nuevos accesos.' } };
        }
        return deleteOps.length > 0 ? forkJoin(deleteOps) : of([]);
      })
    ).subscribe({
      next: (delResults: any[]) => {
        const failedDel = delResults.find(r => r && r.success === false);
        if (failedDel) {
          this.error = failedDel.message || 'Ocurrió un error al revocar permisos anteriores.';
          this.saving = false;
          this.cdr.detectChanges();
          return;
        }
        this.saving = false;
        this.goBack(true);
      },
      error: (err) => {
        this.error = err?.error?.message || 'Ocurrió un error al guardar los permisos.';
        this.saving = false;
        this.cdr.detectChanges();
      }
    });
  }

  get selectedDepartmentsCount(): number {
    return this.departments.filter(d => d.selected).length;
  }
}
