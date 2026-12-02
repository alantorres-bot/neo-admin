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

/** Parâmetro vigente; NCM mais específico vence. Dois candidatos igualmente específicos = ambíguo (nunca escolhe sozinho). */
export function parametroVigente(lista: Parametro[], uf: string, tipo: TipoParametro, ncm: string, data: string):
  { ok: true; parametro: Parametro } | { ok: false; motivo: "ausente" | "ambiguo"; candidatos: Parametro[] } {
  const cands = lista.filter((p) => p.uf === uf && p.tipo === tipo && p.status !== "revogada" && vigeEm(p, data) && casaNcm(p, ncm));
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

export type CalculoComParametros =
  | { ok: true; resultado: ResultadoDifal; snapshot: Snapshot; provisorio: boolean }
  | { ok: false; erro: string; snapshot: Snapshot | null };

/**
 * Calcula o DIFAL de uma NF/item com os parâmetros vigentes. Sem `simulacao`, exige TODOS os parâmetros "validada";
 * em simulação aceita os demais e marca o resultado como provisório (nunca vira guia nem crédito).
 * FCP ausente = sem parâmetro de FCP cadastrado → erro (FCP zero também precisa estar cadastrado e validado).
 */
export function calcularComParametros(
  lista: Parametro[],
  op: { uf: string; ncm: string; data: string; valorCentavos: number; aliquotaInterestadual: number; nfJaEmitida?: boolean },
  opcoes: { simulacao?: boolean } = {},
): CalculoComParametros {
  const tipos: TipoParametro[] = ["aliquota_interna", "fcp", "metodo_calculo", "fcp_no_divisor"];
  const achados = tipos.map((t) => [t, parametroVigente(lista, op.uf, t, op.ncm, op.data)] as const);
  const faltas = achados.filter(([t, r]) => !r.ok && !(t === "fcp_no_divisor" && r.motivo === "ausente"));
  const usados = achados.flatMap(([, r]) => (r.ok ? [r.parametro] : []));
  const snapshot: Snapshot = {
    uf: op.uf, ncm: op.ncm, data: op.data,
    parametros: usados.map(({ id, tipo, ncmPrefixo, percentual, metodo, booleano, vigenciaInicio, vigenciaFim, status }) =>
      ({ id, tipo, ncmPrefixo, percentual, metodo, booleano, vigenciaInicio, vigenciaFim, status })),
    todosValidados: usados.every((p) => p.status === "validada"),
  };
  if (faltas.length) {
    return { ok: false, snapshot, erro: faltas.map(([t, r]) => `${t}: ${r.ok ? "" : r.motivo === "ambiguo" ? "mais de um parâmetro vigente" : "sem parâmetro vigente"}`).join("; ") };
  }
  if (!snapshot.todosValidados && !opcoes.simulacao) {
    return { ok: false, snapshot, erro: "Há parâmetro ainda não validado pelo contador: só é possível simular." };
  }
  const get = (t: TipoParametro) => usados.find((p) => p.tipo === t);
  const metodo = get("metodo_calculo")?.metodo;
  const interna = get("aliquota_interna")?.percentual;
  const fcp = get("fcp")?.percentual;
  if (!metodo || interna == null || fcp == null) return { ok: false, snapshot, erro: "Parâmetro sem valor preenchido." };
  const entrada: EntradaDifal = {
    valorCentavos: op.valorCentavos, aliquotaInterestadual: op.aliquotaInterestadual, aliquotaInterna: interna, fcp, metodo,
    fcpNoDivisor: metodo === "M3" ? (get("fcp_no_divisor")?.booleano ?? false) : undefined, nfJaEmitida: op.nfJaEmitida,
  };
  try {
    return { ok: true, resultado: calcularDifal(entrada), snapshot, provisorio: !snapshot.todosValidados };
  } catch (e) {
    return { ok: false, snapshot, erro: (e as Error).message };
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

/** Argumento de fis_difal_calculo_registrar. O banco decide "provisório" pelo snapshot; NF exige tudo validado. */
export function registroDoCalculo(
  calculo: Extract<CalculoComParametros, { ok: true }>, entrada: Record<string, unknown>,
  contexto: "simulacao" | "nfe" = "simulacao", chaveNfe: string | null = null,
) {
  return { contexto, chave_nfe: chaveNfe, entrada, parametros: calculo.snapshot, resultado: calculo.resultado, versao_motor: calculo.resultado.versaoMotor };
}
