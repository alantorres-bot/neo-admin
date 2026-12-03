import { describe, expect, it } from "vitest";
import { calcularComParametros, parametroDaLinha, parametroVigente, registroDoCalculo, type Parametro } from "./parametros";

// Dados FICTÍCIOS de teste (UF "ZZ"): nenhum valor aqui é alíquota real de UF.
let n = 0;
const p = (x: Partial<Parametro>): Parametro => ({
  id: `p${++n}`, uf: "ZZ", tipo: "aliquota_interna", ncmPrefixo: null, percentual: null, metodo: null, booleano: null,
  vigenciaInicio: "2024-01-01", vigenciaFim: null, status: "pesquisada", ...x,
});

type Status = Parametro["status"];
const conjunto = (metodo: "M1" | "M2" | "M3" = "M3", divisor: boolean | null = false, status: Status = "validada", statusDivisor: Status = status) => [
  p({ tipo: "aliquota_interna", percentual: 19, status }),
  p({ tipo: "fcp", percentual: 2, status }),
  p({ tipo: "metodo_calculo", metodo, status }),
  ...(divisor === null ? [] : [p({ tipo: "fcp_no_divisor", booleano: divisor, status: statusDivisor })]),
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
  it("só validados: pesquisado não interfere no validado", () => {
    const l = [p({ percentual: 19, status: "validada" }), p({ percentual: 21, status: "pesquisada", ncmPrefixo: "7610" })];
    expect(parametroVigente(l, "ZZ", "aliquota_interna", "76109000", "2026-01-01", true)).toMatchObject({ ok: true, parametro: { percentual: 19 } });
    expect(parametroVigente(l, "ZZ", "aliquota_interna", "76109000", "2026-01-01")).toMatchObject({ ok: true, parametro: { percentual: 21 } });
  });
});

describe("cálculo com parâmetros", () => {
  it("M3 com FCP fora do divisor (false): calcula, não é provisório e o snapshot traz os 4 parâmetros", () => {
    const r = calcularComParametros(conjunto("M3", false), op);
    expect(r).toMatchObject({ ok: true, provisorio: false, resultado: { difalCentavos: 864_198, fcpCentavos: 217_284 } });
    if (r.ok) expect(r.snapshot.parametros.map((x) => x.tipo).sort()).toEqual(["aliquota_interna", "fcp", "fcp_no_divisor", "metodo_calculo"]);
  });
  it("M3 com FCP no divisor (true)", () => {
    expect(calcularComParametros(conjunto("M3", true), op)).toMatchObject({ ok: true, resultado: { difalCentavos: 916_456, fcpCentavos: 222_785 } });
  });
  it("M3 sem fcp_no_divisor: erro também em simulação (nunca supõe false)", () => {
    expect(calcularComParametros(conjunto("M3", null), op)).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp_no_divisor/) });
    expect(calcularComParametros(conjunto("M3", null), op, { simulacao: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp_no_divisor/) });
  });
  it("M3 com fcp_no_divisor não validado: definitivo recusa; simulação marca provisório", () => {
    expect(calcularComParametros(conjunto("M3", true, "validada", "pesquisada"), op)).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp_no_divisor: sem parâmetro validado/) });
    expect(calcularComParametros(conjunto("M3", true, "validada", "pesquisada"), op, { simulacao: true })).toMatchObject({ ok: true, provisorio: true });
  });
  it("FCP não validado: definitivo recusa", () => {
    const l = conjunto().map((x) => (x.tipo === "fcp" ? { ...x, status: "pendente" as const } : x));
    expect(calcularComParametros(l, op)).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp: sem parâmetro validado/) });
  });
  it("M1 e M2 sem fcp_no_divisor calculam e não o põem no snapshot (nem se existir)", () => {
    const m1 = calcularComParametros(conjunto("M1", null), op);
    expect(m1).toMatchObject({ ok: true, resultado: { difalCentavos: 700_000 } });
    const m2 = calcularComParametros(conjunto("M2", true), op);
    expect(m2).toMatchObject({ ok: true, resultado: { difalCentavos: 760_494 } });
    if (m2.ok) expect(m2.snapshot.parametros.map((x) => x.tipo)).not.toContain("fcp_no_divisor");
  });
  it("parâmetros só pesquisados: definitivo recusa; simulação marca provisório", () => {
    expect(calcularComParametros(conjunto("M3", false, "pesquisada"), op)).toMatchObject({ ok: false, erro: expect.stringMatching(/validado/) });
    expect(calcularComParametros(conjunto("M3", false, "pesquisada"), op, { simulacao: true })).toMatchObject({ ok: true, provisorio: true });
  });
  it("sem FCP cadastrado: erro (FCP zero também precisa estar cadastrado)", () => {
    const sem = conjunto().filter((x) => x.tipo !== "fcp");
    expect(calcularComParametros(sem, op, { simulacao: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp: sem parâmetro/) });
  });
  it("M2 sobre NF emitida é recusado mesmo com parâmetros validados", () => {
    expect(calcularComParametros(conjunto("M2", null), { ...op, nfJaEmitida: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/já emitida/) });
  });
});

describe("integração com o banco", () => {
  it("converte a linha do PostgREST (numeric como texto) e envia só a operação e o resultado", () => {
    const p1 = parametroDaLinha({ id: "x", uf: "ZZ", tipo: "fcp", ncm_prefixo: "7610", percentual: "2.0000", metodo: null, booleano: null, vigencia_inicio: "2024-01-01", vigencia_fim: null, status: "pendente" });
    expect(p1).toMatchObject({ percentual: 2, ncmPrefixo: "7610", vigenciaInicio: "2024-01-01" });
    const r = calcularComParametros(conjunto(), op);
    if (!r.ok) throw new Error(r.erro);
    const reg = registroDoCalculo(r, op);
    expect(reg).toMatchObject({ contexto: "simulacao", chave_nfe: null, versao_motor: "difal-1", entrada: op });
    expect(reg).not.toHaveProperty("parametros");
  });
});
