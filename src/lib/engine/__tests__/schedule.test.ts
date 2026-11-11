import { describe, expect, it } from "vitest";
import { durationFromApu, scheduleProject, ScheduleError, sequentialLinks, workingDates } from "../schedule";
import { earnedValueSeries } from "@/lib/operations/earned-value";

const MASK = "0000001"; // Lun–Sáb

describe("Cronograma (CPM sobre días hábiles)", () => {
  it("duración = metrado / (rendimiento × cuadrillas), redondeada hacia arriba", () => {
    expect(durationFromApu(250, 100)).toBe(3);
    expect(durationFromApu(250, 100, 2)).toBe(2);
    expect(durationFromApu(2, 1)).toBe(2);
    expect(durationFromApu(0.5, 1)).toBe(1);
    // Partida a precio directo (sin rendimiento): duración manual
    expect(durationFromApu(10, null, 1, 4)).toBe(4);
  });

  it("encadena fin-inicio y respeta domingos y feriados", () => {
    const tasks = [
      { id: "A", durationDays: 3 },
      { id: "B", durationDays: 2 },
    ];
    const links = sequentialLinks(tasks);
    const r = scheduleProject({ tasks: tasks.map((t) => ({ ...t, predecessors: links.get(t.id)! })), start: "2026-11-16", weekendMask: MASK });
    expect(r.tasks.map((t) => [t.id, t.start, t.end])).toEqual([
      ["A", "2026-11-16", "2026-11-18"],
      ["B", "2026-11-19", "2026-11-20"],
    ]);
    expect(r.workingDays).toBe(5);
    expect(r.tasks.every((t) => t.critical)).toBe(true);

    // Inmaculada Concepción (8/12) y Batalla de Ayacucho (9/12) no son laborables
    const h = scheduleProject({ tasks: [{ id: "A", durationDays: 3, predecessors: [] }], start: "2026-12-07", weekendMask: MASK, holidays: ["2026-12-08", "2026-12-09"] });
    expect([h.start, h.end]).toEqual(["2026-12-07", "2026-12-11"]);
    // Un inicio en domingo pasa al lunes
    expect(workingDates("2026-11-22", 2, MASK)).toEqual(["2026-11-23", "2026-11-24"]);
  });

  it("calcula holguras y ruta crítica con tareas en paralelo y vínculos SS", () => {
    const r = scheduleProject({
      tasks: [
        { id: "A", durationDays: 3, predecessors: [] },
        { id: "B", durationDays: 1, predecessors: [] },
        { id: "C", durationDays: 2, predecessors: [{ predecessorId: "A" }, { predecessorId: "B" }] },
        { id: "D", durationDays: 2, predecessors: [{ predecessorId: "A", type: "SS", lagDays: 1 }] },
      ],
      start: "2026-11-16",
      weekendMask: MASK,
    });
    const t = Object.fromEntries(r.tasks.map((x) => [x.id, x]));
    expect(t.B!.totalFloat).toBe(2);
    expect(t.A!.critical && t.C!.critical).toBe(true);
    expect(t.D!.start).toBe("2026-11-17");
    expect(t.D!.critical).toBe(false);
    expect(r.end).toBe("2026-11-20");
  });

  it("rechaza ciclos y duraciones inválidas", () => {
    expect(() =>
      scheduleProject({
        tasks: [
          { id: "A", durationDays: 1, predecessors: [{ predecessorId: "B" }] },
          { id: "B", durationDays: 1, predecessors: [{ predecessorId: "A" }] },
        ],
        start: "2026-11-16",
      }),
    ).toThrow(ScheduleError);
    expect(() => scheduleProject({ tasks: [{ id: "A", durationDays: 0, predecessors: [] }], start: "2026-11-16" })).toThrow(/duración/);
  });
});

describe("Curva S y valor ganado", () => {
  const baseline = [
    { id: "A", start: "2026-11-16", end: "2026-11-18", cost: 300, qty: 30 },
    { id: "B", start: "2026-11-19", end: "2026-11-20", cost: 200, qty: 2 },
  ];

  it("PV distribuido por días hábiles; EV y AC solo hasta la fecha de corte", () => {
    const s = earnedValueSeries({
      baseline,
      progress: [{ taskId: "A", date: "2026-11-17", qty: 20 }],
      costs: [{ date: "2026-11-17", amount: 250 }],
      cutoff: "2026-11-18",
      weekendMask: MASK,
    });
    const at = (date: string) => s.points.find((p) => p.date === date)!;
    expect(s.points[0]).toMatchObject({ date: "2026-11-15", pv: 0, ev: 0 });
    expect(at("2026-11-17").pv).toBe(200);
    expect(at("2026-11-17").ev).toBe(200);
    expect(at("2026-11-20")).toMatchObject({ pv: 500, ev: null, ac: null });
    expect(s.indicators).toMatchObject({ bac: 500, pv: 300, ev: 200, ac: 250, sv: -100, cv: -50, cpi: 0.8, eac: 625, vac: -125 });
    expect(s.indicators.spi).toBeCloseTo(0.6667, 4);
  });

  it("el EV de una partida no supera su presupuesto", () => {
    const s = earnedValueSeries({ baseline, progress: [{ taskId: "B", date: "2026-11-19", qty: 5 }], costs: [], cutoff: "2026-11-20", weekendMask: MASK });
    expect(s.indicators.ev).toBe(200);
    expect(s.indicators.cpi).toBeNull();
  });
});
