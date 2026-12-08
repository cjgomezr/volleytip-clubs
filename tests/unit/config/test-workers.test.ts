import { describe, expect, it } from "vitest";
import {
  describeWorkerPlan,
  MEMORY_PER_WORKER_BYTES,
  planWorkers,
  readWorkerCap,
  selectMaxWorkers,
} from "../../support/test-workers.mts";

const GIGABYTE = 1024 ** 3;

describe("cuántos workers abre Vitest", () => {
  it("abre uno por cada 2 GB en una máquina de 8 núcleos y 8 GB", () => {
    const workers = selectMaxWorkers({
      cpuCount: 8,
      totalMemoryBytes: 8 * GIGABYTE,
    });

    expect(workers).toBe(4);
  });

  it("no pasa de un núcleo menos que la máquina cuando sobra memoria", () => {
    const workers = selectMaxWorkers({
      cpuCount: 4,
      totalMemoryBytes: 16 * GIGABYTE,
    });

    expect(workers).toBe(3);
  });

  it("abre al menos uno aunque la memoria no llegue a un worker", () => {
    const workers = selectMaxWorkers({
      cpuCount: 8,
      totalMemoryBytes: GIGABYTE,
    });

    expect(workers).toBe(1);
  });

  it("abre uno en una máquina de un solo núcleo", () => {
    const workers = selectMaxWorkers({
      cpuCount: 1,
      totalMemoryBytes: 16 * GIGABYTE,
    });

    expect(workers).toBe(1);
  });

  it("cuenta solo los tramos completos de memoria", () => {
    const workers = selectMaxWorkers({
      cpuCount: 16,
      totalMemoryBytes: 5 * MEMORY_PER_WORKER_BYTES - 1,
    });

    expect(workers).toBe(4);
  });
});

const DEVELOPER_PC = { cpuCount: 16, totalMemoryBytes: 16 * GIGABYTE };
const CI_RUNNER = { cpuCount: 4, totalMemoryBytes: 16 * GIGABYTE };

describe("selectMaxWorkers · memoria libre", () => {
  it("abre los que caben en la memoria libre, no en la total", () => {
    const workers = selectMaxWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 6 * GIGABYTE,
    });

    expect(workers).toBe(3);
  });

  it("abre siete cuando hay 15 GB libres de 16", () => {
    const workers = selectMaxWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 15 * GIGABYTE,
    });

    expect(workers).toBe(7);
  });

  it("abre uno cuando queda menos memoria libre que la de un worker", () => {
    const workers = selectMaxWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: MEMORY_PER_WORKER_BYTES - 1,
    });

    expect(workers).toBe(1);
  });

  it("abre uno cuando no queda memoria libre", () => {
    const workers = selectMaxWorkers({ ...DEVELOPER_PC, freeMemoryBytes: 0 });

    expect(workers).toBe(1);
  });

  it("sigue abriendo tres en el runner de CI, con casi toda la memoria libre", () => {
    const workers = selectMaxWorkers({
      ...CI_RUNNER,
      freeMemoryBytes: 14 * GIGABYTE,
    });

    expect(workers).toBe(3);
  });
});

describe("selectMaxWorkers · TEST_MAX_WORKERS", () => {
  it("manda el tope cuando es menor que el cálculo", () => {
    const workers = selectMaxWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 15 * GIGABYTE,
      workerCap: 2,
    });

    expect(workers).toBe(2);
  });

  it("no sube el cálculo cuando el tope es mayor", () => {
    const workers = selectMaxWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 6 * GIGABYTE,
      workerCap: 12,
    });

    expect(workers).toBe(3);
  });
});

describe("readWorkerCap", () => {
  it("no pone tope cuando la variable no está definida", () => {
    expect(readWorkerCap({})).toBeUndefined();
  });

  it("lee un entero positivo", () => {
    expect(readWorkerCap({ TEST_MAX_WORKERS: "2" })).toBe(2);
  });

  it("lee un entero de varias cifras", () => {
    expect(readWorkerCap({ TEST_MAX_WORKERS: "12" })).toBe(12);
  });

  it.each(["0", "-1", "abc", "", "1.5", "2 ", "1d", "02"])(
    "rechaza %j nombrando la variable y el valor recibido",
    (value) => {
      expect(() => readWorkerCap({ TEST_MAX_WORKERS: value })).toThrow(
        `TEST_MAX_WORKERS debe ser un entero positivo y llegó ${JSON.stringify(value)}`,
      );
    },
  );
});

describe("la línea que anuncia los workers", () => {
  it("nombra los núcleos cuando son el límite", () => {
    const plan = planWorkers({ ...CI_RUNNER, freeMemoryBytes: 14 * GIGABYTE });

    expect(describeWorkerPlan(plan)).toBe(
      "npm test abre 3 procesos (límite: núcleos).",
    );
  });

  it("nombra la memoria libre cuando es el límite", () => {
    const plan = planWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 6 * GIGABYTE,
    });

    expect(describeWorkerPlan(plan)).toBe(
      "npm test abre 3 procesos (límite: memoria libre).",
    );
  });

  it("nombra la memoria total cuando es el límite", () => {
    const plan = planWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 16 * GIGABYTE,
    });

    expect(describeWorkerPlan(plan)).toBe(
      "npm test abre 8 procesos (límite: memoria total).",
    );
  });

  it("nombra TEST_MAX_WORKERS cuando el tope es el límite", () => {
    const plan = planWorkers({
      ...DEVELOPER_PC,
      freeMemoryBytes: 15 * GIGABYTE,
      workerCap: 2,
    });

    expect(describeWorkerPlan(plan)).toBe(
      "npm test abre 2 procesos (límite: TEST_MAX_WORKERS).",
    );
  });

  it("dice proceso en singular cuando abre uno", () => {
    const plan = planWorkers({ ...DEVELOPER_PC, freeMemoryBytes: 0 });

    expect(describeWorkerPlan(plan)).toBe(
      "npm test abre 1 proceso (límite: memoria libre).",
    );
  });
});
