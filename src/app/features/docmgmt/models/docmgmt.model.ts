export interface DocmgmtProcedure {
  id?: number;
  name: string;
  title?: string;
  code?: string | null;
  description: string;
  status: 'draft' | 'published' | 'archived';
  is_active?: boolean;
  created_by?: number;
  updated_by?: number;
  deleted_at?: string | null;
  created?: string;
  modified?: string;
  created_at?: string;
  updated_at?: string;
  docmgmt_procedure_documents?: DocmgmtDocument[];
  docmgmt_procedure_permissions?: DocmgmtPermission[];
}

export interface DocmgmtDocument {
  id?: number;
  procedure_id: number;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size?: number;
  version_number?: number;
  uploaded_by?: number;
  created?: string;
  created_at?: string;
}

export interface DocmgmtPermission {
  id?: number;
  procedure_id?: number;
  permission_type: 'department' | 'user' | 'all';
  department_id?: number | null;
  user_id?: number | null;
  granted_by?: number;
  created_at?: string;
  displayName?: string;
}
