# Fase 0: questionário técnico ao suporte Consistem

Para: suporte Consistem (chamado novo; o chamado 621778 foi encerrado só com a FAQ 151013). Preparado em 02/12/2026.
**Ainda não enviado**: o envio depende do Alan.

**O que já sabemos** (não perguntar de novo; fonte: `docs/modulos/comercial-pedidos.md` e as sondagens de 19/10/2026):
- API REST em `https://erp.neoformas.com.br/api`: token do CSMEN050 no header `Authorization`, sem "Bearer"; header `empresa`.
- Paginação por `continuationToken`; limite de taxa com resposta 429. Swagger ao vivo em `/api/resources/documents`.
- `notaFiscalSaida`: situação 2 = emitida, 3 = cancelada.
- `notaFiscalXML` e `danfeNotaFiscal` são consultados por `dataEmissao` + `codNota` e devolvem base64. O `{id}` de `notaFiscalSaida/{id}` é a chave de acesso.
- NF sem chave retorna "Índice do arquivo não encontrado". Na amostra, 83 de 190 NFs tinham chave.
- `cliente` traz `inscEstadual` e `clienteEquipContri`.
- Não existe filtro "alterado desde".

---

## Bloco P: perguntas que bloqueiam a Fase 2 (critério C6)

**P1. XML autorizado.** Por quanto tempo o XML (com protocolo) fica disponível em `notaFiscalXML`?
- Há limite de retenção?
- As NFs emitidas antes da "Virada Fiscal" (06/04/2026) e as de 08/2025 a 03/2026 estão lá?

**P2. Por que 107 de 190 NFs não tinham chave.** São NFs não transmitidas, de outro modelo (NFS-e, ND), de outra série ou importadas
na implantação?
- Qual campo da `notaFiscalSaida` distingue esses casos?

**P3. Notas importadas do Sankhya.** As NFs do período anterior (09/2023 a 07/2025) foram importadas para o Consistem?
- Se sim, o XML original veio junto?
- Se não, há algum arquivo da migração com elas?

**P4. DIFAL por item.** A `notaFiscalSaida` (ou outro endpoint) devolve por item `vBCUFDest`, `pFCPUFDest`, `pICMSUFDest`,
`pICMSInter`, `vICMSUFDest` e `vFCPUFDest`? Ou só pelo XML?
- Em que tela ou parâmetro o Consistem define o **método de cálculo** (base única ou dupla) e a **alíquota interna por UF e NCM**?
- Existe tabela de FCP por UF e NCM?

**P5. indIEDest e indFinal.** De onde o Consistem tira `indIEDest` e `indFinal` na emissão: do cadastro do cliente
(`clienteEquipContri`), da natureza de operação ou do CFOP?
- Há validação contra o CCC/SINTEGRA?

**P6. Alterações depois da emissão.** Como identificar NF cancelada, carta de correção ou NF complementar depois da emissão, sem
filtro "alterado desde"?
- Existe evento, log ou campo de data de alteração?

## Bloco Q: perguntas que afetam a Fase 3 em diante

**Q1. PIS/COFINS e exclusão judicial.** Onde se configura a exclusão do ICMS-DIFAL da base de PIS/COFINS por decisão judicial?
- Por item (C170/C175) ou por ajuste (M215/M615)?
- O registro 1010 é gerado?
- (A FAQ 151013 não responde se a configuração vale para o DIFAL ou só para o ICMS próprio.)

**Q2. EFD-Contribuições e EFD ICMS/IPI.** A API (ou um relatório exportável) devolve os arquivos SPED gerados pelo Consistem, com
a versão transmitida e as retificadoras?

**Q3. GNRE.** O Consistem gera GNRE (arquivo de lote ou web service)?
- Guarda o número da guia e o vínculo com a NF?
- Há endpoint de consulta?

**Q4. Remessa de venda futura.** Na remessa 6116/6117 de uma venda 6922, o grupo `ICMSUFDest` é preenchido automaticamente?

**Q5. Títulos de imposto.** Uma GNRE pode virar título em Contas a pagar pela API (`/contasPagar`) com vínculo à NF?

**Q6. Limite de taxa.** Qual é o limite oficial de requisições (por minuto ou por dia) para uma carga de cerca de 1.500 XMLs, de
08/2025 até hoje?

---

## Respostas

| # | Resposta | Data | Quem respondeu | Situação |
|---|---|---|---|---|
| P1 | | | | a perguntar |
| P2 | | | | a perguntar |
| P3 | | | | a perguntar |
| P4 | | | | a perguntar |
| P5 | | | | a perguntar |
| P6 | | | | a perguntar |
| Q1–Q6 | | | | a perguntar |

Enquanto P1–P3 não forem respondidas, é possível fazer, **só leitura e só depois de autorização**, uma sondagem de
`notaFiscalXML` por mês, de 08/2025 a 11/2026, contando quantas NFs devolvem XML. A sondagem não grava nada.
