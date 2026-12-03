import { describe, expect, it } from "vitest";
import { auditarGuias, auditarNFe, type ItemNFe, type NFeSaida } from "./auditoria-nfe";

const item = (x: Partial<ItemNFe> = {}): ItemNFe => ({ cfop: "6108", ncm: "76109000", cst: "00", valorCentavos: 100_000, icmsProprioCentavos: 12_000, difal: null, ...x });
const difal = { vBCUFDest: 100_000, pFCPUFDest: 0, pICMSUFDest: 20, pICMSInter: 12, vFCPUFDest: 0, vICMSUFDest: 8_000 };
const nf = (x: Partial<NFeSaida> = {}): NFeSaida => ({
  chave: "5".repeat(44), numero: 1, emissao: "2026-05-10", situacao: "emitida", xmlAutorizado: true, ufEmitente: "MT", ufDestino: "PB",
  indFinal: 1, indIEDest: 9, destinatario: { documento: "00000000000191", nome: "Cliente", ieXml: null }, itens: [item()], ...x,
});
const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo).sort();

describe("auditoria de NF-e", () => {
  it("consumidor final não contribuinte sem DIFAL (casos 994/995/1259)", () => {
    expect(codigos(auditarNFe(nf()))).toEqual(["CONSUMIDOR_FINAL_SEM_DIFAL"]);
    expect(auditarNFe(nf({ itens: [item({ difal })] }))).toEqual([]);
  });
  it("operação interna e NF cancelada não geram achado de DIFAL", () => {
    expect(auditarNFe(nf({ ufDestino: "MT" }))).toEqual([]);
    expect(auditarNFe(nf({ situacao: "cancelada" }))).toEqual([]);
  });
  it("6908 e 6922 pedem classificação; nunca saem como 'sem DIFAL' silenciosamente", () => {
    const a = auditarNFe(nf({ itens: [item({ cfop: "6908" })] }));
    expect(codigos(a)).toEqual(["CFOP_REQUER_CLASSIFICACAO"]);
    const misto = auditarNFe(nf({ itens: [item({ cfop: "6922" }), item({ cfop: "6108" })] }));
    expect(codigos(misto)).toEqual(["CFOP_REQUER_CLASSIFICACAO", "CONSUMIDOR_FINAL_SEM_DIFAL"]);
  });
  it("cadastro × XML divergentes e contribuinte sem evidência (caso NF 373)", () => {
    const a = auditarNFe(nf({ indIEDest: 1, destinatario: { documento: "x", nome: "y", ieXml: "123" } }),
      { cadastro: { documento: "x", contribuinte: false, inscEstadual: null } });
    expect(codigos(a)).toEqual(["CONTRIBUINTE_SEM_EVIDENCIA", "DIVERGENCIA_CADASTRO_XML"]);
  });
  it("construtora não é presumida contribuinte: pede evidência", () => {
    const a = auditarNFe(nf({ indIEDest: 1, itens: [item({ cfop: "6101" })], destinatario: { documento: "x", nome: "Construtora", ieXml: "1", cnae: "4120400" } }));
    expect(codigos(a)).toEqual(["CONSTRUTORA_EXIGE_EVIDENCIA"]);
    const comEvid = auditarNFe(nf({ indIEDest: 1, destinatario: { documento: "x", nome: "C", ieXml: "1", cnae: "4120400" } }),
      { cadastro: { documento: "x", contribuinte: true, inscEstadual: "1", evidenciaContribuinte: "CCC 01/05/2026" } });
    expect(comEvid).toEqual([]);
  });
  it("DIFAL divergente do esperado (tolerância de 1 centavo)", () => {
    expect(auditarNFe(nf({ itens: [item({ difal })] }), { difalEsperadoCentavos: 8_001 })).toEqual([]);
    expect(codigos(auditarNFe(nf({ itens: [item({ difal })] }), { difalEsperadoCentavos: 9_000 }))).toEqual(["DIFAL_DIVERGENTE"]);
  });
  it("sem XML autorizado", () => {
    expect(codigos(auditarNFe(nf({ chave: null, xmlAutorizado: false, ufDestino: "MT" })))).toEqual(["SEM_XML_AUTORIZADO"]);
  });
  it("remessa 6116 sem venda futura vinculada e sem DIFAL", () => {
    const remessa = nf({ itens: [item({ cfop: "6116" })], chaveReferenciada: "9".repeat(44) });
    expect(codigos(auditarNFe(remessa))).toEqual(["CONSUMIDOR_FINAL_SEM_DIFAL", "REMESSA_SEM_DIFAL", "REMESSA_SEM_VENDA_FUTURA"]);
    const venda = nf({ chave: "9".repeat(44), itens: [item({ cfop: "6922" })] });
    const ok = auditarNFe({ ...remessa, itens: [item({ cfop: "6116", difal })] }, { vendasFuturas: new Map([[venda.chave!, venda]]) });
    expect(ok).toEqual([]);
  });
});

describe("auditoria de guias", () => {
  const notas = new Map([["A", nf({ chave: "A" })], ["C", nf({ chave: "C", situacao: "cancelada" })]]);
  it("guia sem nota e nota cancelada com guia", () => {
    const a = auditarGuias([
      { id: "1", chaveNfe: "A", valorCentavos: 1, situacao: "paga" },
      { id: "2", chaveNfe: null, valorCentavos: 1, situacao: "pendente" },
      { id: "3", chaveNfe: "C", valorCentavos: 1, situacao: "pendente" },
      { id: "4", chaveNfe: "C", valorCentavos: 1, situacao: "cancelada" },
    ], notas);
    expect(a.map((x) => [x.codigo, x.chave])).toEqual([["GUIA_SEM_NOTA", "guia:2"], ["NOTA_CANCELADA_COM_GUIA", "guia:3"]]);
  });
});
