# Planejamento — Evolução da Central AKF (operações e comunicações)

Status: Fases 1a, 1b e 1c **implementadas no branch `financeiro/central-akf` em 01/12/2026** (sem commit, migration em produção ou publicação). Ver `docs/modulos/financeiro-akf.md`, seção 14. Proposta original de 27/11/2026 abaixo.
Base: leitura do módulo `financeiro.akf` (código idêntico na `main` e neste branch) e do histórico de e-mails com
`@akfsec.com.br` na caixa do Alan (≈370 conversas desde 2023; ≈160 nos últimos 12 meses).

Confidencialidade: os exemplos abaixo citam data, tipo e o padrão da conversa. Nomes de clientes e valores só aparecem
quando já constam da especificação do módulo ou quando são necessários para entender o problema.

---

## 1. Diagnóstico da aplicação atual

### 1.1 O que existe (Fases 1 e 2 do módulo, `docs/modulos/financeiro-akf.md`)

| Peça | Onde | O que faz |
|---|---|---|
| Carteira AKF | `app/(plataforma)/financeiro/akf/page.tsx` | Cartões Na AKF · A vencer · Vencidos · Disponíveis; visões com busca e paginação; filtro Matriz/Filial Contagem |
| Regra "na AKF" | `supabase/functions/_shared/akf.ts` (`abertoNaAkf`, `vencidoNaAkf`, `disponivelParaAntecipar`) | Na AKF = `cedido` **ou** portador `998`. Disponível = a vencer, fora da AKF, sem contestação, estágio antecipável |
| Portador manda no cedido | migration 0112, gatilho em `rec_titulos` | Entrou no 998 → cedido; saiu → volta à régua de Recebíveis. Marcação manual `akf_marcar_cedido` |
| Antecipação parcial | 0113 + 0186, `akf_desdobramentos`, `akf_vw_valor_restante` | Parte na AKF com valor/vencimento próprios; resto segue com a Neo |
| Conferência com a planilha da AKF | `akf/conferencia/`, `lib/modulos/financeiro/akf/conciliacao.ts` | Cruza `RECEBIVEIS - AKF.xlsx` com a carteira (cliente + valor + vencimento) e corrige em lote |
| Solicitar antecipação | `akf/solicitar/`, `akf/solicitacoes/`, migration 0130/0133 | Seleção → `akf_operacoes` + `akf_operacao_titulos` (cópia imutável) → rascunho no Gmail → status *solicitada* |
| E-mail | `lib/modulos/financeiro/akf/solicitacao.ts` (texto) + `_shared/akf-email.ts` (HTML com tabela) | Assunto, saudação por hora de Cuiabá, tratamento "André/Kayza", OBS numeradas, "Atenciosamente," |
| Rascunho | Edge `akf-rascunho-gmail` + `_shared/gmail.ts` | `drafts.create` (escopo `gmail.compose`), Para = contatos da contraparte AKF com finalidade "akf", Cc = `financeiro.akf.copia`. **Caixa fixa** (`GMAIL_REMETENTE`) |
| Histórico do título | `interacoes` (`akf_solicitacao`, `akf_solicitacao_rascunho`, `akf_solicitacao_cancelada`) | Cada passo aparece na ficha do título em Recebíveis |
| Atividades | `fin_atividades` (0179) | "Solicitou/Cancelou antecipação à AKF" no painel de atividades |
| Prova | `fn_bloquear_delete`, `fn_auditoria`, "excluir da lista" só para cancelada (0133) | Nada é apagado; tudo auditado |

### 1.2 Peças do núcleo e de outros módulos que servem à Central

- **Gmail por usuário** (`gmail_contas`, Edge `nucleo-gmail-conectar`, migration 0153): o rascunho pode nascer na caixa de
  **quem prepara** (hoje usado pelo kit da Filial). A AKF ainda usa a caixa fixa.
- **`_shared/gmail.ts` já monta anexos** (`montarMime({ anexos })`): comprovantes do Storage podem ir no rascunho.
- **"Marcar como enviado"** depois do envio manual: padrão já existe (`rec_kit_marcar_enviado`, 0153).
- **Anexos** (`anexos`, bucket privado, `lib/nucleo/anexos.ts`), **pendências** (Fila do dia), **auditoria**, **interacoes**.
- **Evidência de pagamento do Consistem** em `rec_titulos` (`consistem_pago_em`, `consistem_valor_pago`, 0184): a
  sincronização já sabe quando um título — inclusive cedido — foi baixado no ERP.
- **CNPJ do cliente**: `contrapartes.documento`.
- **Unidade**: `rec_titulos.unidade` (`matriz`/`contagem`); usuário de unidade restrita já não entra na AKF
  (`tem_acesso_modulo`, 0152/0158).

### 1.3 Limitações atuais relevantes

1. `akf_operacoes` só conhece **antecipação** (status `rascunho → solicitada | cancelada`). Não há tipo de operação nem
   registro do que a AKF respondeu.
2. O rascunho sai sempre da mesma caixa; parte das comunicações reais sai de `financeiro@` (Karina).
3. Não existe registro de **dinheiro recebido pela Neo de título da AKF** nem de **repasse**.
4. O app não lê respostas: o escopo é `gmail.compose` (cria rascunho; não lê caixa de entrada).
5. Não há como saber pelo app se o rascunho foi enviado (só a pessoa sabe).

---

## 2. Análise do histórico de e-mails com a AKF

### 2.1 Como foi feita
Busca no Gmail do Alan por `akfsec.com.br` (enviados e recebidos), leitura completa de ~20 conversas representativas de
cada padrão e contagem aproximada por assunto nos últimos 12 meses. Anexos não foram abertos (a maioria são prints do
Consistem colados no corpo, PDFs de NF, boletos e comprovantes).

### 2.2 Padrões encontrados

**A. Antecipação (já automatizada)** — ≈150 conversas/ano. Hoje sai do app (ex.: "ANTECIPAÇÕES - 23/11/2026", tabela
Documento/Cliente/Vencimento/Valor, OBS "sem boleto"). Variante ainda manual: **encaminhar as faturas da Filial MG**
("Fwd: FATURAS MG - <mês> - EMAIL n") com "Seguem notas para antecipação" + OBS dos clientes sem boleto; e
"Operação <cliente> - Parcela n" para operações parceladas/parciais. Neste caso as NFs vão **anexadas**.

**B. Prorrogação / alteração de vencimento** — ≈20 conversas/ano (Matriz e MG). Três formas:
- "Favor prorrogar saldo do título abaixo… cancela o boleto atual e gere os novos de acordo com as novas datas" (print).
- "Baixar boleto do cliente abaixo e prorrogar vencimento para dd/mm" → AKF devolve **comprovante de baixa** em PDF.
- Lote: "os clientes abaixo passaram nova programação de pagamento: cliente X p/ 30/09, cliente Y p/ 09/10" (prints).
- Melhor exemplo (11/11/2026, feito com tabela): documento, cliente, valor, vencimento atual, **novo vencimento**, motivo
  (condição comercial), forma de pagamento e quando a Neo fará o repasse, e pedido de **"informação de eventuais
  encargos"**. Resposta da AKF no mesmo dia: prorrogado + **custas da prorrogação = R$ 1.411,78**.
- Respostas típicas da AKF: confirmação + custas, **novo boleto em PDF**, ou comprovante de baixa.

**C. Identificação de pagamento / repasse (o maior retrabalho)** — a AKF recebe um PIX/TED da Neo e **pergunta a que
nota se refere**. Encontrados ao menos 9 pedidos: 28/07/2025, 03/03, 10/03, 18/03, 10/04, 16/04 (dois valores), 05/05,
24/06 e 23/07/2026. Frases da AKF: "preciso saber de quem é esse valor… quando mandar PIX/TED nos informar a qual cliente
é, para que a baixa seja correta e não haja cobrança indevida a vocês". A Neo responde depois, com print. Situações:
- repasse **parcial** ("repasse parcial da S…/R…; o saldo será repassado posteriormente"; "pagamento parcial da NF
  abaixo; o saldo devedor vamos ter que prorrogar para 11/05");
- repasse de **locação** (cliente F.) combinado por telefone;
- **erro de valor**: em 17/04/2026 a planilha enviada somava R$ 44.822,45 e o repasse foi R$ 42.654,49; a AKF
  desconsiderou a NF 002109, que "permanece em aberto".

**D. Cliente pagou direto à Neo (liquidação)** — eventual. Ex. 04/11/2026: cliente não conseguiu pagar o boleto,
pagou por PIX à Neo; e-mail informa o pagamento, anexa o comprovante, diz que o repasse já foi feito e **pede isenção de
juros e multa**. Ex. 11/11/2026: a própria prorrogação já anuncia "o crédito entra em nossa conta em 01/12 e na mesma
data faremos o repasse".

**E. Emissão de boleto de fatura de locação** — mensal (≈10/ano), "Favor enviar boleto da fatura em anexo" (cliente de
locação F., FL 466…481). A AKF devolve o boleto; a Neo encaminha ao cliente (AKF em cópia).

**F. Substituição de NF / cancelamento de boleto** — eventual. Ex. 06/10/2026: cliente pediu NF para novo CNPJ → "cancele
os boletos vinculados e emita novos com os dados atualizados" → AKF devolve os boletos.

**G. Relatório mensal de aquisição e liquidação** — mensal, **a Neo pede** ("Relatório Mensal - Aquisição AKF 10/2026",
"Relatório de Liquidação Mensal"). A AKF demora (abr/2026: pedido em 02/04, cobrança em 07/04, PDF em 10/04; nov/2026:
pedido em 03/11, PDF em 12/11). O pedido de novembro dizia "mês anterior 06/2026" no corpo e "10/2026" no assunto —
erro de digitação típico de e-mail feito à mão.

**H. Acertos/encontros de contas e contratos** — eventual ("Acerto de contas C…", "Memória de cálculo", "Contrato F…"):
a Neo encaminha "para conhecimento". Muito específico; não vale automação além de registrar.

**I. Outros**: devolução de e-mail em 02/04/2026 (domínio `akfsec.com.br` sem MX naquele dia; o pedido foi refeito em
07/04), rejeição de cartão — ruído. Mostra que vale registrar a data de envio e acompanhar quando não há resposta.

### 2.3 Levantamento das oportunidades

| Operação identificada | Frequência | Situação atual | Informações necessárias | Automação possível | Comunicação | Benefício | Prioridade |
|---|---|---|---|---|---|---|---|
| Identificação de repasse (Neo → AKF) | Recorrente (vários/mês) | PIX/TED sem aviso; AKF pergunta; resposta com print, às vezes com erro | Títulos, valor recebido do cliente, valor repassado, data, parcial/saldo, conta de origem, comprovante | Montar o repasse a partir dos títulos na AKF, somar, conferir com o valor transferido, rascunho com tabela + comprovante anexado | "REPASSE - dd/mm/aaaa - R$ X" com tabela e total | Elimina a troca "a que nota se refere?" e o erro de soma | **Alta** |
| Recebimento direto (cliente → Neo) | Recorrente | Ninguém registra; fica na memória até o repasse | Título, data, valor, conta/unidade, comprovante do cliente | Registro do recebimento (saldo a repassar), alerta na Fila do dia até repassar | Opcional: aviso de recebimento; o e-mail principal é o do repasse | Nada fica esquecido sem repasse; base do controle | **Alta** |
| Prorrogação de título na AKF | Recorrente (≈2/mês) | Print do Consistem + texto livre | Título, vencimento atual, novo vencimento, motivo, cancelar/emitir boleto | Seleção só de títulos na AKF, novo vencimento e motivo por título, rascunho com tabela; registrar a resposta (custas, novo boleto) | "PRORROGAÇÃO - …" com tabela atual × novo | Padroniza, evita print, guarda custas e resposta | **Alta** |
| Relatório mensal de aquisição/liquidação | Mensal | Pedido à mão, AKF demora | Mês de referência | Pendência automática no dia 1º + rascunho de pedido; anexar o PDF recebido à competência | "Relatório Mensal - Aquisição e Liquidação MM/AAAA" | Não esquecer, sem erro de mês, histórico dos PDFs | Média |
| Emissão de boleto de fatura (locação) | Mensal | E-mail com a FL anexa | Título/fatura, PDF da fatura | Rascunho "Emissão de boleto" com a fatura anexada (do GED/anexos); anexar o boleto devolvido ao título | "Emissão Boleto NF n - Cliente" | Menos digitação; boleto ligado ao título | Média |
| Liquidação + pedido de isenção de encargos | Eventual | Texto livre + comprovante | Título, data/valor pago, comprovante, motivo | Variante do repasse com campo "pedido de isenção" | Parágrafo próprio no e-mail de repasse | Registro do pedido e da resposta | Média |
| Substituição de NF / cancelamento de boleto | Eventual | Texto livre | Título, motivo, NF nova | Operação "Cancelar/reemitir boleto" | "Cancelamento/Reemissão de boleto - NF n" | Rastreio do pedido | Baixa |
| Antecipação de faturas MG por encaminhamento | Recorrente | Fwd do e-mail da Filial com NFs anexas | NFs/PDFs | Já coberto pela solicitação; falta **anexar as NFs** ao rascunho | O e-mail atual + anexos | Elimina o encaminhamento | Média |
| Acompanhamento de respostas | Contínuo | Memória/caixa de entrada | Thread do Gmail | Guardar `threadId` do rascunho; com leitura do Gmail, mostrar a resposta | — | Status real das solicitações | Baixa (depende de integração) |
| Acerto de contas, contratos | Eventual | Encaminhar "para conhecimento" | — | Só registrar como "Outra comunicação" | Texto livre | Histórico | Baixa |

Hipóteses do pedido **não** encontradas nos e-mails (ou raríssimas): solicitação de extrato/posição da carteira (a
posição vem pela planilha `RECEBIVEIS - AKF.xlsx`, já conferida no app), segunda via de documentos, contestação formal de
valores, comunicação de operação cancelada. Ficam fora até aparecerem na rotina.

---

## 3. Mapeamento dos fluxos (como é hoje → como fica)

**Repasse (o mais importante).** Hoje: cliente paga a Neo (PIX/boleto Neo/TED) → alguém repassa à AKF → AKF pergunta →
Neo responde com print. Proposto: registrar o recebimento quando ele cai na conta → no dia do repasse, marcar os
recebimentos que vão juntos → o app soma, confere com o valor que será transferido e gera o rascunho "Repasse" com a
tabela e o comprovante → a pessoa transfere, anexa o comprovante e envia → marca como repassado.

**Prorrogação.** Hoje: print + texto. Proposto: "Solicitar prorrogação" → só títulos na AKF (inteiros e partes) → novo
vencimento e motivo (geral e por título), opção "cancelar boleto atual e emitir novo" → conferência → rascunho → enviado
→ resposta registrada (aprovada com custas e/ou boleto novo anexo | recusada) → concluída quando o Consistem mostrar o
novo vencimento (a sincronização compara).

---

## 4. Proposta de funcionalidades

### 4.1 Núcleo de comunicação da AKF (base de todas as operações)
Generalizar o que a antecipação já faz, sem reescrevê-la:
1. **Tipo de operação** em `akf_operacoes` (`antecipacao` | `prorrogacao` | `repasse` | `relatorio_mensal` |
   `boleto` | `outra`). A antecipação existente vira `tipo = 'antecipacao'` sem mudar comportamento.
2. **Ciclo de status único** (ver seção 7) com "marcar como enviado", "registrar resposta" e "concluir".
3. **Rascunho na caixa de quem prepara** (Gmail por usuário, 0153), com a caixa fixa como alternativa enquanto a pessoa não
   conectou o Gmail.
4. **Anexos no rascunho** (comprovante, NF, fatura) vindos de `anexos` do núcleo.
5. **Montagem do e-mail por tipo** em `lib/modulos/financeiro/akf/` (funções puras e testadas, como `solicitacao.ts`),
   todas com tabela HTML gerada do texto (`akf-email.ts` passa a aceitar colunas por tipo).
6. Uma Edge Function só (`akf-rascunho-gmail`), que hoje é específica da antecipação, passa a servir qualquer tipo.

### 4.2 Solicitar prorrogação
- Seleção **somente** de títulos com `abertoNaAkf` (inteiros) ou parte ativa em `akf_desdobramentos`; o banco revalida
  (regra fundamental). Busca por cliente, documento ou código; filtro de unidade.
- Campos: motivo geral (obrigatório), novo vencimento por título (padrão único aplicável a todos), justificativa por
  título (opcional), "cancelar boleto atual e emitir novo" (marcado por padrão; desmarcado para cliente "sem boleto").
- Conferência: tabela atual × novo, dias de prorrogação, total.
- E-mail: Cliente · CNPJ · Documento · Valor · Vencimento atual · Novo vencimento · Unidade; parágrafo do motivo; pedido
  de confirmação e de informação dos encargos (como no e-mail real de 11/11/2026). **Nenhum encargo é calculado** pelo
  app: a AKF informa (regra global 7 e seção 3 da spec).
- Resposta: "Aprovada" (custas informadas pela AKF, vencimento confirmado, boleto novo anexo opcional) ou "Recusada"
  (motivo). Não altera o Consistem nem `rec_titulos`. Fica **concluída** quando a sincronização trouxer o novo vencimento
  (ou à mão, com observação).

### 4.3 Recebimentos e repasses (une as seções 4.2 e 4.3 do pedido)
O histórico mostra que a AKF precisa da informação **no momento do repasse**; por isso proponho um registro único de
**recebimento** com status próprios e o **e-mail no repasse**:

- **Registrar recebimento** (`akf_recebimentos`): título na AKF (inteiro ou parte), data do depósito, valor recebido
  (total ou parcial), conta/unidade que recebeu, forma (PIX/TED/boleto Neo/depósito), observação, comprovante do cliente.
  Mostra valor do título, já recebido antes e **pendente**.
- **Status do recebimento** (separados, nunca deduzidos do e-mail):
  `recebido` (Neo recebeu) → `comunicado` (e-mail à AKF enviado e confirmado pela pessoa) → `repassado` (transferência
  feita, com data, valor e comprovante). `aguardando repasse` = recebido ou comunicado sem repasse (é uma visão, não um
  status gravado). `cancelado` com motivo (lançado por engano).
- **Comunicar** (operação `repasse`): escolher recebimentos ainda não comunicados → informar o valor que será/foi
  transferido → o app compara com a soma e **trava a diferença** (exige justificativa, ex.: encargos descontados) → rascunho
  "REPASSE - dd/mm/aaaa" com tabela Cliente · CNPJ · Documento · Valor do título · Valor recebido · Data do depósito ·
  Pendente · Unidade e o total; comprovante anexado quando houver.
- **Registrar repasse realizado**: data, valor, comprovante da transferência (anexo). Só com isso o recebimento vira
  `repassado`. O app **não** faz transferência.
- Variantes no mesmo fluxo: "pedido de isenção de juros e multa" (parágrafo opcional) e "saldo será prorrogado" (atalho
  para abrir uma prorrogação do saldo).
- **Fila do dia**: pendência "R$ X recebidos de títulos da AKF sem repasse há N dias" para o operador do Financeiro.

### 4.4 Outras operações (Fase 3)
- **Pedido do relatório mensal**: pendência automática no 1º dia útil; rascunho "Relatório Mensal - Aquisição e
  Liquidação MM/AAAA" com o mês preenchido; ao receber, anexar os PDFs à competência; lembrete se passar de N dias.
- **Emissão de boleto** (fatura de locação/título sem boleto): rascunho com a fatura anexada; boleto devolvido anexado ao
  título (`anexos`, tipo `boleto`).
- **Cancelamento/reemissão de boleto** (substituição de NF): operação simples com motivo.
- **Anexar NFs à solicitação de antecipação** (substitui o "Fwd: FATURAS MG").
- **Outra comunicação**: texto livre ligado a títulos, só para histórico (acertos, contratos).

---

## 5. Proposta de interface

Recomendo **reorganizar dentro do módulo, sem mexer na tela que funciona**: `/financeiro/akf` continua igual (carteira);
os atalhos do topo ("Solicitar antecipação", "Solicitações") viram um grupo **Comunicações** com:

- `/financeiro/akf/comunicacoes` — **Central**: botões por operação (Solicitar antecipação · Solicitar prorrogação ·
  Registrar recebimento · Comunicar repasse · Pedir relatório mensal · Outras) e a lista única do histórico com filtros por
  tipo, status, unidade, cliente, documento e período (substitui `/solicitacoes`, que redireciona).
- `/financeiro/akf/comunicacoes/[id]` — página da operação (reaproveita a de solicitação: cartões, títulos copiados,
  prévia do e-mail, anexos, botões Criar rascunho · Marcar enviado · Registrar resposta · Concluir · Cancelar).
- `/financeiro/akf/prorrogar` — seletor no molde de `solicitar/seletor.tsx` (mesmos componentes, barra fixa com total).
- `/financeiro/akf/recebimentos` — quadro "Recebido · Comunicado · Repassado" com o saldo a repassar no topo; registrar
  recebimento a partir da busca de título (reaproveita o "Antecipar um título" da tela AKF).
- Selo de status com cor por estado; tabelas sempre com `components/ui/table.tsx` (regra global 10).
- Na carteira, nas linhas da visão "Na AKF": nota "prorrogação nº N em andamento" e "R$ X recebidos, aguardando repasse".

---

## 6. Alterações no banco (migrations 0190+; nada aplicado)

**0190 — núcleo de comunicação**
- `akf_operacoes`: `tipo text not null default 'antecipacao'` (check), `unidade text` (matriz|contagem), `chave text unique`
  (idempotência, gerada na tela), `enviada_em/enviada_por`, `respondida_em/respondida_por`, `resposta` (aprovada |
  recusada | informada), `resposta_obs`, `custas numeric(14,2)` (só o que a AKF informou), `concluida_em/concluida_por`,
  `thread_gmail`. Status ampliado mantendo os valores atuais: `rascunho` | `solicitada` (rascunho criado) | `enviada` |
  `respondida` | `concluida` | `cancelada`.
- `akf_operacao_titulos`: `parte_id` (desdobramento, quando a operação é sobre uma parte), `vencimento_novo`,
  `justificativa`, `recebimento_id`. `valor_solicitado` continua o valor da linha.
- Funções `akf_marcar_enviada`, `akf_registrar_resposta`, `akf_concluir_operacao` (transação, interação no título,
  auditoria, só operador). Gatilho de regras ganha as transições válidas.
- Views: `akf_vw_operacoes` com `tipo`; `akf_vw_titulos_em_operacao` por tipo (substitui a regra "título já em solicitação
  aberta" para valer **por tipo**).
- Atividades (`fin_atividades`): enviou/recebeu resposta/concluiu por tipo.

**0191 — prorrogação**
- `akf_criar_prorrogacao(itens, motivo, unidade, chave)`: valida título/parte **na AKF**, novo vencimento > vencimento
  atual e ≤ 3 anos, uma unidade por operação, sem prorrogação aberta do mesmo título.
- Conclusão automática: a sincronização (`rec-sincronizar-consistem`) marca `concluida` quando `rec_titulos.vencimento =
  vencimento_novo` de uma prorrogação aprovada (registra interação).

**0192 — recebimentos e repasses**
- `akf_recebimentos` (título, parte, unidade, data_deposito, valor, forma, conta, observação, status recebido | comunicado |
  repassado | cancelado, operacao_comunicacao_id, repasse_id, carimbos de quem/quando; sem exclusão; auditoria).
- `akf_repasses` (data, valor transferido, conta de origem, observação, quem/quando) + comprovante em `anexos`.
- Funções `akf_registrar_recebimento` (valida título/parte na AKF; soma recebida não passa do valor + tolerância
  informada; alerta de possível duplicidade mesmo título+data+valor), `akf_criar_comunicacao_repasse`,
  `akf_registrar_repasse` (exige comprovante ou justificativa; muda os recebimentos para `repassado`),
  `akf_cancelar_recebimento` (motivo).
- View `akf_vw_saldo_repassar` (por unidade).
- Pendência na Fila do dia (job diário, padrão das pendências do Financeiro).

**0193+ (Fase 3)** — relatório mensal (`akf_relatorios_mensais` por competência, com anexos), operação `boleto`.

RLS em tudo com `tem_acesso_area('financeiro')`/`operador` (unidade restrita continua fora por `tem_acesso_modulo`).
Registros de prova sem exclusão (`fn_bloquear_delete`) e com `fn_auditoria`.

---

## 7. Regras de negócio e status

**Status da operação (todos os tipos)**

| Status | Entra quando | Observação |
|---|---|---|
| Em montagem (`rascunho`) | operação criada | editável só cancelando e refazendo (itens imutáveis, como hoje) |
| Rascunho criado (`solicitada`) | Edge criou o rascunho no Gmail | valor atual mantido para a antecipação |
| Enviada (`enviada`) | a pessoa confirma "enviei" | "aguardando retorno" = enviada sem resposta (visão) |
| Respondida (`respondida`) | resposta registrada: aprovada / recusada / informada | custas e boleto novo só aqui |
| Concluída (`concluida`) | fonte oficial confirma (998 no Consistem, novo vencimento sincronizado, repasse feito) ou à mão com observação | |
| Cancelada (`cancelada`) | motivo obrigatório | nada apagado |

"Aguardando conferência" do pedido = Em montagem (a conferência é a própria página antes de criar o rascunho).

**Regras**
1. Operação de AKF **nunca** altera `rec_titulos`, o Consistem nem o status financeiro do título.
2. Prorrogação, repasse, boleto: só títulos/partes **na AKF** (validação no banco, não só na tela).
3. Uma unidade por operação (Matriz ou Filial Contagem), mostrada no e-mail.
4. Um título não fica em duas operações **abertas do mesmo tipo** (pode estar numa antecipação concluída e numa
   prorrogação aberta).
5. Recebimento ≠ comunicado ≠ repassado: cada passo tem seu carimbo e seu responsável; o e-mail não marca repasse.
6. Encargos, custas e taxa de prorrogação: **só o valor informado pela AKF**; o app não calcula.
7. E-mails terminam em "Atenciosamente," sem assinatura; nada é enviado pelo app (regra global 2).

---

## 8. Validações e prevenção de duplicidade

- **Duplo clique / atualizar a página**: a tela gera uma `chave` (uuid) ao abrir o formulário; `akf_operacoes.chave
  unique` faz a segunda gravação devolver a operação já criada em vez de criar outra. Botões desabilitados durante a ação
  (padrão atual).
- **Rascunho duplicado**: a Edge já recusa com 409 se a operação não está em montagem ou já tem mensagem; mantém-se.
- **Falha no meio** (rascunho criado, registro falhou): a Edge já devolve aviso; acrescentar `thread_gmail`/`id_externo`
  para reconciliar e um botão "já criei o rascunho" que liga a mensagem existente.
- **Recebimento duplicado**: aviso (não bloqueio) para mesmo título + data + valor; bloqueio se a soma recebida passar do
  valor do título além da tolerância.
- **Repasse ≠ soma**: diferença exige justificativa gravada e aparece no e-mail.
- **Comunicação repetida**: recebimento só entra em uma comunicação aberta; já comunicado aparece apagado com "na
  comunicação nº N".

---

## 9. Alterações nas integrações

| Integração | Hoje | Proposta | Dependência |
|---|---|---|---|
| Gmail (rascunho) | caixa fixa `GMAIL_REMETENTE`, `gmail.compose` | caixa de quem prepara (`gmail_contas`), caixa fixa como alternativa; anexos; guardar `threadId` | nenhuma nova autorização (escopo igual) |
| Gmail (leitura de respostas) | não existe | opcional, Fase 3: ler a thread guardada e mostrar a resposta | **novo escopo `gmail.readonly`** nas contas que preparam; decisão de LGPD/privacidade |
| Consistem | sincronização de títulos (portador, vencimento, pagamento) | usar o vencimento sincronizado para concluir prorrogação e o 998 para concluir antecipação | entender como o recebimento direto é lançado no ERP (pergunta 1) |
| Extrato bancário | não existe (caixa por saldos desligado, 0170) | fora do escopo: recebimento é digitado; futuro: sugerir a partir do extrato | API/arquivo do banco |
| Storage/anexos | já existe | comprovantes, boletos, relatórios mensais | — |

---

## 10. Estratégia de testes

- **Vitest (regras puras)**: montagem de cada e-mail (assunto, tabela, OBS, motivo, totais, parcial/pendente), soma e
  diferença do repasse, validação de datas da prorrogação, transições de status. Casos reais do histórico (prorrogação de
  11/11/2026; repasse com erro de 17/04/2026; repasse parcial com saldo a prorrogar).
- **Testes de banco** (`tests/db/akf-*.test.ts`, padrão atual): só títulos na AKF, uma unidade, idempotência pela chave,
  duplicidade por tipo, imutabilidade, sem exclusão, permissões (consulta não grava; unidade restrita não vê), conclusão
  automática pela sincronização.
- **Playwright**: prorrogar 2 títulos → rascunho (Gmail simulado) → marcar enviado → registrar resposta; registrar 2
  recebimentos → comunicar repasse → registrar repasse.
- **Ao vivo** (com autorização): um rascunho de cada tipo na caixa de teste, sem envio.

---

## 11. Riscos e dependências

1. **Como o recebimento direto aparece no Consistem** — se a Neo baixa o título 998 no ERP ao receber, o app pode
  *sugerir* recebimentos sozinho; se não, tudo é digitado. Precisa de resposta antes da 0192.
2. **Caixa de envio**: comunicações reais saem de `alantorres@` e de `financeiro@`. Se o rascunho for para a caixa de quem
  prepara, cada pessoa precisa conectar o Gmail (uma vez).
3. **Ler respostas** exige escopo novo e decisão de privacidade; sem isso, a resposta é registrada à mão.
4. **Mudança de status da antecipação**: ampliar o check e o gatilho de `akf_operacoes` sem quebrar telas atuais
  (migração compatível: valores antigos continuam válidos).
5. **Partes (desdobramentos)**: prorrogação/repasse de parte precisam apontar para a parte, não só para o título.
6. **Vários sistemas usam o clone**: implementar em branch próprio a partir da `origin/main` (este branch está atrás).

---

## 12. Priorização e plano por etapas

A análise confirma a ordem sugerida, com um ajuste: **o repasse identificado vale mais que o aviso de depósito isolado** e
deve vir junto do registro de recebimento na Fase 1.

| Etapa | Entrega | Por quê nesta ordem | Risco |
|---|---|---|---|
| **1a** | Núcleo de comunicação (0190): tipo, status ampliado, marcar enviado, registrar resposta, idempotência, Central com histórico e filtros; antecipação migrada sem mudar comportamento | Tudo depende dele; muda pouco o que já funciona | Baixo |
| **1b** | Prorrogação (0191) | Fluxo fechado, só leitura de dados que já existem | Baixo |
| **1c** | Recebimentos + comunicação de repasse (0192, parte 1): registrar recebimento, comunicar com tabela e comprovante, status recebido/comunicado | Maior retrabalho do histórico | Médio (pergunta 1) |
| **2a** | Repasse realizado com comprovante, saldo a repassar, pendência na Fila do dia | Fecha o controle financeiro | Médio |
| **2b** | Rascunho na caixa de quem prepara + anexos (NFs na antecipação, comprovantes) | Reaproveita 0153 e `montarMime` | Baixo |
| **3a** | Relatório mensal (pendência + pedido + arquivo dos PDFs) e emissão/cancelamento de boleto | Recorrente, simples | Baixo |
| **3b** | Leitura de respostas no Gmail (se autorizado) e conferência do relatório de liquidação com os repasses | Depende de integração nova | Médio |

Cada etapa: plano curto antes, testes, spec atualizada depois, publicação só com autorização (D-08).

---

## 13. Respostas aos critérios do pedido (seção 11)

1. **Reaproveitável**: regras de "na AKF", seletor e página da solicitação, `akf_operacoes`/itens imutáveis, montagem de
   e-mail + HTML em tabela, Edge de rascunho, Gmail por usuário, anexos, interações, auditoria, pendências, evidência de
   pagamento do Consistem.
2. **A desenvolver**: tipo/status de operação, prorrogação, recebimentos/repasses, Central com histórico, anexos no
   rascunho, marcar enviado/registrar resposta.
3. **Automações dos e-mails não citadas no pedido**: identificação do repasse no ato da transferência (o problema mais
   repetido), pedido mensal do relatório de aquisição/liquidação, emissão de boleto de fatura de locação,
   cancelamento/reemissão de boleto por substituição de NF, anexar NFs à antecipação (fim do "Fwd: FATURAS MG"), pedido de
   isenção de encargos junto da liquidação.
4. **Maior economia de tempo**: comunicação de repasse (elimina uma troca de e-mails por repasse e o erro de soma) e
   prorrogação (≈2/mês, hoje com print).
5. **Dependem de integração nova**: leitura de respostas (`gmail.readonly`), sugestão automática de recebimentos
   (extrato bancário ou lançamento no Consistem).
6. **Não disponível hoje**: data/valor/conta do recebimento direto, valor e data do repasse, comprovantes, custas de
   prorrogação, respostas da AKF.
7. **Arquitetura**: um único modelo de operação (`akf_operacoes` com tipo) + itens imutáveis + registro separado de
   recebimentos/repasses; regras puras por tipo em `lib/modulos/financeiro/akf/`; uma Edge de rascunho; nada de envio.
8. **Menor risco**: 1a → 1b → 1c → 2a → 2b → 3.

---

## 14. Perguntas para o Alan antes da Fase 1

1. Quando o cliente paga direto à Neo um título que está na AKF, o que é lançado no Consistem (baixa do título 998,
   troca de portador, nada)?
2. O repasse sai sempre da conta da Matriz, ou a Filial Contagem repassa pela conta dela?
3. O e-mail de identificação deve ir **antes** do repasse (aviso de recebimento) ou **junto** do repasse? O histórico
   indica "junto".
4. O rascunho deve nascer na caixa de quem prepara (ex.: `financeiro@` da Karina) ou continuar na caixa fixa?
5. As custas de prorrogação informadas pela AKF devem ser só registradas, ou também viram título a pagar/cobrança ao
   cliente em outro módulo?
6. Autoriza estudar o escopo de leitura do Gmail (respostas da AKF) para a Fase 3?
