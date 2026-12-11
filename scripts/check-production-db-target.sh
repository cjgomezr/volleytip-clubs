#!/usr/bin/env bash
# Comprueba que la cadena de conexión de DATABASE_URL apunta a
# volleytip-clubs-prod antes de que el workflow `migraciones en producción`
# aplique nada (RF-4 del PRD de V0, #5).
#
# Sin esto, un SUPABASE_PRODUCTION_DB_URL con la cadena de
# volleytip-clubs-dev aplicaría las migraciones al proyecto equivocado y el
# workflow saldría en verde.
#
# Usage:
#   DATABASE_URL=postgresql://... scripts/check-production-db-target.sh
#
# Lee la cadena de DATABASE_URL, nunca de un argumento, y nunca la imprime ni
# imprime ninguna parte de su contraseña. El ref del proyecto sí puede salir:
# es público, viaja en el host de cada petición del navegador.
#
# Supabase entrega dos formas de cadena y las dos llevan el ref:
#   pooler:  postgresql://postgres.<ref>:<clave>@<región>.pooler.supabase.com:5432/postgres
#   directa: postgresql://postgres:<clave>@db.<ref>.supabase.co:5432/postgres

set -euo pipefail

# Mismo valor que PRODUCTION_SUPABASE_PROJECT_REF en
# src/lib/supabase/environment-guard.ts; un test falla si se separan.
PRODUCTION_PROJECT_REF="zgnniwdivhhlepytzsms"
PRODUCTION_PROJECT_NAME="volleytip-clubs-prod"
SECRET_NAME="SUPABASE_PRODUCTION_DB_URL"

fail() {
  echo "::error::$1"
  exit 1
}

# Usuario, contraseña opcional, un solo host, puerto, base y query, leídos
# como los lee libpq: las credenciales acaban en la primera `@` (una `@` en
# la contraseña va como %40). Una lista de hosts separada por comas no encaja
# a propósito: psql probaría cada uno y sólo se habría comprobado el primero.
# El host sólo admite caracteres de nombre DNS: libpq decodifica los
# porcentajes, así que un `%2C` sería una coma y abriría esa misma lista.
URL_PATTERN='^postgres(ql)?://([^:@/]+)(:[^@/]*)?@([a-z0-9.-]+)(:[0-9]+)?(/[^?]*)?(\?.*)?$'
# La query se admite sólo con claves que no cambian a dónde conecta psql.
# Es una lista de permitidas y no de prohibidas porque libpq deja que la query
# reemplace el host o el usuario (que en el pooler lleva el ref), y decodifica
# también las claves: `h%6Fst=` es `host=`. Una contraseña con `/` sin
# codificar o un host IPv6 tampoco encajan; se rechazan, del lado seguro.
# `sslmode` sólo con los valores que exigen cifrado: con otro, la contraseña
# de producción podría viajar en claro.
SAFE_QUERY_KEY='(sslmode=(require|verify-ca|verify-full)|(application_name|connect_timeout)=[^&]*)'
SAFE_QUERY_PATTERN="^(\\?${SAFE_QUERY_KEY}(&${SAFE_QUERY_KEY})*)?$"
POOLER_USER_PATTERN='^postgres\.([a-z0-9]+)$'
POOLER_HOST_PATTERN='^[a-z0-9-]+\.pooler\.supabase\.com$'
DIRECT_HOST_PATTERN='^db\.([a-z0-9]+)\.supabase\.co$'

# Imprime el ref del proyecto de Supabase al que apuntan el usuario y el host,
# o nada si no tienen ninguna de las dos formas.
project_ref_of() {
  local user="$1" host="$2"
  if [[ "$host" =~ $DIRECT_HOST_PATTERN ]]; then
    echo "${BASH_REMATCH[1]}"
  elif [[ "$host" =~ $POOLER_HOST_PATTERN && "$user" =~ $POOLER_USER_PATTERN ]]; then
    echo "${BASH_REMATCH[1]}"
  fi
}

main() {
  local database_url="${DATABASE_URL:-}"
  if [ -z "$database_url" ]; then
    fail "DATABASE_URL está vacía: falta el secreto $SECRET_NAME en Settings > Environments > Production, con la cadena de conexión de $PRODUCTION_PROJECT_NAME."
  fi
  if ! [[ "$database_url" =~ $URL_PATTERN ]]; then
    fail "el secreto $SECRET_NAME no es una cadena de conexión de Postgres con un solo host (postgresql://usuario:clave@host:puerto/base). Pon la de $PRODUCTION_PROJECT_NAME: dashboard de Supabase > Connect > Session pooler."
  fi

  local user="${BASH_REMATCH[2]}" host="${BASH_REMATCH[4]}" query="${BASH_REMATCH[7]}"
  if ! [[ "$query" =~ $SAFE_QUERY_PATTERN ]]; then
    fail "el secreto $SECRET_NAME lleva en la query parámetros que pueden cambiar a dónde conecta psql (sólo se admiten application_name, connect_timeout y un sslmode que exija cifrado). Pon la cadena de $PRODUCTION_PROJECT_NAME tal como la da Supabase."
  fi
  local ref
  ref="$(project_ref_of "$user" "$host")"
  if [ -z "$ref" ]; then
    fail "el secreto $SECRET_NAME no apunta a $PRODUCTION_PROJECT_NAME ($PRODUCTION_PROJECT_REF): no es una cadena de un proyecto de Supabase. No se ha aplicado ninguna migración."
  fi
  if [ "$ref" != "$PRODUCTION_PROJECT_REF" ]; then
    fail "el secreto $SECRET_NAME no apunta a $PRODUCTION_PROJECT_NAME ($PRODUCTION_PROJECT_REF) sino al proyecto $ref. No se ha aplicado ninguna migración."
  fi

  echo "El secreto $SECRET_NAME apunta a $PRODUCTION_PROJECT_NAME ($PRODUCTION_PROJECT_REF)."
}

main "$@"
