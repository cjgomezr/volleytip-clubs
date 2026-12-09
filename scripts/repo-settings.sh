#!/usr/bin/env bash
# Deja el repositorio de GitHub como la fábrica lo necesita, y se puede correr
# las veces que haga falta: compara antes de escribir, así que una segunda
# corrida no cambia nada (issue #2, PRD v0 RF-1 y RF-10).
#
#   - Un ruleset sobre la rama por defecto que exige el check `checks` (el job
#     de .github/workflows/checks.yml, informado por GitHub Actions) e impide
#     el force-push y el borrado. Sólo el rol admin del repositorio lo salta.
#     No exige `visual-baselines` ni `migrations`: filtran por rutas, y un PR
#     que no las toque esperaría para siempre un check que nunca llega.
#   - Auto-merge activado (lo usa el camino de la etiqueta `auto-merge`),
#     borrado de la rama al fusionar y protección de push del escaneo de
#     secretos.
#
# Uso: bash scripts/repo-settings.sh
# El repositorio sale de GITHUB_REPOSITORY o, si no está, de `gh repo view`.
#
# Requires: gh (autenticado con rol admin en el repositorio), jq.

set -euo pipefail
# Sin esto, un fallo dentro de un $(...) anidado no corta el script y una
# lectura fallida de los rulesets se confundiría con "no hay ninguno".
shopt -s inherit_errexit

readonly RULESET_NAME="main protegido"
# ID de la app de GitHub Actions: atar el check a ella impide que otra app
# informe un `checks` verde en su nombre.
readonly GITHUB_ACTIONS_APP_ID=15368
# Rol "Admin" del repositorio cuando actor_type es RepositoryRole. La
# documentación REST no publica la tabla. Pendiente de comprobar contra el
# repositorio real con GraphQL (bypassActors.repositoryRoleName), ver issue #2.
readonly REPOSITORY_ADMIN_ROLE_ID=5

fail() {
  echo "repo-settings.sh: $*" >&2
  exit 1
}

# Llama a `gh api` y escribe la respuesta en stdout. Si falla, reenvía a stderr
# el cuerpo con el error de GitHub (gh ya imprime allí su línea "HTTP nnn") y
# dice qué paso no se pudo hacer.
github_api() {
  local step="$1"
  shift
  local response
  if ! response=$(gh api "$@"); then
    echo "$response" >&2
    fail "no pude $step"
  fi
  printf '%s' "$response"
}

desired_ruleset() {
  jq -n \
    --arg name "$RULESET_NAME" \
    --argjson actionsAppId "$GITHUB_ACTIONS_APP_ID" \
    --argjson adminRoleId "$REPOSITORY_ADMIN_ROLE_ID" \
    '{
      name: $name,
      target: "branch",
      enforcement: "active",
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
      bypass_actors: [
        { actor_id: $adminRoleId, actor_type: "RepositoryRole", bypass_mode: "always" }
      ],
      rules: [
        { type: "deletion" },
        { type: "non_fast_forward" },
        {
          type: "required_status_checks",
          parameters: {
            strict_required_status_checks_policy: false,
            do_not_enforce_on_create: false,
            required_status_checks: [ { context: "checks", integration_id: $actionsAppId } ]
          }
        }
      ]
    }'
}

# Reduce un ruleset a lo que este script decide, en un orden fijo. GitHub
# devuelve además id, enlaces, fechas y los parámetros en otro orden; nada de
# eso cuenta como diferencia.
normalize_ruleset() {
  jq -cS '{
    name, target, enforcement,
    conditions: {
      ref_name: {
        include: (.conditions.ref_name.include // [] | sort),
        exclude: (.conditions.ref_name.exclude // [] | sort)
      }
    },
    bypass_actors: ([.bypass_actors[]? | { actor_id, actor_type, bypass_mode }]
      | sort_by(.actor_type, .actor_id)),
    rules: ([.rules[]? | { type } + (
      if .type == "required_status_checks" then {
        parameters: {
          strict_required_status_checks_policy: (.parameters.strict_required_status_checks_policy // false),
          do_not_enforce_on_create: (.parameters.do_not_enforce_on_create // false),
          required_status_checks: ([(.parameters.required_status_checks // [])[]
            | { context, integration_id }] | sort_by(.context))
        }
      } else {} end
    )] | sort_by(.type))
  }'
}

require_admin_access() {
  local repo_info="$1"
  echo "$repo_info" | jq -e '.permissions.admin == true' >/dev/null || fail \
    "falta permiso de administración sobre $REPO. Hace falta rol admin en el repositorio y, con un token fine-grained, el permiso 'Administration: Read and write'. No se aplicó nada."
}

apply_repository_settings() {
  local repo_info="$1"
  if echo "$repo_info" | jq -e '
      .allow_auto_merge == true
      and .delete_branch_on_merge == true
      and .security_and_analysis.secret_scanning_push_protection.status == "enabled"
    ' >/dev/null; then
    echo "✓ ajustes del repositorio sin cambios"
    return
  fi

  github_api "activar auto-merge, borrado de rama y protección de push en $REPO" \
    -X PATCH "repos/$REPO" --input - >/dev/null <<'JSON'
{
  "allow_auto_merge": true,
  "delete_branch_on_merge": true,
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
  echo "✓ ajustes del repositorio actualizados: auto-merge, borrado de rama al fusionar, protección de push"
}

find_ruleset_id() {
  local rulesets
  rulesets=$(github_api "listar los rulesets de $REPO" "repos/$REPO/rulesets?per_page=100")
  echo "$rulesets" | jq -r --arg name "$RULESET_NAME" \
    '[.[] | select(.name == $name and .source_type == "Repository")][0].id // empty'
}

apply_ruleset() {
  local desired ruleset_id current current_shape desired_shape
  desired=$(desired_ruleset)
  ruleset_id=$(find_ruleset_id)

  if [ -z "$ruleset_id" ]; then
    github_api "crear el ruleset '$RULESET_NAME'" \
      -X POST "repos/$REPO/rulesets" --input - >/dev/null <<<"$desired"
    echo "✓ ruleset '$RULESET_NAME' creado"
    return
  fi

  current=$(github_api "leer el ruleset '$RULESET_NAME'" "repos/$REPO/rulesets/$ruleset_id")
  # Normalizadas aparte y no dentro del `[ ]`: así un fallo de jq corta el
  # script en vez de pasar por "son distintos".
  current_shape=$(normalize_ruleset <<<"$current")
  desired_shape=$(normalize_ruleset <<<"$desired")
  if [ "$current_shape" = "$desired_shape" ]; then
    echo "✓ ruleset '$RULESET_NAME' sin cambios"
    return
  fi

  github_api "actualizar el ruleset '$RULESET_NAME' (id $ruleset_id)" \
    -X PUT "repos/$REPO/rulesets/$ruleset_id" --input - >/dev/null <<<"$desired"
  echo "✓ ruleset '$RULESET_NAME' actualizado (id $ruleset_id)"
}

gh auth status >/dev/null 2>&1 ||
  fail "gh no está autenticado. Corre 'gh auth login' con una cuenta admin del repositorio. No se aplicó nada."

REPO="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}" ||
  fail "no pude averiguar el repositorio. Córrelo dentro del clon o define GITHUB_REPOSITORY=dueño/repo."
readonly REPO

REPO_INFO=$(github_api "leer $REPO" "repos/$REPO")
require_admin_access "$REPO_INFO"
apply_repository_settings "$REPO_INFO"
apply_ruleset
