// Fiscal > DIFAL: motor de cálculo puro (destinatário consumidor final NÃO contribuinte; o DIFAL é do remetente).
// Três métodos independentes (errata R1 de docs/fase-0-pendencias-e-decisoes.md §1.2 — nunca misturar M2 com M3):
//   M1 única simples:   base = V;                              origem = V×inter;  DIFAL = V×(int−inter);       FCP = V×fcp
//   M2 única por dentro: base = V×(1−inter)/(1−int);           origem = base×inter (RECALCULA o ICMS próprio da NF)
//                                                              DIFAL = base×(int−inter);    FCP = base×fcp
//   M3 dupla:           base destino = V×(1−inter)/(1−int[−fcp]); origem = V×inter;  DIFAL = base×int − V×inter; FCP = base×fcp
// Qual método cada UF exige NÃO está aqui: vem de parâmetro validado pelo contador (fis_trib_parametros). O motor só calcula.
// Conta exata (frações em BigInt) e arredondamento só no fim, meio para cima, em centavos.

export type Metodo = "M1" | "M2" | "M3";
export const VERSAO_MOTOR = "difal-1";

export type EntradaDifal = {
  valorCentavos: number;          // V: valor da operação (base do ICMS próprio já com o imposto), em centavos
  aliquotaInterestadual: number;  // em %, ex.: 12
  aliquotaInterna: number;        // em %, ex.: 19 (sem o FCP)
  fcp: number;                    // em %, 0 quando não há
  metodo: Metodo;
  fcpNoDivisor?: boolean;         // obrigatório (true/false) no M3; proibido em M1/M2
  nfJaEmitida?: boolean;          // M2 muda o ICMS próprio: proibido sobre NF emitida
};

export type ResultadoDifal = {
  metodo: Metodo;
  baseOrigemCentavos: number;
  icmsOrigemCentavos: number;
  icmsOrigemRecalculado: boolean; // true só em M2: a NF precisa sair com esse ICMS próprio
  baseDestinoCentavos: number;
  difalCentavos: number;
  fcpCentavos: number;
  totalDestinoCentavos: number;
  versaoMotor: string;
};

// percentual com até 4 casas → inteiro em milionésimos (19% = 190000/1e6)
const ESCALA = BigInt(1_000_000), B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2); // alvo do tsconfig < ES2020: sem literal B1
function taxa(p: number, nome: string): bigint {
  if (!Number.isFinite(p) || p < 0 || p >= 100) throw new Error(`${nome} inválida: ${p}`);
  const k = Math.round(p * 10_000);
  if (Math.abs(k - p * 10_000) > 1e-6) throw new Error(`${nome} com mais de 4 casas decimais: ${p}`);
  return BigInt(k);
}

type Fracao = { n: bigint; d: bigint };
const arred = (f: Fracao): number => {
  // meio para cima (valores aqui nunca são negativos, salvo DIFAL de entrada inválida, barrada antes)
  const q = (B2 * f.n + f.d) / (B2 * f.d);
  return Number(q);
};

export function calcularDifal(e: EntradaDifal): ResultadoDifal {
  if (!Number.isSafeInteger(e.valorCentavos) || e.valorCentavos <= 0) throw new Error("Valor da operação inválido.");
  const V = BigInt(e.valorCentavos);
  const ki = taxa(e.aliquotaInterestadual, "Alíquota interestadual");
  const kn = taxa(e.aliquotaInterna, "Alíquota interna");
  const kf = taxa(e.fcp, "FCP");
  if (kn < ki) throw new Error("Alíquota interna menor que a interestadual: não há DIFAL a calcular; confira o parâmetro.");
  if (e.metodo !== "M3" && e.fcpNoDivisor !== undefined) throw new Error("FCP no divisor só existe no método M3 (base dupla).");
  if (e.metodo === "M3" && typeof e.fcpNoDivisor !== "boolean") throw new Error("M3 exige informar se o FCP entra no divisor (parâmetro fcp_no_divisor).");
  if (e.metodo === "M2" && e.nfJaEmitida) {
    throw new Error("M2 (única por dentro) recalcula o ICMS próprio da NF: não pode ser aplicado sobre NF já emitida.");
  }

  let base: Fracao, origem: Fracao, baseDestino: Fracao, difal: Fracao;
  if (e.metodo === "M1") {
    base = { n: V, d: B1 };
    origem = { n: V * ki, d: ESCALA };
    baseDestino = base;
    difal = { n: V * (kn - ki), d: ESCALA };
  } else if (e.metodo === "M2") {
    base = { n: V * (ESCALA - ki), d: ESCALA - kn };
    origem = { n: base.n * ki, d: base.d * ESCALA };
    baseDestino = base;
    difal = { n: base.n * (kn - ki), d: base.d * ESCALA };
  } else if (e.metodo === "M3") {
    const div = ESCALA - kn - (e.fcpNoDivisor ? kf : B0);
    if (div <= B0) throw new Error("Divisor da base dupla não positivo.");
    base = { n: V, d: B1 };
    origem = { n: V * ki, d: ESCALA };
    baseDestino = { n: V * (ESCALA - ki), d: div };
    // base×int − V×inter, sobre o mesmo denominador
    difal = { n: baseDestino.n * kn - V * ki * div, d: div * ESCALA };
  } else {
    throw new Error(`Método desconhecido: ${String(e.metodo)}`);
  }
  const fcp: Fracao = { n: baseDestino.n * kf, d: baseDestino.d * ESCALA };
  if (difal.n < B0) throw new Error("DIFAL negativo: parâmetros incoerentes.");

  const difalC = arred(difal), fcpC = arred(fcp);
  return {
    metodo: e.metodo,
    baseOrigemCentavos: arred(base),
    icmsOrigemCentavos: arred(origem),
    icmsOrigemRecalculado: e.metodo === "M2",
    baseDestinoCentavos: arred(baseDestino),
    difalCentavos: difalC,
    fcpCentavos: fcpC,
    totalDestinoCentavos: difalC + fcpC,
    versaoMotor: VERSAO_MOTOR,
  };
}
