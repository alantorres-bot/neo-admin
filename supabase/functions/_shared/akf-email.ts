// E-mails à AKF em HTML (regras puras, sem imports): usado pela Edge Function akf-rascunho-gmail e pela prévia da página da
// operação. Parte do corpo em texto já gravado na mensagem, para o HTML nunca divergir do texto: as linhas "NF … | … | …"
// viram uma tabela (colunas conforme o tipo da operação) e a linha "Total: …" vira o rodapé.

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Colunas da tabela por tipo. `rotulo` é o prefixo que a linha em texto traz e a tabela tira ("Venc. 20/10/2026" → "20/10/2026"). */
export const COLUNAS_AKF: Record<"antecipacao" | "prorrogacao" | "repasse" | "boleto", readonly { titulo: string; rotulo: string }[]> = {
  boleto: [
    { titulo: "Documento", rotulo: "NF " }, { titulo: "Cliente", rotulo: "" }, { titulo: "CNPJ", rotulo: "CNPJ " }, { titulo: "Vencimento", rotulo: "Venc. " },
    { titulo: "Valor", rotulo: "" },
  ],
  antecipacao: [
    { titulo: "Documento", rotulo: "NF " }, { titulo: "Cliente", rotulo: "" }, { titulo: "Vencimento", rotulo: "Venc. " }, { titulo: "Valor", rotulo: "" },
  ],
  prorrogacao: [
    { titulo: "Documento", rotulo: "NF " }, { titulo: "Cliente", rotulo: "" }, { titulo: "CNPJ", rotulo: "CNPJ " }, { titulo: "Vencimento atual", rotulo: "Venc. " },
    { titulo: "Novo vencimento", rotulo: "Novo venc. " }, { titulo: "Valor", rotulo: "" },
  ],
  repasse: [
    { titulo: "Documento", rotulo: "NF " }, { titulo: "Cliente", rotulo: "" }, { titulo: "CNPJ", rotulo: "CNPJ " }, { titulo: "Valor do título", rotulo: "Título " },
    { titulo: "Data do depósito", rotulo: "Depósito " }, { titulo: "Pendente", rotulo: "Pendente " }, { titulo: "Valor recebido", rotulo: "" },
  ],
};
const colunasDo = (tipo: string) => COLUNAS_AKF[tipo as keyof typeof COLUNAS_AKF] ?? COLUNAS_AKF.antecipacao;

export type LinhaTabela = { documento: string; cliente: string; vencimento: string; valor: string };

const TOTAL = /^Total: (R\$ \S+) \((.+)\)$/;

/**
 * "NF 1335/2 | EFATA | …" → células sem os prefixos das colunas; null se não for linha de título desse tipo.
 * Cliente com " | " no nome: as sobras vão para a coluna do cliente (a 2ª).
 */
export function lerCelulas(linha: string, tipo = "antecipacao"): string[] | null {
  const colunas = colunasDo(tipo);
  const t = linha.trim();
  if (!t.startsWith("NF ")) return null;
  let partes = t.split(" | ");
  if (partes.length < colunas.length) return null;
  if (partes.length > colunas.length) {
    const sobra = partes.length - colunas.length;
    partes = [partes[0], partes.slice(1, 2 + sobra).join(" | "), ...partes.slice(2 + sobra)];
  }
  const celulas: string[] = [];
  for (let i = 0; i < colunas.length; i++) {
    const { rotulo } = colunas[i];
    if (rotulo && !partes[i].startsWith(rotulo)) return null;
    celulas.push(partes[i].slice(rotulo.length));
  }
  return celulas[celulas.length - 1].startsWith("R$ ") ? celulas : null;
}

/** "NF 1335/2 | EFATA | Venc. 20/10/2026 | R$ 120.000,00" -> partes (antecipação); outra linha -> null. */
export function lerLinhaTitulo(linha: string): LinhaTabela | null {
  const c = lerCelulas(linha, "antecipacao");
  return c ? { documento: c[0], cliente: c[1], vencimento: c[2], valor: c[3] } : null;
}

/** "Total: R$ 170.000,00 (2 títulos)" -> { valor, quantidade }; outra linha -> null. */
export function lerLinhaTotal(linha: string): { valor: string; quantidade: string } | null {
  const m = TOTAL.exec(linha.trim());
  return m ? { valor: m[1], quantidade: m[2] } : null;
}

const FONTE = "font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1f2a37";
const CELULA = "border:1px solid #c9d3e0;padding:5px 10px";
const CABECALHO = `${CELULA};background:#3e5a82;color:#ffffff;font-weight:bold;text-align:left`;

function tabela(tipo: string, linhas: readonly string[][], total: { valor: string; quantidade: string } | null): string {
  const colunas = colunasDo(tipo);
  const ultima = colunas.length - 1;
  const cabeca = colunas.map((c, i) => `<th style="${CABECALHO}${i === ultima ? ";text-align:right" : ""}">${escapar(c.titulo)}</th>`).join("");
  const corpo = linhas.map((l, n) => `<tr${n % 2 === 1 ? ' style="background:#f5f8fc"' : ""}>`
    + l.map((c, i) => `<td style="${CELULA}${i === 1 ? "" : ";white-space:nowrap"}${c.startsWith("R$ ") ? ";text-align:right" : ""}">${escapar(c)}</td>`).join("")
    + "</tr>").join("");
  const rodape = total
    ? `<tfoot><tr><td colspan="${ultima}" style="${CELULA};font-weight:bold;background:#eaf0f7">Total (${escapar(total.quantidade)})</td>`
      + `<td style="${CELULA};font-weight:bold;background:#eaf0f7;text-align:right;white-space:nowrap">${escapar(total.valor)}</td></tr></tfoot>`
    : "";
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;${FONTE}"><thead><tr>${cabeca}</tr></thead><tbody>${corpo}</tbody>${rodape}</table>`;
}

/**
 * Corpo em texto -> HTML. Linhas de título consecutivas (e o Total logo depois) viram uma tabela com as colunas do tipo;
 * o resto vira texto com quebras de linha. Tudo escapado (nada do texto vira tag).
 */
export function corpoParaHtml(corpo: string, tipo = "antecipacao"): string {
  const linhas = corpo.replace(/\r\n/g, "\n").split("\n");
  const blocos: string[] = [];
  let texto: string[] = [];
  const fecharTexto = () => {
    if (texto.length > 0) blocos.push(texto.map(escapar).join("<br>"));
    texto = [];
  };
  for (let i = 0; i < linhas.length; i++) {
    const primeira = lerCelulas(linhas[i], tipo);
    if (!primeira) {
      texto.push(linhas[i]);
      continue;
    }
    // Remove a linha em branco que antecede a tabela (o espaço fica por conta da margem da tabela).
    if (texto.length > 0 && texto[texto.length - 1].trim() === "") texto.pop();
    fecharTexto();
    const itens = [primeira];
    while (i + 1 < linhas.length && lerCelulas(linhas[i + 1], tipo)) itens.push(lerCelulas(linhas[++i], tipo) as string[]);
    const total = i + 1 < linhas.length ? lerLinhaTotal(linhas[i + 1]) : null;
    if (total) i++;
    blocos.push(`<div style="margin:10px 0 14px">${tabela(tipo, itens, total)}</div>`);
    // A linha em branco depois da tabela também sai.
    if (i + 1 < linhas.length && linhas[i + 1].trim() === "") i++;
  }
  fecharTexto();
  return `<div style="${FONTE}">${blocos.join("")}</div>`;
}

/** Antecipação (nome mantido para quem já usa). */
export const corpoSolicitacaoParaHtml = (corpo: string) => corpoParaHtml(corpo, "antecipacao");
