import { describe, expect, it } from "vitest";
import { calcularComParametros, parametroDaLinha, parametroVigente, registroDoCalculo, type Parametro } from "./parametros";

// Dados FICTÍCIOS de teste (UF "ZZ"): nenhum valor aqui é alíquota real de UF.
let n = 0;
const p = (x: Partial<Parametro>): Parametro => ({
  id: `p${++n}`, uf: "ZZ", tipo: "aliquota_interna", ncmPrefixo: null, percentual: null, metodo: null, booleano: null,
  vigenciaInicio: "2024-01-01", vigenciaFim: null, status: "pesquisada", ...x,
});

const conjunto = (status: Parametro["status"] = "validada") => [
  p({ tipo: "aliquota_interna", percentual: 19, status }),
  p({ tipo: "fcp", percentual: 2, status }),
  p({ tipo: "metodo_calculo", metodo: "M3", status }),
  p({ tipo: "fcp_no_divisor", booleano: false, status }),
];
const op = { uf: "ZZ", ncm: "76109000", data: "2026-05-10", valorCentavos: 10_000_000, aliquotaInterestadual: 12 };

describe("parâmetro vigente", () => {
  const lista = [
    p({ percentual: 17, vigenciaFim: "2024-12-31" }),
    p({ percentual: 19, vigenciaInicio: "2025-01-01" }),
    p({ tipo: "fcp", percentual: 0 }),
    p({ tipo: "fcp", percentual: 2, ncmPrefixo: "7610" }),
    p({ tipo: "fcp", percentual: 3, ncmPrefixo: "7610", status: "revogada" }),
  ];
  it("respeita a vigência (fim inclusivo)", () => {
    expect(parametroVigente(lista, "ZZ", "aliquota_interna", "7610", "2024-12-31")).toMatchObject({ ok: true, parametro: { percentual: 17 } });
    expect(parametroVigente(lista, "ZZ", "aliquota_interna", "7610", "2025-01-01")).toMatchObject({ ok: true, parametro: { percentual: 19 } });
    expect(parametroVigente(lista, "ZZ", "aliquota_interna", "7610", "2023-12-31")).toMatchObject({ ok: false, motivo: "ausente" });
  });
  it("NCM mais específico vence e revogado é ignorado", () => {
    expect(parametroVigente(lista, "ZZ", "fcp", "76109000", "2026-01-01")).toMatchObject({ ok: true, parametro: { percentual: 2 } });
    expect(parametroVigente(lista, "ZZ", "fcp", "73084000", "2026-01-01")).toMatchObject({ ok: true, parametro: { percentual: 0 } });
  });
  it("dois parâmetros igualmente específicos: ambíguo, não escolhe", () => {
    const amb = [...lista, p({ percentual: 20, vigenciaInicio: "2026-01-01" })];
    expect(parametroVigente(amb, "ZZ", "aliquota_interna", "7610", "2026-02-01")).toMatchObject({ ok: false, motivo: "ambiguo" });
  });
});

describe("cálculo com parâmetros", () => {
  it("todos validados: calcula, não é provisório e grava o snapshot", () => {
    const r = calcularComParametros(conjunto(), op);
    expect(r).toMatchObject({ ok: true, provisorio: false, resultado: { difalCentavos: 864_198, fcpCentavos: 217_284 } });
    if (r.ok) expect(r.snapshot.parametros.map((x) => x.tipo).sort()).toEqual(["aliquota_interna", "fcp", "fcp_no_divisor", "metodo_calculo"]);
  });
  it("parâmetro só pesquisado: recusa fora de simulação; em simulação marca provisório", () => {
    expect(calcularComParametros(conjunto("pesquisada"), op)).toMatchObject({ ok: false, erro: expect.stringMatching(/não validado/) });
    expect(calcularComParametros(conjunto("pesquisada"), op, { simulacao: true })).toMatchObject({ ok: true, provisorio: true });
  });
  it("sem FCP cadastrado: erro (FCP zero também precisa estar cadastrado)", () => {
    const sem = conjunto().filter((x) => x.tipo !== "fcp");
    expect(calcularComParametros(sem, op, { simulacao: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp: sem parâmetro/) });
  });
  it("M2 sobre NF emitida é recusado mesmo com parâmetros validados", () => {
    const m2 = conjunto().map((x) => (x.tipo === "metodo_calculo" ? { ...x, metodo: "M2" as const } : x)).filter((x) => x.tipo !== "fcp_no_divisor");
    expect(calcularComParametros(m2, { ...op, nfJaEmitida: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/já emitida/) });
  });
});

describe("integração com o banco", () => {
  it("converte a linha do PostgREST (numeric como texto) e monta o registro do cálculo", () => {
    const p1 = parametroDaLinha({ id: "x", uf: "ZZ", tipo: "fcp", ncm_prefixo: "7610", percentual: "2.0000", metodo: null, booleano: null, vigencia_inicio: "2024-01-01", vigencia_fim: null, status: "pendente" });
    expect(p1).toMatchObject({ percentual: 2, ncmPrefixo: "7610", vigenciaInicio: "2024-01-01" });
    const r = calcularComParametros(conjunto(), op);
    if (!r.ok) throw new Error(r.erro);
    expect(registroDoCalculo(r, op)).toMatchObject({ contexto: "simulacao", chave_nfe: null, versao_motor: "difal-1", parametros: { todosValidados: true } });
  });
});
