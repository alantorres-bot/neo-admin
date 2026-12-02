// Fiscal > Recuperação PIS/COFINS sobre o ICMS-DIFAL (proc. 1008000-60.2026): estado por competência.
// NÃO calcula indébito (bloqueado até o trânsito e as respostas J-1..J-7). Só diz o que falta e quem pode avançar.
// A estimativa pelas 63 GNREs (≈ R$ 136,6 mil) é ESTIMATIVA INCOMPLETA e nunca entra aqui como valor.

export const ESTADOS_COMPETENCIA = [
  "sem_documentos", "pendente", "em_conciliacao", "apurado", "validado_contador", "validado_juridico", "apto_para_liquidacao",
] as const;
export type EstadoCompetencia = (typeof ESTADOS_COMPETENCIA)[number];

// Fontes mínimas por competência (docs/fase-0-inventario-recuperacao-historica.md §3). DIFAL: XML ou EFD ICMS/IPI basta.
export type Fonte = "xml_nfe" | "efd_icms_ipi" | "gnre" | "efd_contribuicoes" | "dctf" | "darf" | "perdcomp" | "parcelamento_estadual";
const OBRIGATORIAS: Fonte[][] = [["xml_nfe", "efd_icms_ipi"], ["efd_contribuicoes"], ["darf"]];

/** Competências do período (AAAA-MM-01), inclusive. Padrão: 03/2021 a 08/2026 (termo inicial ainda depende de J-2). */
export function competencias(inicio = "2021-03-01", fim = "2026-08-01"): string[] {
  const out: string[] = [];
  let [a, m] = inicio.split("-").map(Number);
  const [af, mf] = fim.split("-").map(Number);
  while (a < af || (a === af && m <= mf)) {
    out.push(`${a}-${String(m).padStart(2, "0")}-01`);
    if (++m > 12) { m = 1; a++; }
  }
  return out;
}

export function faltantes(fontes: ReadonlySet<Fonte>): string[] {
  return OBRIGATORIAS.filter((grupo) => !grupo.some((f) => fontes.has(f))).map((g) => g.join(" ou "));
}

/** Estado automático (só até em_conciliacao). Daí em diante, só por decisão humana (avancar). */
export function estadoPelasFontes(fontes: ReadonlySet<Fonte>): EstadoCompetencia {
  if (fontes.size === 0) return "sem_documentos";
  return faltantes(fontes).length ? "pendente" : "em_conciliacao";
}

export type Papel = "analista" | "revisor" | "contador" | "administrador" | "juridico";
export type Contexto = { fontes: ReadonlySet<Fonte>; papel: Papel; transitoEmJulgado: boolean; alcanceDefinido: boolean; justificativa?: string };

/** Transição manual permitida? Retorna o motivo da recusa ou null. Volta para trás sempre exige justificativa. */
export function motivoRecusa(de: EstadoCompetencia, para: EstadoCompetencia, c: Contexto): string | null {
  const i = ESTADOS_COMPETENCIA.indexOf(de), j = ESTADOS_COMPETENCIA.indexOf(para);
  if (j < i) return c.justificativa?.trim() ? null : "Voltar de estado exige justificativa.";
  if (j !== i + 1) return "Avance um estado por vez.";
  if (j <= 2) return "Esse estado é definido pelos documentos, não manualmente.";
  if (faltantes(c.fontes).length) return `Faltam documentos: ${faltantes(c.fontes).join("; ")}.`;
  switch (para) {
    case "apurado": return c.alcanceDefinido ? null : "Alcance da sentença (J-2..J-7) ainda não definido pelo jurídico.";
    case "validado_contador": return c.papel === "contador" ? null : "Só o contador valida a apuração.";
    case "validado_juridico": return c.papel === "juridico" ? null : "Só o jurídico valida.";
    case "apto_para_liquidacao": return c.transitoEmJulgado ? (c.papel === "administrador" ? null : "Só o administrador libera para liquidação.") : "Sem certidão de trânsito em julgado.";
    default: return "Transição inválida.";
  }
}
