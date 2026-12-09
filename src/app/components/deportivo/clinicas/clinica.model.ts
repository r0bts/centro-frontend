// ── Interfaces del Modelo de Clínicas ──────────────────────────────────────────

export interface ClinicActividad {
  id: number;
  nombre: string;
  icono?: string;
  color?: string;
}

export interface ClinicInstructor {
  id: number;
  nombre?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  specialty?: string;
}

export interface ClinicLocation {
  id: number;
  name: string;
}

export interface ClinicArea {
  id: number;
  name: string;
}

export interface ClinicSubstitutionItem {
  id: number;
  clinic_id: number;
  original_instructor_id?: number;
  substitute_instructor_id?: number;
  original_area_id?: number;
  substitute_area_id?: number;
  start_date: string;
  end_date: string;
  reason_id?: number | null;
  reason: string;
  reason_category?: {
    id: number;
    nombre: string;
    categoria?: string;
  };
  status: 'active' | 'cancelled' | 'completed';
  created_at: string;
  original_instructor?: {
    id: number;
    first_name: string;
    last_name: string;
  };
  substitute_instructor?: {
    id: number;
    first_name: string;
    last_name: string;
  };
  original_area?: {
    id: number;
    name: string;
  };
  substitute_area?: {
    id: number;
    name: string;
  };
  creator?: {
    id: number;
    username: string;
    first_name: string;
    last_name: string;
  };
}

export interface ClinicCycleItem {
  id: number;
  clinic_id: number;
  cycle_number: number;
  name?: string;
  start_date: string;
  end_date: string;
  price: string | number;
  max_capacity: number;
  total_enrolled: number;
  active_enrolled_count?: number;
  paid_count?: number;
  pending_count?: number;
  cancelled_count?: number;
  paid_amount?: number;
  is_current_cycle?: boolean;
  status: 'draft' | 'upcoming' | 'ongoing' | 'completed' | 'cancelled' | 'active';
  created_by?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ClinicItem {
  id: number;
  activity_id: number;
  instructor_id: number;
  location_id: number;
  area_id: number;
  sale_type_id: number;
  ns_item_id?: number | null;
  name: string;
  description?: string;
  venue_details?: string;
  days_of_week?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  duration_minutes?: number | null;
  start_date: string;
  end_date: string;
  max_capacity: number;
  current_cycle?: number;
  current_enrolled_count: number;
  price: string | number;
  status: 'draft' | 'upcoming' | 'ongoing' | 'completed' | 'cancelled';
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  actividade?: ClinicActividad;
  instructor?: ClinicInstructor;
  location?: ClinicLocation;
  area?: ClinicArea;
  clinic_substitutions?: ClinicSubstitutionItem[];
  clinic_cycles?: ClinicCycleItem[];
}

export interface ClinicEnrollmentCheckoutSession {
  token: string;
  payment_url: string;
  karlopay_order_id?: number | null;
  expires_at?: string | null;
  is_expired?: boolean;
}

export interface ClinicEnrollmentItem {
  id: number;
  clinic_id: number;
  cycle_number?: number;
  cycle_id?: number | null;
  socio_id?: number | null;
  titular_id?: number | null;
  student_id?: number | null;
  full_name: string;
  member_number?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  sale_type_id: number;
  payment_reference: string;
  total_amount: number | string;
  amount_paid?: number | string;
  payment_status: 'pending' | 'paid' | 'cancelled' | 'refunded';
  status?: 'pending' | 'paid' | 'cancelled' | 'refunded';
  coupon_code?: string | null;
  payment_method: string;
  karlopay_order_id?: number | null;
  karlopay_payment_id?: string | null;
  karlopay_auth_code?: string | null;
  karlopay_card_brand?: string | null;
  karlopay_last4?: string | null;
  karlopay_paid_at?: string | null;
  ns_sales_order_id?: number | null;
  ns_so_status?: string | null;
  ns_so_sync_error?: string | null;
  payment_link_sent_at?: string | null;
  ticket_email_sent_at?: string | null;
  qr_token: string;
  enrollment_date: string;
  is_active: boolean;
  created_at?: string;
  payment_url?: string | null;
  checkout_session?: ClinicEnrollmentCheckoutSession | null;
  clinic?: ClinicItem;
  clinic_cycle?: ClinicCycleItem;
}

export interface CurrentEnrollmentsSummary {
  total: number;
  paid: number;
  pending: number;
  cancelled: number;
  total_paid_amount: number;
  total_pending_amount: number;
}

export interface ClinicCouponSessionItem {
  id: number;
  coupon_id: number;
  session_id?: number | null;
  authorized_date: string;
  is_redeemed: boolean | number;
  redeemed_at?: string | null;
}

export interface ClinicCouponItem {
  id: number;
  coupon_code: string;
  source_enrollment_id?: number | null;
  source_clinic_id: number;
  target_clinic_id: number;
  socio_id?: number | null;
  student_name: string;
  reason: string;
  allows_overcapacity: boolean | number;
  validity_type: 'specific_dates' | 'full_week' | 'single_session' | 'open';
  status: 'issued' | 'redeemed' | 'expired' | 'cancelled';
  issued_at: string;
  valid_until?: string | null;
  redeemed_at?: string | null;
  qr_url?: string;
  total_sessions?: number;
  redeemed_sessions?: number;
  clinic_coupon_sessions?: ClinicCouponSessionItem[];
  source_clinic?: { id: number; name: string; current_cycle?: number };
  target_clinic?: { id: number; name: string; current_cycle?: number };
  source_enrollment?: { id: number; full_name: string; qr_token: string; contact_email?: string; cycle_number?: number };
}

export interface ClinicCausaCambio {
  id: number;
  nombre: string;
  categoria?: string;
  is_active?: boolean;
}

export interface ClinicChangeLogItem {
  id: number;
  clinic_id: number;
  user_id?: number;
  change_type: 'date_change' | 'instructor_change' | 'area_change' | 'renewal' | 'status_change';
  reason_id?: number | null;
  reason_text?: string | null;
  old_value?: any;
  new_value?: any;
  created_at: string;
  user?: {
    id: number;
    username: string;
    first_name: string;
    last_name: string;
  };
  reason_category?: {
    id: number;
    nombre: string;
    categoria?: string;
  };
}

