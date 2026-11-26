// Hand-written to match supabase/migrations until `npm run db:types` can be run against a
// local Supabase (needs Docker + the Supabase CLI). Regenerating will replace this file;
// the shape follows the generator's so imports keep working.
// Covers the tables, views and functions the app and edge functions use.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Insert = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Partial<Row>;
  Relationships: [];
};

export type StaffRole = 'maintainer' | 'reviewer';
export type MapStatus = 'draft' | 'published' | 'retired';
export type NodeKind = 'aisle' | 'entrance' | 'checkout' | 'junction';
export type AisleVerificationDb = 'double_checked' | 'single_check' | 'shopper_note' | 'none';
export type TripStatus = 'planned' | 'in_progress' | 'finished';
export type TripEventType = 'GOT_IT' | 'CANT_FIND' | 'UNDO' | 'END_EARLY';
export type ReportChoice = 'help_card' | 'report_empty';
export type ReportStatus = 'open' | 'accepted' | 'rejected';

export interface Database {
  public: {
    Tables: {
      user_roles: Table<{ user_id: string; role: StaffRole }>;
      stores: Table<
        {
          id: string;
          name: string;
          address: string | null;
          current_map_version_id: string | null;
          created_at: string;
        },
        { name: string; address?: string | null }
      >;
      map_versions: Table<
        {
          id: string;
          store_id: string;
          version: number;
          status: MapStatus;
          entrance_node: string | null;
          checkout_node: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          published_at: string | null;
        },
        never
      >;
      map_nodes: Table<
        {
          map_version_id: string;
          id: string;
          kind: NodeKind;
          label: string;
          x: number;
          y: number;
          label_checked_by: string | null;
          label_entered_by: string | null;
          sign_photo_path: string | null;
        },
        {
          map_version_id: string;
          id: string;
          kind: NodeKind;
          label: string;
          x: number;
          y: number;
          sign_photo_path?: string | null;
        }
      >;
      map_edges: Table<{
        map_version_id: string;
        from_node: string;
        to_node: string;
        distance_m: number;
      }>;
      categories: Table<{ store_id: string; id: string; label: string }>;
      category_placements: Table<{
        map_version_id: string;
        store_id: string;
        category_id: string;
        node_id: string;
      }>;
      items: Table<
        {
          id: string;
          store_id: string;
          name: string;
          hint: string | null;
          category_id: string | null;
          photo_path: string | null;
          created_at: string;
        },
        {
          store_id: string;
          name: string;
          hint?: string | null;
          category_id?: string | null;
          photo_path?: string | null;
        }
      >;
      item_aliases: Table<{ item_id: string; alias: string }>;
      item_placements: Table<
        {
          map_version_id: string;
          item_id: string;
          node_id: string;
          section: string | null;
          verification: AisleVerificationDb;
          last_verified_at: string;
        },
        {
          map_version_id: string;
          item_id: string;
          node_id: string;
          section?: string | null;
          verification?: AisleVerificationDb;
          last_verified_at?: string;
        }
      >;
      heldout_items: Table<{
        id: string;
        store_id: string;
        typed_text: string;
        observed_aisle_label: string;
        observed_section: string | null;
        observed_at: string;
      }>;
      match_cache: Table<{
        store_id: string;
        normalize_version: number;
        key: string;
        item_id: string | null;
        category_id: string | null;
        evidence: number;
        created_at: string;
      }>;
      trips: Table<
        {
          id: string;
          user_id: string;
          store_id: string;
          map_version_id: string;
          plan: Json;
          status: TripStatus;
          started_at: string;
          finished_at: string | null;
        },
        { user_id?: string; store_id: string; map_version_id: string; plan: Json }
      >;
      trip_events: Table<
        {
          trip_id: string;
          seq: number;
          type: TripEventType;
          payload: Json;
          at: string;
          received_at: string;
        },
        { trip_id: string; seq: number; type: TripEventType; payload?: Json; at: string }
      >;
      reports: Table<{
        id: string;
        trip_id: string;
        seq: number;
        user_id: string;
        store_id: string;
        map_version_id: string;
        item_id: string | null;
        node_id: string | null;
        list_item_id: string;
        choice: ReportChoice;
        at: string;
        status: ReportStatus;
        note: string | null;
      }>;
      review_decisions: Table<{
        id: string;
        report_id: string;
        reviewer_id: string;
        decision: ReportStatus;
        note: string | null;
        fix_map_version_id: string | null;
        decided_at: string;
      }>;
    };
    Views: {
      review_queue: {
        Row: {
          id: string;
          store_id: string;
          map_version_id: string;
          item_id: string | null;
          item_name: string | null;
          node_id: string | null;
          choice: ReportChoice;
          at: string;
          trip_id: string;
          open_reports_for_item: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      sync_outbox: { Args: { entries: Json }; Returns: string[] };
      finish_trip: { Args: { p_trip_id: string }; Returns: undefined };
      create_draft_map_version: { Args: { p_store_id: string }; Returns: string };
      confirm_aisle_label: {
        Args: { p_map_version_id: string; p_node_id: string };
        Returns: undefined;
      };
      unreachable_map_nodes: { Args: { p_map_version_id: string }; Returns: string[] };
      publish_map_version: { Args: { p_version_id: string }; Returns: undefined };
      decide_report: {
        Args: {
          p_report_id: string;
          p_decision: ReportStatus;
          p_note?: string | null;
          p_fix_map_version_id?: string | null;
        };
        Returns: string;
      };
      planning_snapshot: { Args: { p_store_id: string }; Returns: Json };
      has_role: { Args: { r: StaffRole }; Returns: boolean };
      is_staff: { Args: Record<string, never>; Returns: boolean };
    };
    Enums: {
      staff_role: StaffRole;
      map_status: MapStatus;
      node_kind: NodeKind;
      aisle_verification: AisleVerificationDb;
      trip_status: TripStatus;
      trip_event_type: TripEventType;
      report_choice: ReportChoice;
      report_status: ReportStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
