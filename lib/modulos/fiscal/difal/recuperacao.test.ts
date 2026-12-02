import { describe, expect, it } from "vitest";
import { competencias, estadoPelasFontes, motivoRecusa, type Contexto, type Fonte } from "./recuperacao";

const fontes = (...f: Fonte[]) => new Set<Fonte>(f);
const completo = fontes("xml_nfe", "efd_contribuicoes", "darf");
const ctx = (x: Partial<Contexto> = {}): Contexto => ({ fontes: completo, papel: "analista", transitoEmJulgado: false, alcanceDefinido: false, ...x });

describe("competências da recuperação", () => {
  it("03/2021 a 08/2026 = 66 competências", () => {
    const c = competencias();
    expect(c).toHaveLength(66);
    expect([c[0], c[9], c[10], c[65]]).toEqual(["2021-03-01", "2021-12-01", "2022-01-01", "2026-08-01"]);
  });
  it("estado automático pelos documentos", () => {
    expect(estadoPelasFontes(fontes())).toBe("sem_documentos");
    expect(estadoPelasFontes(fontes("gnre"))).toBe("pendente");
    expect(estadoPelasFontes(fontes("efd_icms_ipi", "efd_contribuicoes"))).toBe("pendente");
    expect(estadoPelasFontes(fontes("efd_icms_ipi", "efd_contribuicoes", "darf"))).toBe("em_conciliacao");
  });
});

describe("transições manuais", () => {
  it("apurar exige alcance definido pelo jurídico", () => {
    expect(motivoRecusa("em_conciliacao", "apurado", ctx())).toMatch(/J-2/);
    expect(motivoRecusa("em_conciliacao", "apurado", ctx({ alcanceDefinido: true }))).toBeNull();
  });
  it("faltando documento não avança", () => {
    expect(motivoRecusa("em_conciliacao", "apurado", ctx({ fontes: fontes("xml_nfe"), alcanceDefinido: true }))).toMatch(/Faltam/);
  });
  it("validações por papel e liquidação só com trânsito", () => {
    expect(motivoRecusa("apurado", "validado_contador", ctx({ papel: "administrador" }))).toMatch(/contador/);
    expect(motivoRecusa("apurado", "validado_contador", ctx({ papel: "contador" }))).toBeNull();
    expect(motivoRecusa("validado_contador", "validado_juridico", ctx({ papel: "juridico" }))).toBeNull();
    expect(motivoRecusa("validado_juridico", "apto_para_liquidacao", ctx({ papel: "administrador" }))).toMatch(/trânsito/);
    expect(motivoRecusa("validado_juridico", "apto_para_liquidacao", ctx({ papel: "administrador", transitoEmJulgado: true }))).toBeNull();
  });
  it("não pula estado, não força estados automáticos e volta só com justificativa", () => {
    expect(motivoRecusa("em_conciliacao", "validado_contador", ctx({ papel: "contador" }))).toMatch(/um estado/);
    expect(motivoRecusa("pendente", "em_conciliacao", ctx())).toMatch(/documentos/);
    expect(motivoRecusa("apurado", "em_conciliacao", ctx())).toMatch(/justificativa/);
    expect(motivoRecusa("apurado", "em_conciliacao", ctx({ justificativa: "EFD retificada" }))).toBeNull();
  });
});
