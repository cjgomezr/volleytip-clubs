import type { ClubMemberKey } from "../support/two-clubs-dataset";

/**
 * Las funciones de `public` que la base deja llamar sin la llave de servicio,
 * y por qué. Cualquier otra tiene que negarse: añadir una aquí es decidir que
 * un socio de cualquier club puede ejecutarla con los argumentos que quiera.
 */

export type ApiRole = "anon" | "authenticated";

/** Identificadores de un club con los que atacar una función. */
export type ClubIdentifiers = {
  readonly clubId: string;
  readonly playerId: string;
  readonly groupIds: readonly string[];
  readonly cycleId: string;
  readonly splitId: string;
};

export type CallableFunction = {
  readonly roles: readonly ApiRole[];
  readonly reason: string;
  /** Obligatorio si recibe algún identificador. */
  readonly identifiers?: {
    readonly argsFor: (
      ids: ClubIdentifiers,
    ) => Readonly<Record<string, unknown>>;
    /** A quién le contesta que sí con los identificadores de su club: sin eso,
     * un "no" al otro club no demostraría nada. */
    readonly grantedTo: ClubMemberKey;
  };
};

const TEXT_ONLY =
  "Transforma el texto que recibe y no lee ninguna tabla; la usan las búsquedas";

export const CALLABLE_FUNCTIONS: Readonly<Record<string, CallableFunction>> = {
  health_probe: {
    roles: ["anon"],
    reason: "La sonda de salud: devuelve true y no lee datos",
  },
  immutable_unaccent: { roles: ["anon", "authenticated"], reason: TEXT_ONLY },
  search_normalize: { roles: ["anon", "authenticated"], reason: TEXT_ONLY },
  search_like_pattern: { roles: ["anon", "authenticated"], reason: TEXT_ONLY },
  has_training_access: {
    roles: ["authenticated"],
    reason:
      "La llaman las políticas de entrenamiento; pregunta por quien llama",
    identifiers: {
      argsFor: ({ clubId }) => ({ target_club_id: clubId }),
      grantedTo: "player",
    },
  },
  is_training_planner: {
    roles: ["authenticated"],
    reason:
      "La llaman las políticas de entrenamiento; pregunta por quien llama",
    identifiers: {
      argsFor: ({ clubId }) => ({ target_club_id: clubId }),
      grantedTo: "coach",
    },
  },
  is_in_training_cycle_groups: {
    roles: ["authenticated"],
    reason: "La llama la política de los ciclos; pregunta por quien llama",
    identifiers: {
      argsFor: ({ cycleId }) => ({ target_cycle_id: cycleId }),
      grantedTo: "player",
    },
  },
  is_assigned_to_team_split: {
    roles: ["authenticated"],
    reason: "La llama la política de los equipos; pregunta por quien llama",
    identifiers: {
      argsFor: ({ splitId }) => ({ target_split_id: splitId }),
      grantedTo: "player",
    },
  },
  is_member_in_groups: {
    roles: ["authenticated"],
    reason:
      "La llaman las políticas de audiencia; lee con los permisos de quien llama",
    identifiers: {
      argsFor: ({ playerId, groupIds }) => ({
        target_user_id: playerId,
        group_ids: groupIds,
      }),
      grantedTo: "player",
    },
  },
};

/** Las que nadie puede llamar por la API porque PostgREST no las publica. Las
 * de los disparadores no hace falta nombrarlas: salen del esquema. */
export const UNPUBLISHED_FUNCTIONS: Readonly<Record<string, string>> = {
  run_nightly_cleanup: "Es un procedimiento: sólo lo llama pg_cron",
};
