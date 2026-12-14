export interface UserRow {
  id: string;
  contact_email: string;
  display_name: string;
}

export interface Database {
  users: UserRow[];
}
