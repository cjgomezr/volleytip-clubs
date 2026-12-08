/**
 * Cuántos workers abre `npm test`.
 *
 * Por defecto Vitest abre uno menos que los núcleos de la máquina, sin mirar
 * la memoria. Cada worker de esta suite monta su propio jsdom, así que en un
 * portátil de 8 núcleos y 8 GB los siete workers se quedaban sin memoria: la
 * suite tardaba más de 12 minutos y los tests que lanzan scripts de shell o
 * esperan a la pantalla agotaban su plazo sin estar rotos. Con cuatro workers
 * la misma máquina la pasa entera, y más rápido.
 *
 * Por eso manda el menor de los límites: los núcleos, como hasta ahora, y la
 * memoria. En el runner de CI (4 núcleos, 16 GB) sigue saliendo 3, lo mismo
 * que antes.
 *
 * La memoria que cuenta es la libre, no sólo la total (#23): un PC de 16
 * núcleos y 16 GB con 6 GB libres abría siete workers, unos 14 GB, y el
 * sistema mató a la fábrica a mitad de un ticket. Con la libre abre tres.
 */

/** La memoria que se reserva por worker. Sale de una sola medición, la del
 * portátil de 8 GB: con cuatro workers pasó y con siete no. Si alguien la
 * cambia, que mida de nuevo. */
export const MEMORY_PER_WORKER_BYTES = 2 * 1024 ** 3;

const MINIMUM_WORKERS = 1;

/** El nombre de la variable que pone un tope a mano. Sirve cuando el cálculo
 * se queda largo: varias corridas a la vez en la misma máquina (el worker de
 * la fábrica y el Stop hook) leen cada una la misma memoria libre. */
export const TEST_MAX_WORKERS_ENV = "TEST_MAX_WORKERS";

const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/;

export type MachineResources = {
  readonly cpuCount: number;
  readonly totalMemoryBytes: number;
  /** La memoria que nadie está usando ahora mismo. Sin ella se supone que
   * toda la de la máquina está libre, que es el cálculo de antes del #23. */
  readonly freeMemoryBytes?: number;
  /** El tope de `TEST_MAX_WORKERS`, ya validado por `readWorkerCap`. */
  readonly workerCap?: number;
};

export type WorkerLimit = "cpu" | "total-memory" | "free-memory" | "manual-cap";

export type WorkerPlan = {
  readonly workers: number;
  readonly limitedBy: WorkerLimit;
};

type Environment = Readonly<Record<string, string | undefined>>;

const LIMIT_NAMES: Readonly<Record<WorkerLimit, string>> = {
  cpu: "núcleos",
  "total-memory": "memoria total",
  "free-memory": "memoria libre",
  "manual-cap": TEST_MAX_WORKERS_ENV,
};

function countWorkersThatFit(memoryBytes: number): number {
  return Math.floor(memoryBytes / MEMORY_PER_WORKER_BYTES);
}

/** Los límites en orden de precedencia: ante un empate manda el primero, así
 * que la memoria libre sólo figura como límite cuando de verdad aprieta más
 * que la total, y el tope sólo cuando baja el cálculo. */
function listWorkerLimits(resources: MachineResources): WorkerPlan[] {
  const { cpuCount, totalMemoryBytes, freeMemoryBytes, workerCap } = resources;
  const limits: WorkerPlan[] = [
    { limitedBy: "cpu", workers: cpuCount - 1 },
    {
      limitedBy: "total-memory",
      workers: countWorkersThatFit(totalMemoryBytes),
    },
  ];
  if (freeMemoryBytes !== undefined) {
    limits.push({
      limitedBy: "free-memory",
      workers: countWorkersThatFit(freeMemoryBytes),
    });
  }
  if (workerCap !== undefined) {
    limits.push({ limitedBy: "manual-cap", workers: workerCap });
  }
  return limits;
}

/** Cuántos workers abrir y cuál de los límites lo decidió. Nunca baja de uno:
 * con la memoria agotada la suite corre lenta, pero corre. */
export function planWorkers(resources: MachineResources): WorkerPlan {
  const tightest = listWorkerLimits(resources).reduce((current, candidate) =>
    candidate.workers < current.workers ? candidate : current,
  );
  return {
    limitedBy: tightest.limitedBy,
    workers: Math.max(MINIMUM_WORKERS, tightest.workers),
  };
}

export function selectMaxWorkers(resources: MachineResources): number {
  return planWorkers(resources).workers;
}

/** El tope de `TEST_MAX_WORKERS`, o `undefined` si nadie lo puso. Un valor
 * que no es un entero positivo lanza en vez de ignorarse: quien lo escribió
 * quería limitar la corrida, y correrla sin límite es justo lo que no pidió. */
export function readWorkerCap(env: Environment): number | undefined {
  const rawCap = env[TEST_MAX_WORKERS_ENV];
  if (rawCap === undefined) {
    return undefined;
  }
  if (!POSITIVE_INTEGER_PATTERN.test(rawCap)) {
    throw new Error(
      `${TEST_MAX_WORKERS_ENV} debe ser un entero positivo y llegó ${JSON.stringify(rawCap)}.`,
    );
  }
  return Number(rawCap);
}

/** La línea que `npm test` imprime al arrancar. */
export function describeWorkerPlan({ workers, limitedBy }: WorkerPlan): string {
  const noun = workers === 1 ? "proceso" : "procesos";
  return `npm test abre ${workers} ${noun} (límite: ${LIMIT_NAMES[limitedBy]}).`;
}
