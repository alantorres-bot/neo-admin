import { describe, expect, it } from "vitest";
import { corpoParaHtml, corpoSolicitacaoParaHtml } from "../../../../supabase/functions/_shared/akf-email";
import { cnpjFormatado, diasProrrogados, diferencaRepasse, montarEmailBaixaBoleto, montarEmailProrrogacao, montarEmailRepasse, type ItemRepasse } from "./comunicacao";

describe("cnpjFormatado e diasProrrogados", () => {
  it("formata CNPJ/CPF e conta os dias", () => {
    expect(cnpjFormatado("12345678000199")).toBe("12.345.678/0001-99");
    expect(cnpjFormatado("123.456.789-01")).toBe("123.456.789-01");
    expect(cnpjFormatado(null)).toBe("—");
    expect(diasProrrogados("2026-11-30", "2026-12-30")).toBe(30);
  });
});

describe("montarEmailProrrogacao (caso real de 11/11/2026: tabela atual × novo e pedido de encargos)", () => {
  const base = {
    data: "2026-11-11", hora: 9, tratamento: "André/Kayza", unidade: "matriz" as const,
    motivo: "condição comercial negociada com o cliente", cancelarBoleto: true,
  };
  it("um título: assunto com o cliente, tabela, motivo, boleto e pedido de encargos; termina em Atenciosamente,", () => {
    const e = montarEmailProrrogacao({ ...base, itens: [{ documento: "1001350", cliente: "FORTE CONSTRUTORA LTDA", cnpj: "12345678000199", vencimento: "2026-11-15", vencimentoNovo: "2026-12-01", valorCentavos: 4_250_000, parte: false }] });
    expect(e.assunto).toBe("Prorrogação NF 1001350 - FORTE");
    expect(e.corpo).toBe([
      "André/Kayza,", "", "Bom dia!", "", "Favor prorrogar o título abaixo (Matriz):", "",
      "NF 1001350 | FORTE CONSTRUTORA LTDA | CNPJ 12.345.678/0001-99 | Venc. 15/11/2026 | Novo venc. 01/12/2026 | R$ 42.500,00",
      "Total: R$ 42.500,00 (1 título)", "",
      "Motivo: condição comercial negociada com o cliente.",
      "Favor cancelar o boleto atual e emitir novo com o novo vencimento.", "",
      "Por gentileza, confirmem a prorrogação e informem os eventuais encargos.", "", "Atenciosamente,",
    ].join("\n"));
    // nenhum valor de encargo é calculado
    expect(e.corpo).not.toMatch(/juros|multa|custas de R\$/i);
  });
  it("vários títulos: assunto com a data, OBS de parte e justificativa, sem pedido de boleto", () => {
    const e = montarEmailProrrogacao({ ...base, cancelarBoleto: false, unidade: "contagem", itens: [
      { documento: "4100", cliente: "A", cnpj: null, vencimento: "2026-11-15", vencimentoNovo: "2026-12-15", valorCentavos: 100, parte: true },
      { documento: "4101", cliente: "B", cnpj: null, vencimento: "2026-11-15", vencimentoNovo: "2026-12-15", valorCentavos: 200, parte: false, justificativa: "cliente sem boleto" },
    ] });
    expect(e.assunto).toBe("PRORROGAÇÕES - 11/11/2026");
    expect(e.corpo).toContain("Favor prorrogar os títulos abaixo (Filial Contagem):");
    expect(e.corpo).not.toContain("cancelar");
    expect(e.corpo).toContain("OBS 01 - NF 4100 - Prorrogar só a parte antecipada (R$ 1,00).\nOBS 02 - NF 4101 - cliente sem boleto.");
  });
  it("o HTML vira tabela com as 6 colunas e o total no rodapé", () => {
    const e = montarEmailProrrogacao({ ...base, itens: [{ documento: "1", cliente: "X", cnpj: null, vencimento: "2026-11-15", vencimentoNovo: "2026-12-01", valorCentavos: 100, parte: false }] });
    const html = corpoParaHtml(e.corpo, "prorrogacao");
    expect(html).toContain(">Novo vencimento</th>");
    expect(html).toContain(">01/12/2026</td>");
    expect(html).toContain('colspan="5"');
    expect(html).not.toContain("Novo venc.");
  });
});

describe("montarEmailRepasse (o que a AKF perguntava: a que nota se refere o PIX)", () => {
  const itens: ItemRepasse[] = [
    { documento: "002109", cliente: "CLIENTE R", cnpj: "12345678000199", valorTituloCentavos: 2_000_000, dataDeposito: "2026-04-15", valorRecebidoCentavos: 2_000_000, pendenteCentavos: 0 },
    { documento: "002110", cliente: "CLIENTE S", cnpj: null, valorTituloCentavos: 3_000_000, dataDeposito: "2026-04-16", valorRecebidoCentavos: 2_482_245, pendenteCentavos: 517_755, observacao: "saldo será prorrogado para 11/05" },
  ];
  const base = { itens, data: "2026-04-17", hora: 15, tratamento: "André/Kayza", unidade: "matriz" as const, conta: "BB MATRIZ", pedidoIsencao: false };

  it("assunto com data e valor; tabela; parcial com saldo; total igual ao repasse sem OBS de diferença", () => {
    const e = montarEmailRepasse({ ...base, valorRepasseCentavos: 4_482_245 });
    expect(e.assunto).toBe("REPASSE - 17/04/2026 - R$ 44.822,45");
    expect(e.corpo).toContain("Segue a identificação do repasse de R$ 44.822,45 de 17/04/2026 (conta BB MATRIZ), referente aos títulos abaixo, recebidos diretamente pela Neo (Matriz):");
    expect(e.corpo).toContain("NF 002110 | CLIENTE S | CNPJ — | Título R$ 30.000,00 | Depósito 16/04/2026 | Pendente R$ 5.177,55 | R$ 24.822,45");
    expect(e.corpo).toContain("Total: R$ 44.822,45 (2 títulos)");
    expect(e.corpo).toContain("OBS 01 - NF 002110 - Recebimento parcial; saldo de R$ 5.177,55 segue em aberto.\nOBS 02 - NF 002110 - saldo será prorrogado para 11/05.");
    expect(e.corpo).not.toContain("menor");
    expect(e.corpo.endsWith("\n\nAtenciosamente,")).toBe(true);
  });
  it("caso real de 17/04/2026 (planilha 44.822,45 × repasse 42.654,49): a diferença vai explicada e com o pedido de isenção", () => {
    expect(diferencaRepasse(itens, 4_265_449)).toBe(-216_796);
    const e = montarEmailRepasse({ ...base, valorRepasseCentavos: 4_265_449, justificativaDiferenca: "tarifa e IOF descontados conforme combinado", pedidoIsencao: true });
    expect(e.corpo).toContain("OBS 01 - Repasse R$ 2.167,96 menor que o total recebido: tarifa e IOF descontados conforme combinado.");
    expect(e.corpo).toContain("Solicitamos, por gentileza, a isenção de juros e multa dos títulos acima.");
  });
  it("o HTML tem as 7 colunas e o rodapé com o total recebido", () => {
    const html = corpoParaHtml(montarEmailRepasse({ ...base, valorRepasseCentavos: 4_482_245 }).corpo, "repasse");
    expect(html).toContain(">Data do depósito</th>");
    expect(html).toContain(">16/04/2026</td>");
    expect(html).toContain('colspan="6"');
    expect(html).toContain("R$ 44.822,45</td></tr></tfoot>");
  });
});

describe("corpoParaHtml continua igual para a antecipação", () => {
  it("antecipação: 4 colunas; linha de prorrogação não vira tabela no tipo errado", () => {
    const corpo = "x\n\nNF 1 | CLI | Venc. 20/10/2026 | R$ 1,00\nTotal: R$ 1,00 (1 título)\n\nAtenciosamente,";
    expect(corpoSolicitacaoParaHtml(corpo)).toContain('colspan="3"');
    expect(corpoParaHtml(corpo, "prorrogacao")).not.toContain("<table");
  });
});

describe("montarEmailBaixaBoleto (título não pago que vai a cartório)", () => {
  const base = { data: "2026-12-09", hora: 15, tratamento: "André/Kayza", unidade: "matriz" as const };
  const item = { documento: "Z00018E", cliente: "CONSTRUTORA MASSARANDUBA LTDA", cnpj: "12345678000199", vencimento: "2026-10-06", valorCentavos: 21_000_000, parte: false };
  it("um título: pede a baixa, diz que vai a cartório, pede confirmação; vira tabela de 5 colunas no HTML", () => {
    const e = montarEmailBaixaBoleto({ ...base, itens: [item] });
    expect(e.assunto).toBe("Baixa de boleto NF Z00018E - CONSTRUTORA");
    expect(e.corpo).toBe([
      "André/Kayza,", "", "Boa tarde!", "",
      "Favor baixar o boleto do título abaixo (Matriz), que não foi pago pelo cliente e será encaminhado a cartório:", "",
      "NF Z00018E | CONSTRUTORA MASSARANDUBA LTDA | CNPJ 12.345.678/0001-99 | Venc. 06/10/2026 | R$ 210.000,00",
      "Total: R$ 210.000,00 (1 título)", "",
      "Por gentileza, confirmem a baixa.", "", "Atenciosamente,",
    ].join("\n"));
    const html = corpoParaHtml(e.corpo, "boleto");
    expect(html).toContain("<th");
    expect(html).toContain('colspan="4"');
    expect(html).toContain(">12.345.678/0001-99<");
  });
  it("vários títulos: assunto com a data, OBS da parte antecipada e observação geral", () => {
    const e = montarEmailBaixaBoleto({ ...base, unidade: "contagem", observacao: "cliente sem retorno desde outubro", itens: [item, { ...item, documento: "4100", valorCentavos: 5_000, parte: true }] });
    expect(e.assunto).toBe("BAIXA DE BOLETOS - 09/12/2026");
    expect(e.corpo).toContain("Favor baixar os boletos dos títulos abaixo (Filial Contagem), que não foram pagos pelo cliente e serão encaminhados a cartório:");
    expect(e.corpo).toContain("OBS 01 - NF 4100 - Baixar o boleto da parte antecipada (R$ 50,00).");
    expect(e.corpo).toContain("OBS 02 - cliente sem retorno desde outubro.");
    expect(e.corpo.endsWith("Por gentileza, confirmem a baixa de cada um.\n\nAtenciosamente,")).toBe(true);
  });
});
