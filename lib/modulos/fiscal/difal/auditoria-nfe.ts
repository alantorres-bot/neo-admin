// Fiscal > DIFAL: auditoria das NF-e de saída (desenho da F3; regras puras, sem acesso ao Consistem).
// Toda regra gera ACHADO para análise humana, com evidências — nunca decide classificação tributária, nunca diz "sem DIFAL".
//  - Construtora não é presumida contribuinte nem não contribuinte (CNAE 41/42/43 só pede evidência).
//  - CFOP 6908 e 6922 não ficam "sem DIFAL" pelo CFOP: exigem classificação (contrato de locação / remessa vinculada).
// Campos seguem o leiaute da NF-e: indFinal (0/1), indIEDest (1 contribuinte, 2 isento, 9 não contribuinte), grupo ICMSUFDest.

export type ItemNFe = {
  cfop: string; ncm: string; cst: string; valorCentavos: number;
  icmsProprioCentavos: number;
  difal?: { vBCUFDest: number; pFCPUFDest: number; pICMSUFDest: number; pICMSInter: number; vFCPUFDest: number; vICMSUFDest: number } | null;
};

export type NFeSaida = {
  chave: string | null;            // null = sem chave (não transmitida ou outro modelo)
  numero: number;
  emissao: string;                  // AAAA-MM-DD
  situacao: "emitida" | "cancelada";
  xmlAutorizado: boolean;           // XML com protocolo disponível
  ufEmitente: string; ufDestino: string;
  indFinal: 0 | 1; indIEDest: 1 | 2 | 9;
  destinatario: { documento: string; nome: string; ieXml: string | null; cnae?: string | null };
  itens: ItemNFe[];
  chaveReferenciada?: string | null; // remessa 6116/6117 → venda 6922 de origem
};

export type CadastroCliente = { documento: string; contribuinte: boolean | null; inscEstadual: string | null; evidenciaContribuinte?: string | null };
export type Guia = { id: string; chaveNfe: string | null; valorCentavos: number; situacao: "pendente" | "paga" | "cancelada" };

export type CodigoAchado =
  | "CONSUMIDOR_FINAL_SEM_DIFAL" | "DIVERGENCIA_CADASTRO_XML" | "CONTRIBUINTE_SEM_EVIDENCIA" | "CONSTRUTORA_EXIGE_EVIDENCIA"
  | "DIFAL_DIVERGENTE" | "SEM_XML_AUTORIZADO" | "GUIA_SEM_NOTA" | "NOTA_CANCELADA_COM_GUIA" | "CFOP_REQUER_CLASSIFICACAO"
  | "REMESSA_SEM_VENDA_FUTURA" | "REMESSA_SEM_DIFAL";

export type Achado = { codigo: CodigoAchado; chave: string; gravidade: "alta" | "media"; descricao: string; evidencias: Record<string, unknown> };

const somaDifal = (n: NFeSaida) => n.itens.reduce((s, i) => s + (i.difal?.vICMSUFDest ?? 0) + (i.difal?.vFCPUFDest ?? 0), 0);
const ref = (n: NFeSaida) => n.chave ?? `nf:${n.numero}`;
const CFOP_CLASSIFICAR = new Set(["6908", "6922"]);
const CFOP_REMESSA_FUTURA = new Set(["6116", "6117"]);
const CONSTRUCAO = /^4[123]/; // CNAE seção F (construção): só indício

export function auditarNFe(
  n: NFeSaida,
  ctx: { cadastro?: CadastroCliente | null; difalEsperadoCentavos?: number | null; vendasFuturas?: Map<string, NFeSaida>; toleranciaCentavos?: number } = {},
): Achado[] {
  const out: Achado[] = [];
  const add = (codigo: CodigoAchado, gravidade: Achado["gravidade"], descricao: string, evidencias: Record<string, unknown> = {}) =>
    out.push({ codigo, chave: ref(n), gravidade, descricao, evidencias: { numero: n.numero, ufDestino: n.ufDestino, ...evidencias } });

  if (n.situacao === "emitida" && (!n.chave || !n.xmlAutorizado)) {
    add("SEM_XML_AUTORIZADO", "media", "NF emitida sem XML autorizado disponível: não dá para auditar o DIFAL.", { chave: n.chave });
  }
  if (n.situacao !== "emitida" || n.ufEmitente === n.ufDestino) return out;

  const cfops = [...new Set(n.itens.map((i) => i.cfop))];
  const difal = somaDifal(n);

  for (const c of cfops.filter((c) => CFOP_CLASSIFICAR.has(c))) {
    add("CFOP_REQUER_CLASSIFICACAO", "media",
      c === "6908" ? "CFOP 6908: confirmar com contrato de locação/comodato e retorno antes de tratar como operação sem DIFAL."
                   : "CFOP 6922: o DIFAL, se devido, vai na remessa (6116/6117); confirmar o vínculo.", { cfop: c });
  }

  const soCfopClassificar = cfops.length > 0 && cfops.every((c) => CFOP_CLASSIFICAR.has(c));
  if (n.indFinal === 1 && n.indIEDest === 9 && difal === 0 && !soCfopClassificar) {
    add("CONSUMIDOR_FINAL_SEM_DIFAL", "alta", "Operação interestadual a consumidor final não contribuinte sem DIFAL destacado.", { cfops });
  }

  const cad = ctx.cadastro;
  if (cad) {
    const xmlContrib = n.indIEDest === 1;
    if (cad.contribuinte !== null && cad.contribuinte !== xmlContrib) {
      add("DIVERGENCIA_CADASTRO_XML", "alta", "Cadastro do cliente e XML divergem sobre o destinatário ser contribuinte.",
        { cadastroContribuinte: cad.contribuinte, indIEDest: n.indIEDest, ieCadastro: cad.inscEstadual, ieXml: n.destinatario.ieXml });
    }
    if (xmlContrib && n.indFinal === 1 && !cad.evidenciaContribuinte) {
      add("CONTRIBUINTE_SEM_EVIDENCIA", "alta",
        "Consumidor final tratado como contribuinte sem evidência guardada (CCC/SINTEGRA na data, declaração). Caso NF 373/PB.",
        { indIEDest: n.indIEDest, ieXml: n.destinatario.ieXml });
    }
  }
  if (n.indFinal === 1 && n.destinatario.cnae && CONSTRUCAO.test(n.destinatario.cnae) && !cad?.evidenciaContribuinte) {
    add("CONSTRUTORA_EXIGE_EVIDENCIA", "media", "Destinatário do ramo da construção: a condição de contribuinte exige evidência; não é presumida.",
      { cnae: n.destinatario.cnae, indIEDest: n.indIEDest });
  }

  const esperado = ctx.difalEsperadoCentavos;
  if (esperado != null && Math.abs(esperado - difal) > (ctx.toleranciaCentavos ?? 1)) {
    add("DIFAL_DIVERGENTE", "alta", "DIFAL + FCP destacados diferem do calculado com os parâmetros.", { destacado: difal, esperado });
  }

  if (cfops.some((c) => CFOP_REMESSA_FUTURA.has(c))) {
    const venda = n.chaveReferenciada ? ctx.vendasFuturas?.get(n.chaveReferenciada) : undefined;
    if (!venda) add("REMESSA_SEM_VENDA_FUTURA", "media", "Remessa de venda para entrega futura sem a NF 6922 de origem vinculada.", { chaveReferenciada: n.chaveReferenciada ?? null });
    if (n.indFinal === 1 && n.indIEDest === 9 && difal === 0) {
      add("REMESSA_SEM_DIFAL", "alta", "Remessa 6116/6117 a consumidor final não contribuinte sem DIFAL: na venda futura o DIFAL vai na remessa.");
    }
  }
  return out;
}

/** Guias × notas: guia sem NF vinculada e NF cancelada com guia ainda pendente ou paga (pedir restituição/estorno). */
export function auditarGuias(guias: Guia[], notas: Map<string, NFeSaida>): Achado[] {
  const out: Achado[] = [];
  for (const g of guias) {
    if (g.situacao === "cancelada") continue;
    const nf = g.chaveNfe ? notas.get(g.chaveNfe) : undefined;
    if (!nf) {
      out.push({ codigo: "GUIA_SEM_NOTA", chave: `guia:${g.id}`, gravidade: "media", descricao: "Guia sem NF vinculada (ou NF fora da base).", evidencias: { guia: g.id, chaveNfe: g.chaveNfe, valor: g.valorCentavos } });
    } else if (nf.situacao === "cancelada") {
      out.push({ codigo: "NOTA_CANCELADA_COM_GUIA", chave: `guia:${g.id}`, gravidade: "alta", descricao: g.situacao === "paga" ? "NF cancelada com guia paga: avaliar restituição no estado." : "NF cancelada com guia pendente: não pagar sem análise.", evidencias: { guia: g.id, numero: nf.numero, situacaoGuia: g.situacao } });
    }
  }
  return out;
}
