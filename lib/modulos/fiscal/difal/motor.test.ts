import { describe, expect, it } from "vitest";
import { calcularDifal, type EntradaDifal } from "./motor";

// Exemplo de referência: docs/fase-0-pendencias-e-decisoes.md §1.2 (V = R$ 100.000,00; inter 12%; interna 19%; FCP 2%).
const base: Omit<EntradaDifal, "metodo"> = { valorCentavos: 10_000_000, aliquotaInterestadual: 12, aliquotaInterna: 19, fcp: 2 };

describe("motor de DIFAL: exemplo de referência", () => {
  it("M1 única simples", () => {
    expect(calcularDifal({ ...base, metodo: "M1" })).toMatchObject({
      icmsOrigemCentavos: 1_200_000, difalCentavos: 700_000, fcpCentavos: 200_000, icmsOrigemRecalculado: false,
    });
  });

  it("M2 única por dentro recalcula o ICMS próprio", () => {
    expect(calcularDifal({ ...base, metodo: "M2" })).toMatchObject({
      baseOrigemCentavos: 10_864_198, icmsOrigemCentavos: 1_303_704, difalCentavos: 760_494, fcpCentavos: 217_284,
      icmsOrigemRecalculado: true,
    });
  });

  it("M3 dupla, FCP fora do divisor (8.641,975 arredonda para cima)", () => {
    expect(calcularDifal({ ...base, metodo: "M3", fcpNoDivisor: false })).toMatchObject({
      icmsOrigemCentavos: 1_200_000, baseDestinoCentavos: 10_864_198, difalCentavos: 864_198, fcpCentavos: 217_284,
      icmsOrigemRecalculado: false,
    });
  });

  it("M3 dupla, FCP no divisor", () => {
    expect(calcularDifal({ ...base, metodo: "M3", fcpNoDivisor: true })).toMatchObject({
      icmsOrigemCentavos: 1_200_000, difalCentavos: 916_456, fcpCentavos: 222_785,
    });
  });

  it("M2 e M3 têm a mesma carga total, com repartição diferente", () => {
    const m2 = calcularDifal({ ...base, metodo: "M2" }), m3 = calcularDifal({ ...base, metodo: "M3", fcpNoDivisor: false });
    expect(m2.icmsOrigemCentavos + m2.difalCentavos).toBe(2_064_198);
    expect(m3.icmsOrigemCentavos + m3.difalCentavos).toBe(2_064_198);
    expect(m2.difalCentavos).not.toBe(m3.difalCentavos);
  });
});

describe("motor de DIFAL: proteções", () => {
  it("M2 nunca é aplicado sobre NF já emitida", () => {
    expect(() => calcularDifal({ ...base, metodo: "M2", nfJaEmitida: true })).toThrow(/já emitida/);
  });
  it("FCP no divisor só em M3, e no M3 é obrigatório (nunca supõe false)", () => {
    expect(() => calcularDifal({ ...base, metodo: "M1", fcpNoDivisor: true })).toThrow(/M3/);
    expect(() => calcularDifal({ ...base, metodo: "M2", fcpNoDivisor: false })).toThrow(/M3/);
    expect(() => calcularDifal({ ...base, metodo: "M3" })).toThrow(/fcp_no_divisor/);
  });
  it("recusa entradas inválidas", () => {
    expect(() => calcularDifal({ ...base, metodo: "M1", valorCentavos: 0 })).toThrow();
    expect(() => calcularDifal({ ...base, metodo: "M1", valorCentavos: 10.5 })).toThrow();
    expect(() => calcularDifal({ ...base, metodo: "M1", aliquotaInterna: 10 })).toThrow(/menor/);
    expect(() => calcularDifal({ ...base, metodo: "M1", aliquotaInterna: 19.12345 })).toThrow(/4 casas/);
    expect(() => calcularDifal({ ...base, metodo: "X" as never })).toThrow(/desconhecido/);
  });
  it("sem FCP, o FCP é zero em todos os métodos", () => {
    for (const metodo of ["M1", "M2", "M3"] as const) expect(calcularDifal({ ...base, fcp: 0, metodo, fcpNoDivisor: metodo === "M3" ? false : undefined }).fcpCentavos).toBe(0);
  });
  it("interna igual à interestadual: DIFAL zero", () => {
    expect(calcularDifal({ ...base, aliquotaInterna: 12, fcp: 0, metodo: "M3", fcpNoDivisor: false }).difalCentavos).toBe(0);
  });
});
