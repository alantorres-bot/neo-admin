// Fiscal > DIFAL: parâmetros tributários por UF (espelho em TS da migration 0208_fiscal_difal_parametros.sql).
// Regra inegociável: nenhum parâmetro nasce "validada"; validar exige papel contador + evidência (o banco também barra).
// Aqui: escolher o parâmetro vigente numa data (NCM mais específico vence) e montar o snapshot gravado com cada cálculo.
import { calcularDifal, type EntradaDifal, type Metodo, type ResultadoDifal } from "./motor";

export const STATUS_PARAMETRO = ["pesquisada", "pendente", "controvertida", "validada", "revogada"] as const;
export type StatusParametro = (typeof STATUS_PARAMETRO)[number];
export type TipoParametro = "aliquota_interna" | "fcp" | "metodo_calculo" | "fcp_no_divisor";

export type Parametro = {
  id: string;
  uf: string;
  tipo: TipoParametro;
  ncmPrefixo: string | null;      // null = vale para qualquer NCM
  percentual: number | null;      // aliquota_interna, fcp
  metodo: Metodo | null;          // metodo_calculo
  booleano: boolean | null;       // fcp_no_divisor
  vigenciaInicio: string;         // AAAA-MM-DD
  vigenciaFim: string | null;     // inclusiva; null = em aberto
  status: StatusParametro;
};

const vigeEm = (p: Parametro, data: string) => p.vigenciaInicio <= data && (p.vigenciaFim === null || data <= p.vigenciaFim);
const casaNcm = (p: Parametro, ncm: string) => p.ncmPrefixo === null || ncm.startsWith(p.ncmPrefixo);

/**
 * Parâmetro vigente; NCM mais específico vence. Dois candidatos igualmente específicos = ambíguo (nunca escolhe sozinho).
 * `soValidados`: cálculo definitivo considera só "validada" (um parâmetro em pesquisa não interfere nem substitui o validado).
 * Mesma regra de fis_trib_vigente (0208).
 */
export function parametroVigente(lista: Parametro[], uf: string, tipo: TipoParametro, ncm: string, data: string, soValidados = false):
  { ok: true; parametro: Parametro } | { ok: false; motivo: "ausente" | "ambiguo"; candidatos: Parametro[] } {
  const cands = lista.filter((p) => p.uf === uf && p.tipo === tipo && p.status !== "revogada" && (!soValidados || p.status === "validada")
    && vigeEm(p, data) && casaNcm(p, ncm));
  if (cands.length === 0) return { ok: false, motivo: "ausente", candidatos: [] };
  const tam = (p: Parametro) => p.ncmPrefixo?.length ?? 0;
  const max = Math.max(...cands.map(tam));
  const top = cands.filter((p) => tam(p) === max);
  return top.length === 1 ? { ok: true, parametro: top[0] } : { ok: false, motivo: "ambiguo", candidatos: top };
}

export type Snapshot = {
  uf: string; ncm: string; data: string;
  parametros: Pick<Parametro, "id" | "tipo" | "ncmPrefixo" | "percentual" | "metodo" | "booleano" | "vigenciaInicio" | "vigenciaFim" | "status">[];
  todosValidados: boolean;
};

export type Operacao = { uf: string; ncm: string; data: string; valorCentavos: number; aliquotaInterestadual: number; nfJaEmitida?: boolean };

export type CalculoComParametros =
  | { ok: true; resultado: ResultadoDifal; snapshot: Snapshot; provisorio: boolean }
  | { ok: false; erro: string };

/**
 * Calcula o DIFAL com os parâmetros vigentes. Sem `simulacao`, usa SÓ parâmetros "validada" (falta = erro);
 * em simulação aceita os demais e marca o resultado como provisório (nunca vira guia nem crédito).
 * Exigidos sempre: aliquota_interna, fcp (FCP zero também precisa estar cadastrado) e metodo_calculo;
 * no M3 também fcp_no_divisor — ausência é erro, nunca suposição de "false". Em M1/M2 ele não se aplica e fica fora do snapshot.
 */
export function calcularComParametros(lista: Parametro[], op: Operacao, opcoes: { simulacao?: boolean } = {}): CalculoComParametros {
  const so = !opcoes.simulacao;
  const busca = (t: TipoParametro) => parametroVigente(lista, op.uf, t, op.ncm, op.data, so);
  const motivo = (t: TipoParametro, r: ReturnType<typeof busca>) =>
    r.ok ? "" : `${t}: ${r.motivo === "ambiguo" ? "mais de um parâmetro vigente" : so ? "sem parâmetro validado vigente" : "sem parâmetro vigente"}`;
  const base = (["aliquota_interna", "fcp", "metodo_calculo"] as const).map((t) => [t, busca(t)] as const);
  const faltas = base.filter(([, r]) => !r.ok).map(([t, r]) => motivo(t, r));
  if (faltas.length) return { ok: false, erro: faltas.join("; ") };
  const usados = base.map(([, r]) => (r as { ok: true; parametro: Parametro }).parametro);
  const [interna, fcp, met] = usados;
  if (met.metodo === "M3") {
    const r = busca("fcp_no_divisor");
    if (!r.ok) return { ok: false, erro: motivo("fcp_no_divisor", r) };
    usados.push(r.parametro);
  }
  const snapshot: Snapshot = {
    uf: op.uf, ncm: op.ncm, data: op.data,
    parametros: usados.map(({ id, tipo, ncmPrefixo, percentual, metodo, booleano, vigenciaInicio, vigenciaFim, status }) =>
      ({ id, tipo, ncmPrefixo, percentual, metodo, booleano, vigenciaInicio, vigenciaFim, status })),
    todosValidados: usados.every((p) => p.status === "validada"),
  };
  if (!met.metodo || interna.percentual == null || fcp.percentual == null) return { ok: false, erro: "Parâmetro sem valor preenchido." };
  const entrada: EntradaDifal = {
    valorCentavos: op.valorCentavos, aliquotaInterestadual: op.aliquotaInterestadual, aliquotaInterna: interna.percentual,
    fcp: fcp.percentual, metodo: met.metodo, nfJaEmitida: op.nfJaEmitida,
    fcpNoDivisor: met.metodo === "M3" ? (usados[3].booleano as boolean) : undefined,
  };
  try {
    return { ok: true, resultado: calcularDifal(entrada), snapshot, provisorio: !snapshot.todosValidados };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

// ---- Integração com o banco (0208) ------------------------------------------------------------------------------------
/** Linha de fis_trib_parametros como vem do PostgREST (numeric chega como texto). */
export type LinhaParametro = {
  id: string; uf: string; tipo: TipoParametro; ncm_prefixo: string | null; percentual: string | number | null;
  metodo: Metodo | null; booleano: boolean | null; vigencia_inicio: string; vigencia_fim: string | null; status: StatusParametro;
};

export const parametroDaLinha = (l: LinhaParametro): Parametro => ({
  id: l.id, uf: l.uf, tipo: l.tipo, ncmPrefixo: l.ncm_prefixo, percentual: l.percentual === null ? null : Number(l.percentual),
  metodo: l.metodo, booleano: l.booleano, vigenciaInicio: l.vigencia_inicio, vigenciaFim: l.vigencia_fim, status: l.status,
});

/**
 * Argumento de fis_difal_calculo_registrar. Vai só a OPERAÇÃO e o resultado do motor TS: o banco seleciona os parâmetros,
 * monta o snapshot, recalcula e recusa se o resultado não for idêntico (o snapshot local nunca é enviado).
 */
export function registroDoCalculo(
  calculo: Extract<CalculoComParametros, { ok: true }>, op: Operacao,
  contexto: "simulacao" | "nfe" = "simulacao", chaveNfe: string | null = null,
) {
  return { contexto, chave_nfe: chaveNfe, entrada: op, resultado: calculo.resultado, versao_motor: calculo.resultado.versaoMotor };
}
