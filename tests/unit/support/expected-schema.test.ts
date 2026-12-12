import { describe, expect, it } from "vitest";
import {
  parseExpectedSchema,
  tablesWithoutCase,
} from "../../support/expected-schema";

const SCHEMA = [
  "columna groups.club_id tipo=uuid null=NO default=-",
  "columna groups.id tipo=uuid null=NO default=gen_random_uuid()",
  "columna stripe_events.id tipo=text null=NO default=-",
  "funcion health_probe()",
  "funcion purge(p_since timestamp with time zone, p_ids uuid[])",
  "funcion sync_groups()",
  "policy groups.groups_select_own cmd=SELECT roles={authenticated} using=true check=-",
  "restriccion groups.groups_club_id_fkey FOREIGN KEY (club_id) REFERENCES clubs(id)",
  "restriccion groups.groups_pkey PRIMARY KEY (club_id, id)",
  "restriccion stripe_events.stripe_events_pkey PRIMARY KEY (id)",
  "tabla groups rls=t",
  "tabla stripe_events rls=t",
  "trigger sync_groups CREATE TRIGGER sync_groups AFTER INSERT ON public.groups FOR EACH ROW EXECUTE FUNCTION sync_groups()",
].join("\r\n");

describe("el esquema esperado", () => {
  it("da de cada tabla sus columnas, su clave y si tiene políticas", () => {
    expect(parseExpectedSchema(SCHEMA).tables).toEqual([
      {
        name: "groups",
        columns: ["club_id", "id"],
        primaryKey: ["club_id", "id"],
        hasPolicies: true,
      },
      {
        name: "stripe_events",
        columns: ["id"],
        primaryKey: ["id"],
        hasPolicies: false,
      },
    ]);
  });

  it("da de cada función sus argumentos y si es de un disparador", () => {
    expect(parseExpectedSchema(SCHEMA).functions).toEqual([
      { name: "health_probe", args: [], isTrigger: false },
      {
        name: "purge",
        args: [
          { name: "p_since", type: "timestamp with time zone" },
          { name: "p_ids", type: "uuid[]" },
        ],
        isTrigger: false,
      },
      { name: "sync_groups", args: [], isTrigger: true },
    ]);
  });

  it("falla si una tabla no tiene clave primaria", () => {
    expect(() => parseExpectedSchema("tabla huerfana rls=t")).toThrow(
      /huerfana/,
    );
  });
});

describe("las tablas sin caso", () => {
  const { tables } = parseExpectedSchema(SCHEMA);

  it("nombra la que no lleva club_id ni tiene un caso propio", () => {
    expect(tablesWithoutCase(tables, [])).toEqual(["stripe_events"]);
  });

  it("no nombra ninguna si cada una tiene el suyo", () => {
    expect(tablesWithoutCase(tables, ["stripe_events"])).toEqual([]);
  });
});
