export interface PrepaidPackage {
  id: number;
  activity_id: number;
  location_id: number;
  area_id: number;
  instructor_id?: number | null;
  name: string;
  description?: string | null;
  days_of_week: string;
  start_time: string;
  end_time: string;
  validity_days: number;
  price_per_class: number | string;
  sale_type_id?: number | null;
  ns_item_id?: number | null;
  is_active: boolean | number;
  spots_count?: number;
  enrolled_count?: number;
  actividade?: { id: number; nombre: string; color?: string; icono?: string };
  location?: { id: number; name: string };
  area?: { id: number; name: string };
  instructor?: { id: number; first_name: string; last_name: string; email?: string };
}

export interface PrepaidClassSession {
  id: number;
  package_id: number;
  activity_id: number;
  location_id: number;
  area_id: number;
  instructor_id?: number | null;
  session_date: string;
  start_time: string;
  end_time: string;
  max_capacity: number;
  booked_count: number;
  scanner_token: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  area?: { id: number; name: string };
  instructor?: { id: number; first_name: string; last_name: string };
}

export interface AreaLayoutSpot {
  position_id: number;
  fila_index: number;
  columna_index: number;
  etiqueta: string;
  tipo: 'instructor' | 'lugar' | 'vacio';
  status: 'available' | 'reserved' | 'attended' | 'instructor' | 'vacio';
  reservation_id?: number | null;
  socio_id?: number | null;
  socio_name?: string | null;
  membership_number?: string | null;
  attended_at?: string | null;
}

export interface UserPrepaidPackage {
  id: number;
  package_id: number;
  activity_id: number;
  socio_id: number;
  full_name?: string;
  entityid?: string;
  email?: string;
  phone?: string;
  membership_number?: string | null;
  total_classes: number;
  remaining_classes: number;
  validity_days: number;
  purchased_at: string;
  first_reservation_at?: string | null;
  expires_at?: string | null;
  payment_channel: 'karlopay' | 'manual_admin' | 'recepcion' | 'kiosco';
  payment_status: 'pending' | 'paid' | 'failed' | 'refunded';
  total_amount: number | string;
  payment_url?: string | null;
  ns_sales_order_id?: string | null;
  qr_token: string;
  status: 'pending_payment' | 'active_unused' | 'active' | 'exhausted' | 'expired' | 'cancelled';
}

export interface PrepaidLedgerItem {
  id: number;
  movement_type: string;
  delta: number;
  balance_after: number;
  notes?: string | null;
  created_at: string;
}
