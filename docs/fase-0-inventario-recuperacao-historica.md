# Fase 0: inventário para a recuperação histórica (PIS/COFINS sobre o DIFAL)

Período de trabalho: **03/2021 a 08/2026** (66 competências). O termo inicial exato depende da resposta J-2. Daqui em diante a
exclusão é corrente: 09 a 12/2026. Método e estados do crédito: PLAN §12.

Todo valor neste documento é **estimativa (E)** até passar por `apurado` → `validado_contador` → `validado_juridico`.

## 1. Sistemas por período

As datas vêm de e-mails e ainda precisam ser confirmadas (D-6).

| Período provável | Emissor de NF-e | Escrituração | Escritório contábil | Fonte de XML | Situação |
|---|---|---|---|---|---|
| 03/2021 – 08/2023 | "sistema anterior" (nome a confirmar) | a confirmar | Opinião Contábil (cerca de 2021) e outros | escritório antigo, backup local ou e-mail de envio ao cliente | **desconhecido** |
| 09/2023 – cerca de 07/2025 | Sankhya (virada em 15/09/2023) | Sankhya / escritório | Suporte Empresarial (cerca de 2024–2025) | Sankhya (contrato ativo?) ou exportação | **desconhecido** |
| cerca de 08/2025 – hoje | Consistem (saldos em 11/08/2025) | Consistem, com "Virada Fiscal" em 06/04/2026 | AMC (2026) | API `notaFiscalXML` + Vigilância (`notas_saida` desde 01/08/2025) | **parcial** (só NFs com chave; P1–P3) |

## 2. Fontes por competência e o que cada uma prova

| Fonte | Prova | Quem tem | Uso |
|---|---|---|---|
| XML da NF-e (`ICMSUFDest`) | DIFAL **destacado** por item e NF | emissor / escritório | base da exclusão (se J-4 = destacado) |
| GNRE + comprovante | DIFAL **recolhido** | financeiro / contador | base alternativa (J-4) e conferência |
| Parcelamentos e notificações estaduais (PB 00188852, CE NR-2026-004351) | DIFAL pago em atraso | Alan | entra ou não conforme J-6 |
| EFD ICMS/IPI (C100, C101, E300–E316) | DIFAL escriturado por NF e UF | contador | elo NF ↔ apuração por UF |
| EFD-Contribuições (C170/C175, M210/M610, M215/M615) | base de PIS/COFINS **como foi declarada** | contador | prova de que o DIFAL entrou na base |
| DCTF/DCTFWeb | débito confessado | contador | limite do indébito |
| DARF | **pagamento** de PIS/COFINS | financeiro | data e limite da SELIC; teto do indébito |
| PER/DCOMP | créditos já usados | contador | evitar duplicidade |

## 3. Conciliação (por competência)

```
XML (Σ vICMSUFDest + vFCPUFDest, por UF)
  ⇄ EFD ICMS/IPI (C101 / E310 por UF)                 → diferença = NF fora do SPED ou SPED retificado
  ⇄ GNRE paga (por NF / por UF)                        → diferença = destacado ≠ recolhido (J-4) ou guia faltante (R5)
EFD-Contribuições: receita na base (C170/C175) inclui o DIFAL?
  → indébito estimado = DIFAL incluído × (1,65% + 7,6%)  [alíquotas a confirmar por regime, B6/B7]
  ⇄ DCTF/DCTFWeb ⇄ DARF pago                           → indébito ≤ PIS/COFINS efetivamente pago na competência
  − exclusões de outras ações na mesma competência (ICMS próprio, ICMS-ST; R10)
  − créditos já compensados (PER/DCOMP)
= valor por competência → SELIC desde cada DARF
```

**Regras de bloqueio:** a competência fica `pendente` se faltar qualquer uma destas fontes: XML ou EFD ICMS, EFD-Contribuições ou DARF.
Não se preenche lacuna por média nem por proporção sem decisão escrita do contador.

## 4. Matriz de cobertura (preencher)

**Legenda:** ✔ recebido e conferido · ◐ parcial · ✖ faltando · ? fonte desconhecida.

| Ano | XML | GNRE | EFD ICMS | EFD-Contrib. | DCTF/Web | DARF | Regime (B6) |
|---|---|---|---|---|---|---|---|
| 2021 (03–12) | ? | ? | ✖ | ✖ | ✖ | ✖ | ? |
| 2022 | ? | ? | ✖ | ✖ | ✖ | ✖ | ? |
| 2023 | ? | ◐ (desde 09/2023, lista de 63) | ✖ | ✖ | ✖ | ✖ | ? |
| 2024 | ? | ◐ | ✖ | ✖ | ✖ | ✖ | ? |
| 2025 | ◐ (desde 08/2025, na Vigilância) | ◐ (falta NF 887) | ✖ | ✖ | ✖ | ✖ | ? |
| 2026 (01–08) | ◐ | ◐ (até 02/2026) | ✖ | ✖ | ✖ | ✖ | ? |

Situação em 02/12/2026: o único dado em mãos é a lista de 63 GNREs (R$ 1.476.669,51, de 09/2023 a 02/2026), **comprovadamente
incompleta** (R5). Antes de 09/2023 não há nenhum dado.

## 5. Arquivos SPED grandes

O leitor de EFD atual (`fis_efd_*`) lê só os blocos E110/E520/M200/M600/1100/1500, com limite de 9 MB na tela, 10 MB na action e
20 MB no bucket. Para 66 meses de EFD com bloco C:

- **Leitura em fluxo por linha.** O SPED é texto `|REG|...|`, e só os registros necessários são guardados: 0000, 0150, C100, C101,
  C170, C175, C190, E300–E316, M210, M215, M610, M615, 1010.
- **Upload direto no Storage** (URL assinada, sem passar pela server action) e leitura numa Edge Function ou num script local.
  Subir o limite do bucket só para este uso.
- **Hash do arquivo + recibo + indicador de retificadora**, para não importar duas vezes e manter só a última versão transmitida.
- **Teste de volume** antes da carga: um mês real do maior arquivo, medindo tempo e memória.

Isso é desenho da F6. Nada é implementado na Fase 0.

## 6. Estimativa (E): só ordem de grandeza

R$ 1.476.669,51 (63 GNREs) × 9,25% ≈ **R$ 136,6 mil sem SELIC**.

Limites da estimativa:
- fica **abaixo** do real, porque faltam 03/2021 a 08/2023 e há NFs sem GNRE;
- pode ficar **acima** do real se houver competências no Simples ou no Presumido (J-7), se o critério for o destacado com destaque
  zerado (J-4), ou se houver sobreposição com outras ações (R10).

**Não é crédito.** Não usar em orçamento nem em contabilidade.
