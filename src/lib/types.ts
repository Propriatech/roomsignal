export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      abonnements_push: {
        Row: {
          auth: string
          cree_a: string
          endpoint: string
          id: string
          p256dh: string
          personne_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          cree_a?: string
          endpoint: string
          id?: string
          p256dh: string
          personne_id: string
        }
        Update: {
          auth?: string
          cree_a?: string
          endpoint?: string
          id?: string
          p256dh?: string
          personne_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "abonnements_push_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      activite: {
        Row: {
          cree_a: string
          id: string
          jour: string
          texte: string
        }
        ComputedFields: never
        Insert: {
          cree_a?: string
          id?: string
          jour: string
          texte: string
        }
        Update: {
          cree_a?: string
          id?: string
          jour?: string
          texte?: string
        }
        Relationships: []
      }
      chambres: {
        Row: {
          active: boolean
          etage: number | null
          id: string
          numero: string
          type_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          etage?: number | null
          id?: string
          numero: string
          type_id?: string | null
        }
        Update: {
          active?: boolean
          etage?: number | null
          id?: string
          numero?: string
          type_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chambres_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "types_chambre"
            referencedColumns: ["id"]
          },
        ]
      }
      journees: {
        Row: {
          envoyee_a: string | null
          jour: string
        }
        ComputedFields: never
        Insert: {
          envoyee_a?: string | null
          jour: string
        }
        Update: {
          envoyee_a?: string | null
          jour?: string
        }
        Relationships: []
      }
      menages: {
        Row: {
          chambre_id: string
          client_present_a: string | null
          commentaire: string | null
          controle_a: string | null
          id: string
          jour: string
          note: number | null
          personne_id: string
          priorite: number
          reprise_a: string | null
          reprise_motif: string | null
          statut: Database["public"]["Enums"]["statut_menage"]
          termine_a: string | null
          type: Database["public"]["Enums"]["type_menage"]
        }
        ComputedFields: never
        Insert: {
          chambre_id: string
          client_present_a?: string | null
          commentaire?: string | null
          controle_a?: string | null
          id?: string
          jour: string
          note?: number | null
          personne_id: string
          priorite?: number
          reprise_a?: string | null
          reprise_motif?: string | null
          statut?: Database["public"]["Enums"]["statut_menage"]
          termine_a?: string | null
          type: Database["public"]["Enums"]["type_menage"]
        }
        Update: {
          chambre_id?: string
          client_present_a?: string | null
          commentaire?: string | null
          controle_a?: string | null
          id?: string
          jour?: string
          note?: number | null
          personne_id?: string
          priorite?: number
          reprise_a?: string | null
          reprise_motif?: string | null
          statut?: Database["public"]["Enums"]["statut_menage"]
          termine_a?: string | null
          type?: Database["public"]["Enums"]["type_menage"]
        }
        Relationships: [
          {
            foreignKeyName: "menages_chambre_id_fkey"
            columns: ["chambre_id"]
            isOneToOne: false
            referencedRelation: "chambres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menages_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          chambre_id: string | null
          cree_a: string
          id: string
          pour_personne: string | null
          pour_role: Database["public"]["Enums"]["role_personne"] | null
          texte: string
        }
        ComputedFields: never
        Insert: {
          chambre_id?: string | null
          cree_a?: string
          id?: string
          pour_personne?: string | null
          pour_role?: Database["public"]["Enums"]["role_personne"] | null
          texte: string
        }
        Update: {
          chambre_id?: string | null
          cree_a?: string
          id?: string
          pour_personne?: string | null
          pour_role?: Database["public"]["Enums"]["role_personne"] | null
          texte?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_chambre_id_fkey"
            columns: ["chambre_id"]
            isOneToOne: false
            referencedRelation: "chambres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_pour_personne_fkey"
            columns: ["pour_personne"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications_lues: {
        Row: {
          notification_id: string
          personne_id: string
        }
        ComputedFields: never
        Insert: {
          notification_id: string
          personne_id: string
        }
        Update: {
          notification_id?: string
          personne_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_lues_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_lues_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      personnes: {
        Row: {
          active: boolean
          code_empreinte: string | null
          compte_id: string | null
          id: string
          prenom: string
          role: Database["public"]["Enums"]["role_personne"]
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code_empreinte?: string | null
          compte_id?: string | null
          id?: string
          prenom: string
          role: Database["public"]["Enums"]["role_personne"]
        }
        Update: {
          active?: boolean
          code_empreinte?: string | null
          compte_id?: string | null
          id?: string
          prenom?: string
          role?: Database["public"]["Enums"]["role_personne"]
        }
        Relationships: []
      }
      preparation: {
        Row: {
          chambre_id: string
          choix: Database["public"]["Enums"]["choix_menage"]
          jour: string
          personne_id: string | null
        }
        ComputedFields: never
        Insert: {
          chambre_id: string
          choix: Database["public"]["Enums"]["choix_menage"]
          jour: string
          personne_id?: string | null
        }
        Update: {
          chambre_id?: string
          choix?: Database["public"]["Enums"]["choix_menage"]
          jour?: string
          personne_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "preparation_chambre_id_fkey"
            columns: ["chambre_id"]
            isOneToOne: false
            referencedRelation: "chambres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "preparation_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      reglages: {
        Row: {
          commentaires_controle: string[]
          fuseau: string
          id: boolean
          motifs_signalement: string[]
          nom_hotel: string | null
        }
        ComputedFields: never
        Insert: {
          commentaires_controle?: string[]
          fuseau?: string
          id?: boolean
          motifs_signalement?: string[]
          nom_hotel?: string | null
        }
        Update: {
          commentaires_controle?: string[]
          fuseau?: string
          id?: boolean
          motifs_signalement?: string[]
          nom_hotel?: string | null
        }
        Relationships: []
      }
      signalements: {
        Row: {
          chambre_id: string
          cree_a: string
          detail: string | null
          id: string
          jour: string
          motifs: string[]
          personne_id: string
          photo_chemin: string | null
        }
        ComputedFields: never
        Insert: {
          chambre_id: string
          cree_a?: string
          detail?: string | null
          id?: string
          jour: string
          motifs?: string[]
          personne_id: string
          photo_chemin?: string | null
        }
        Update: {
          chambre_id?: string
          cree_a?: string
          detail?: string | null
          id?: string
          jour?: string
          motifs?: string[]
          personne_id?: string
          photo_chemin?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signalements_chambre_id_fkey"
            columns: ["chambre_id"]
            isOneToOne: false
            referencedRelation: "chambres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signalements_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
      tentatives_connexion: {
        Row: {
          appareil: string | null
          cree_a: string
          id: number
          ip: string | null
        }
        ComputedFields: never
        Insert: {
          appareil?: string | null
          cree_a?: string
          id?: never
          ip?: string | null
        }
        Update: {
          appareil?: string | null
          cree_a?: string
          id?: never
          ip?: string | null
        }
        Relationships: []
      }
      types_chambre: {
        Row: {
          id: string
          nom: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          nom: string
        }
        Update: {
          id?: string
          nom?: string
        }
        Relationships: []
      }
    }
    Views: {
      menages_ordonnes: {
        Row: {
          chambre_id: string | null
          client_present_a: string | null
          commentaire: string | null
          controle_a: string | null
          id: string | null
          jour: string | null
          note: number | null
          personne_id: string | null
          priorite: number | null
          rang: number | null
          reprise_a: string | null
          reprise_motif: string | null
          statut: Database["public"]["Enums"]["statut_menage"] | null
          termine_a: string | null
          type: Database["public"]["Enums"]["type_menage"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "menages_chambre_id_fkey"
            columns: ["chambre_id"]
            isOneToOne: false
            referencedRelation: "chambres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menages_personne_id_fkey"
            columns: ["personne_id"]
            isOneToOne: false
            referencedRelation: "personnes"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      ajouter_type: { Args: { p_nom: string }; Returns: string }
      annuler_preparation: { Args: { p_jour: string }; Returns: undefined }
      annuler_terminer: { Args: { p_menage: string }; Returns: undefined }
      aujourd_hui: { Args: Record<PropertyKey, never>; Returns: string }
      client_present: {
        Args: { p_menage: string; p_present: boolean }
        Returns: undefined
      }
      controler: {
        Args: { p_commentaire: string; p_menage: string; p_note: number }
        Returns: undefined
      }
      creer_chambres: {
        Args: {
          p_etage: number
          p_nombre: number
          p_premier: number
          p_type: string
        }
        Returns: number
      }
      deplacer_priorite: {
        Args: { p_menage: string; p_rang: number }
        Returns: undefined
      }
      envoyer_preparation: { Args: { p_jour: string }; Returns: number }
      historique: { Args: { p_jours?: number }; Returns: Json }
      abonner_push: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string }
        Returns: undefined
      }
      desabonner_push: { Args: { p_endpoint: string }; Returns: undefined }
      marquer_lues: { Args: { p_jusqu_a?: string }; Returns: number }
      push_a_envoyer: {
        Args: { p_jeton: string; p_notification: string }
        Returns: { auth: string; endpoint: string; p256dh: string; texte: string }[]
      }
      mes_notifications: {
        Args: { p_limite?: number }
        Returns: {
          chambre_id: string
          cree_a: string
          id: string
          lue: boolean
          texte: string
        }[]
      }
      modifier_chambre: {
        Args: { p_chambre: string; p_type: string }
        Returns: undefined
      }
      premier_compte: {
        Args: { p_empreinte: string; p_prenom: string }
        Returns: string
      }
      preparation_du_jour: {
        Args: { p_jour: string }
        Returns: {
          chambre_id: string
          choix: Database["public"]["Enums"]["choix_menage"]
          en_attente: boolean
          personne_id: string
        }[]
      }
      preparer: {
        Args: {
          p_chambre: string
          p_choix: Database["public"]["Enums"]["choix_menage"]
          p_jour: string
          p_personne: string
        }
        Returns: undefined
      }
      renvoyer: {
        Args: { p_menage: string; p_motif: string }
        Returns: undefined
      }
      retirer_chambre: { Args: { p_chambre: string }; Returns: undefined }
      signaler: {
        Args: {
          p_chambre: string
          p_detail: string
          p_motifs: string[]
          p_photo: string
        }
        Returns: string
      }
      supprimer_type: { Args: { p_type: string }; Returns: undefined }
      terminer: { Args: { p_menage: string }; Returns: undefined }
    }
    Enums: {
      choix_menage: "depart" | "recouche" | "rien"
      role_personne: "employe" | "controleuse" | "direction"
      statut_menage: "afaire" | "termine" | "controle"
      type_menage: "depart" | "recouche"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      choix_menage: ["depart", "recouche", "rien"],
      role_personne: ["employe", "controleuse", "direction"],
      statut_menage: ["afaire", "termine", "controle"],
      type_menage: ["depart", "recouche"],
    },
  },
} as const
