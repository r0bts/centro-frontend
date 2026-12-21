import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { InstructorPortalService } from '../services/instructor-portal/instructor-portal.service';

export const instructorAuthGuard: CanActivateFn = () => {
  const service = inject(InstructorPortalService);
  const router = inject(Router);
  if (service.isAuthenticated()) {
    return true;
  }
  router.navigate(['/instructor-portal/login']);
  return false;
};

export const instructorLoginGuard: CanActivateFn = () => {
  const service = inject(InstructorPortalService);
  const router = inject(Router);
  if (service.isAuthenticated()) {
    router.navigate(['/instructor-portal/agenda']);
    return false;
  }
  return true;
};
