# Fase 0: painel de pendências (contador, jurídico, Consistem)

Fonte única de acompanhamento. Nada aqui foi enviado a terceiros. **Não há resposta registrada para nenhum item** (situação
em 02/12/2026).

**Como usar**
- Atualize a linha quando chegar uma resposta e acrescente uma linha no histórico (§5).
- Os textos completos das perguntas estão em `fase-0-checklist-contador.md`, `fase-0-perguntas-juridico.md` e
  `fase-0-questionario-consistem.md`.

**Versão no sistema (preparada, não carregada).** Cada linha vira uma `fis_tarefas` do Fiscal, que já existe na 0201 e foi
reaproveitada sem tabela nova:
- tipo `solicitacao_documento` quando a pendência pede arquivo, `tarefa` nos demais casos;
- título no formato "[A3] …";
- prazo, quando houver;
- resposta e histórico em `fis_comentarios` e auditoria;
- documentos em `fis_documentos_vinculos` (alvo `tarefa`);
- a tarefa aparece na Central de Gestão.

Carregar isso grava em produção e por isso **depende de autorização do Alan**. A tabela não tem campo de prioridade, então a
prioridade vai na descrição.

**Legendas**
- Situação: `a enviar` → `enviada` → `respondida parcial` → `respondida` → `conferida`.
- Prioridade: **P0** (risco financeiro ou prazo imediato), **P1** (bloqueia uma fase), **P2** (demais).

---

## 1. Proteção operacional imediata

O sistema organiza estes casos, mas não decide por ninguém: contestação, REFIS, pagamento e classificação são decisão humana.

| Código | Descrição | Responsável | Prior. | Aberta em | Prazo | Situação | Documentos | Resposta |
|---|---|---|---|---|---|---|---|---|
| U2 / C16 | NF 887, CE, DIFAL R$ 38.280,00 (notificação NR-2026-004351). Houve GNRE? Contestar ou aderir ao REFIS 2026? | Alan + contador | P0 | 21/11/2026 | contestação: 10 dias da notificação (**provavelmente vencido**); REFIS: prazo da Lei CE 19.915/2026 não lido | a enviar | e-mail SEFAZ-CE de 21/11/2026 + planilha anexa (chave 51250517209767000128550010000008871224545600) | — |
| U3 | Parcelamento DIFAL PB (Notificação 00188852/2026): principal R$ 838.400,00, 60 parcelas; 1ª paga em 13/10/2026. A DAR de cada mês é pedida por e-mail a parcelamento.gr1@sefaz.pb.gov.br | Alan | P0 | 14/10/2026 | mensal (vencimento de cada parcela **não registrado**: conferir no termo de parcelamento) | em andamento | termo assinado e comprovante (e-mail de 13/10/2026) | aprovado pela SEFAZ-PB em 14/10/2026 |
| U4 / C12 | Possível ST no PA para NCM 7308.40.00 e 7610 | Contador | P0 | 02/12/2026 | antes da próxima NF para o PA | a enviar | — | — |
| U6 | Conferência manual de toda NF interestadual a consumidor final antes da expedição (até a F3 existir) | Alan / faturamento | P0 | 02/12/2026 | contínuo | a combinar | — | — |
| U1 / A1–A3 | Exclusão judicial corrente do DIFAL no PIS/COFINS em 09, 10 e 11/2026 | Contador | P0 | 02/12/2026 | **25/12/2026** (vencimento da competência 11/2026) | a enviar | sentença (e-mail de 21/09/2026) | — |

## 2. Contador (`fase-0-checklist-contador.md`)

| Código | Descrição | Prior. | Aberta em | Prazo | Situação |
|---|---|---|---|---|---|
| A1, A2 | Exclusão aplicada em 09 e 10/2026? Como, valor, EFD, recibo | P0 | 02/12/2026 | 25/12/2026 | a enviar |
| A3 | Orientação para 11/2026 | P0 | 02/12/2026 | 25/12/2026 | a enviar |
| A4 | Registro 1010/1011 | P1 | 02/12/2026 | — | a enviar |
| A5 | Exclusão do ICMS próprio desde quando | P1 | 02/12/2026 | — | a enviar |
| B6 | Regime tributário por ano (2021–2026) | P1 | 02/12/2026 | — | a enviar |
| B7 | PIS/COFINS cumulativo ou com alíquota diferenciada | P1 | 02/12/2026 | — | a enviar |
| B8 | Escritório e guarda de arquivos por período | P1 | 02/12/2026 | — | a enviar |
| C9 | Matriz das 15 UFs prioritárias (alíquota, FCP, método, divisor, código de receita) | P1 (F1/F4) | 02/12/2026 | — | a enviar |
| C10 | Método atual de cálculo da guia | P1 | 02/12/2026 | — | a enviar |
| C11 | NCM por família de produto | P1 | 02/12/2026 | — | a enviar |
| C12 | ST no PA | P0 | 02/12/2026 | antes da próxima NF para o PA | a enviar |
| C13 | Critério e evidência de contribuinte (construtoras; caso NF 373) | P1 (F3) | 02/12/2026 | — | a enviar |
| C14 | 6922 → 6116/6117 e 6908 | P1 (F3) | 02/12/2026 | — | a enviar |
| C15 | Inscrição de substituto por UF (D-10) | P2 | 02/12/2026 | — | a enviar |
| C16 | NF 887 (CE) | P0 | 02/12/2026 | ver §1 | a enviar |
| D17 | EFD-Contribuições + retificadoras + recibos, 03/2021–08/2026 | P1 (F6) | 22/09/2026 | — | enviada, sem resposta |
| D18 | EFD ICMS/IPI + recibos | P1 | 02/12/2026 | — | a enviar |
| D19 | DCTF/DCTFWeb + recibos | P1 | 22/09/2026 | — | enviada, sem resposta |
| D20 | DARFs PIS/COFINS | P1 | 22/09/2026 | — | enviada, sem resposta |
| D21 | PER/DCOMPs e compensações | P1 | 02/12/2026 | — | a enviar |
| D22 | XMLs de saída antes do Consistem | P1 | 02/12/2026 | — | a enviar |
| D23 | Razão contábil | P2 | 22/09/2026 | — | enviada, sem resposta |
| D24 | Memórias de cálculo das guias | P2 | 02/12/2026 | — | a enviar |
| D25 | Tratamento contábil do crédito | P2 | 22/09/2026 | — | enviada, sem resposta |

Os itens "enviada em 22/09/2026" referem-se ao e-mail daquele dia com a sentença, conforme o checklist. Conferir se o
pedido foi feito exatamente nesses termos.

## 3. Jurídico (`fase-0-perguntas-juridico.md`)

| Código | Descrição | Prior. | Aberta em | Situação |
|---|---|---|---|---|
| J-1 | Trânsito em julgado + certidão | P0 | 02/12/2026 (assunto já tratado em 21–22/09/2026) | a enviar |
| J-2 | Termo inicial (12, 13 ou 17/03/2021; data do pagamento ou competência) | P1 | 02/12/2026 | a enviar |
| J-3 | Competências entre o ajuizamento e a tutela | P1 | 02/12/2026 | a enviar |
| J-4 | DIFAL destacado × recolhido (casos 994, 995 e 1259) | P1 | 02/12/2026 | a enviar |
| J-5 | FCP | P1 | 02/12/2026 | a enviar |
| J-6 | Alcance (não contribuinte; DIFAL de parcelamento ou REFIS) | P1 | 02/12/2026 | a enviar |
| J-7 | Regime (Simples ou Presumido no período) | P1 | 02/12/2026 | a enviar |
| J-8 | Modalidade (compensação × precatório) | P2 | 02/12/2026 | a enviar |
| J-9 | Rito e formato da liquidação | P2 | 02/12/2026 | a enviar |
| J-10 | Ações paralelas (1042881, 1042897) | P1 | 02/12/2026 | a enviar |
| J-11 | Modulação do Tema 1.372 | P2 | 02/12/2026 | a enviar |
| J-12 | Tutela e apuração corrente; provisão | P0 | 02/12/2026 | a enviar |
| J-13 | Custas e sucumbência | P2 | 02/12/2026 | a enviar |
| J-14 | Cobranças estaduais (PB, CE, MG/MS) | P2 | 02/12/2026 | a enviar |

Responsável: escritório jurídico (área tributária). Prazo: nenhum informado.

## 4. Consistem (`fase-0-questionario-consistem.md`)

| Código | Descrição | Prior. | Aberta em | Situação |
|---|---|---|---|---|
| P1 | Retenção do XML na API | P1 (F2) | 02/12/2026 | a enviar |
| P2 | NFs sem chave (107 de 190) | P1 | 02/12/2026 | a enviar |
| P3 | Notas importadas do Sankhya | P1 | 02/12/2026 | a enviar |
| P4 | DIFAL por item; onde se configura o método e a alíquota | P1 | 02/12/2026 | a enviar |
| P5 | Origem de indIEDest e indFinal | P1 (F3) | 02/12/2026 | a enviar |
| P6 | Alterações depois da emissão | P1 | 02/12/2026 | a enviar |
| Q1 | Exclusão judicial no PIS/COFINS (C170/M215, 1010) | P0 | 02/12/2026 | a enviar (o chamado 621778 só devolveu a FAQ 151013) |
| Q2 | SPEDs pela API ou relatório | P2 | 02/12/2026 | a enviar |
| Q3 | GNRE no Consistem | P2 | 02/12/2026 | a enviar |
| Q4 | ICMSUFDest na remessa 6116/6117 | P1 | 02/12/2026 | a enviar |
| Q5 | GNRE como título em Contas a pagar | P2 | 02/12/2026 | a enviar |
| Q6 | Limite oficial de requisições | P2 | 02/12/2026 | a enviar |

Responsável: suporte Consistem (chamado a abrir). Prazo: nenhum informado.

## 5. Histórico de alterações

| Data | Código | Alteração | Por |
|---|---|---|---|
| 02/12/2026 | todos | Painel criado a partir dos documentos da Fase 0 | Claude (sessão de planejamento) |
