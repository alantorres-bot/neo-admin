# Fase 0: revisão crítica, urgências e decisões

Status: **Fase 0 em andamento** (02/12/2026). Nenhum código, banco, configuração ou integração foi alterado, e nada foi enviado
a terceiros.

**Base:** `docs/planejamento-central-inteligencia-tributaria.md` (chamado aqui de **PLAN**), relido seção por seção, mais as
evidências novas desta etapa:
- notificação da SEFAZ-PB (00188852/2026) e seu desfecho;
- notificação da SEFAZ-CE (NR-2026-004351) e a planilha anexa;
- datas das viradas de sistema;
- código do motor de DIFAL da Vigilância Fiscal.

**Documentos da Fase 0**

| Documento | Para quem |
|---|---|
| este arquivo | revisão, urgências, decisões D-1 a D-9, critério de conclusão |
| `fase-0-checklist-contador.md` | contador (AMC) |
| `fase-0-perguntas-juridico.md` | escritório jurídico (FCS) |
| `fase-0-questionario-consistem.md` | suporte Consistem |
| `fase-0-inventario-recuperacao-historica.md` | Alan, contador |
| `fase-0-plano-de-implementacao.md` | Alan, Rodrigo |

---

## 1. Revisão crítica do PLAN

**Legenda de natureza:**
- **F** = fato comprovado por documento;
- **I** = interpretação jurídica;
- **H** = hipótese;
- **E** = estimativa.

### 1.1 Correções (erratas) ao PLAN

| # | Ponto do PLAN | Problema | Correção | Natureza |
|---|---|---|---|---|
| R1 | §6, fórmulas | O PLAN tratou "única por dentro" e "dupla" como o mesmo cálculo. **Não são.** Na "única por dentro" a própria base da operação é recalculada com o imposto do destino, o que muda **também o ICMS próprio destacado**. Na "dupla" a base da origem fica em V e só a base do destino é recalculada | Três métodos distintos (§1.2). A classificação "por dentro" de cada UF no PLAN §5.1 **volta a ser [A CONFIRMAR]**: falta saber qual dos dois métodos cada UF exige | F (aritmética) / I (enquadramento por UF) |
| R2 | §11, §15 F-B, §20 ("CFOP 6908 e 6922 retornam 'sem DIFAL'") | Presunção indevida. O CFOP é **indício**, não regra | 6908 e 6922 entram como "**requer classificação**". 6908 só fica sem DIFAL com contrato de locação ou comodato e retorno. 6922 nunca leva DIFAL na própria NF, mas a **remessa vinculada** (6116/6117) precisa levar. A SEFAZ-PB aceitou excluir 6908 e 6922 em 06/10/2026, mas isso **vale só para aquele caso**, não como regra geral | F (caso PB) / I |
| R3 | §5 "quem recolhe" | Classificar o destinatário pelo cadastro é insuficiente. Caso real: a **NF 373 (CFOP 6101, CST 41, destinatário tratado como contribuinte) foi cobrada pela SEFAZ-PB como não contribuinte**, e a Neo incluiu o valor no parcelamento | A classificação usa, por NF: `indIEDest` do XML, situação da IE no CCC/SINTEGRA **na data da operação**, atividade do cliente e, quando houver, declaração assinada. Divergência entre essas fontes abre pendência para o contador. **Nenhum cliente é presumido não contribuinte, nem contribuinte** | F |
| R4 | §7, FCP | As listas de NCM sujeitas a FCP **não foram lidas** em nenhuma UF. A afirmação "FCP geral" em AL vem de texto em site secundário | FCP fica **[A CONFIRMAR] para todas as UFs** até o contador validar, inclusive RJ, AL e SE | H |
| R5 | §1 e §12 (estimativa de R$ 136,6 mil) | A lista de 63 GNREs **está comprovadamente incompleta**. Faltam ou estão sem GNRE: as NFs 532, 994, 995 e 1259 (PB, venda a não contribuinte, cobradas na notificação) e a **NF 887** (CE, R$ 38.280,00, cobrada em 21/11/2026). Na lista, o valor de R$ 38.280,00 aparece vinculado à NF 837 | Usar a estimativa só como ordem de grandeza (**E**). A base da recuperação é **XML + EFD**, não a lista de GNREs | F (lacunas) / E |
| R6 | §10.3 J4 | Agora há caso concreto de "destacado ≠ recolhido". As NFs 994, 995 e 1259 têm "ICMS UF destino" **zerado** na NF, e o DIFAL está sendo pago **agora** no parcelamento da PB (principal de R$ 838.400,00 com as NFs 532 e 373) | J4 deixa de ser teórico: o critério muda o valor a recuperar | F |
| R7 | §4, histórico de ERP | O PLAN dizia "Consistem desde 2026". As evidências mostram: Sankhya com virada em **15/09/2023**; Consistem com implantação de saldos em **11/08/2025** e "Virada Fiscal" em **06/04/2026**. A Vigilância lê NFs do Consistem desde 01/08/2025 | Linha do tempo provável (a confirmar com o contador e o Consistem): anterior até 08/2023; Sankhya de 09/2023 a cerca de 07/2025; Consistem desde cerca de 08/2025 (NF-e); escrituração fiscal no Consistem talvez só desde 04/2026 | F (datas dos e-mails) / H (recorte exato) |
| R8 | §5.1, coluna Segurança | Vários itens marcados [LEI] foram lidos em legisweb ou normasbrasil (reprodução, não diário oficial) | Ler como "[LEI, texto não oficial]". A validação do contador inclui conferir no diário oficial | F |
| R9 | §5.1, linha PB | Base da PB "[CONTROV.]" | Evidência nova: a cobrança automática da SEFAZ-PB usou **6% (2023) e 8% (2024+) sobre o valor total da NF**, ou seja, base única simples (18%−12% e 20%−12%). Isso reforça a leitura do Dec. 42.843/2022. Continua a confirmar, porque cobrança automática não é norma | F (prática) / I |
| R10 | §12.2 item 5 | Falta tratar o cruzamento com as outras ações | Cálculo **conjunto por competência**: a base passa pela exclusão do ICMS próprio (proc. 1042881), do ICMS-ST (1042897, se procedente) e do DIFAL. A soma dos indébitos de uma competência nunca passa do PIS/COFINS efetivamente pago nela. Também é preciso verificar se o ICMS próprio já era excluído administrativamente (o e-mail de 05/2025 diz que sim) | I |
| R11 | §8, Tema 1.372 | A página do STJ mostrou uma modulação ("a partir de 15/03/2017…") com texto corrompido | Irrelevante se a ação da Neo (03/2026, anterior ao julgamento) estiver ressalvada. **Pergunta ao advogado** (J-11) | H |
| R12 | Vigilância Fiscal (`_shared/motor/difal.ts`) | O motor existente tem só dois métodos, não guarda vigência, não tem FCP por NCM nem FCP no divisor, e a "alíquota interna" é uma por UF | Portar só a estrutura e os testes. O motor do Neo Admin precisa dos três métodos, de vigência e de snapshot (reforça a D-1) | F |

### 1.2 Fórmulas revisadas

V = valor da operação (já com o ICMS de 12%); inter = 12%; int = alíquota interna do destino; fcp = adicional.

| Método | Base da origem | ICMS da origem | Base do destino | DIFAL | FCP |
|---|---|---|---|---|---|
| **M1. Única simples** | V | V × inter | V | V × (int − inter) | V × fcp |
| **M2. Única por dentro** (a operação é "grossada") | B = V × (1 − inter) ÷ (1 − int) | **B × inter** | B | B × (int − inter) | B × fcp |
| **M3. Dupla** | V | V × inter | B = V × (1 − inter) ÷ (1 − int [− fcp, se a UF mandar]) | B × int − V × inter | B × fcp |

**Exemplo** (V = R$ 100.000,00; int = 19%; fcp = 2%), conferido por cálculo:

| Método | ICMS da origem | DIFAL | FCP | Total ao destino | Carga total de ICMS |
|---|---|---|---|---|---|
| M1 | 12.000,00 | 7.000,00 | 2.000,00 | 9.000,00 | 19.000,00 + FCP |
| M2 | **13.037,04** | 7.604,94 | 2.172,84 | 9.777,78 | 20.641,98 + FCP |
| M3, FCP fora do divisor | 12.000,00 | 8.641,98 | 2.172,84 | 10.814,82 | 20.641,98 + FCP |
| M3, FCP no divisor | 12.000,00 | 9.164,56 | 2.227,85 | 11.392,41 | 21.164,56 + FCP |

**Consequências**
- M2 exige **emitir a NF com outro valor de ICMS próprio**: é decisão de faturamento, não só de guia.
- Na prática, emissores costumam aplicar M3 na guia de NF já emitida, o que dá a mesma carga total de M2 com outra repartição.
  O contador precisa dizer, UF por UF, qual método o fisco aceita (`fase-0-checklist-contador.md`, bloco C).

### 1.3 O que se mantém confirmado no PLAN

| Item | Natureza |
|---|---|
| Sentença de 01/09/2026, dispositivo, tutela, repetição após trânsito, SELIC, prescrição antes de 12/03/2021 | F |
| Ausência da certidão de trânsito e de resposta às perguntas de 22/09 (nova busca em 02/12/2026, sem nada) | F |
| PIS/COFINS extintos em 2027 (EC 132, ADCT art. 126) e, portanto, exclusão corrente só em 09–12/2026 | F (lei) |
| Alíquota interestadual de 12% saindo de MT (4% para importado) | F (lei) |
| O DIFAL de destinatário contribuinte é do destinatário, e a Neo não o tem na receita | I (LC 87 art. 4º §2º) |
| O emitente não baixa os próprios XMLs pela Distribuição DF-e | F (NT 2014.002) / a confirmar se a SEFAZ-MT tem download próprio |
| A API do Consistem tem `notaFiscalXML` (XML de cerca de 10 KB) que só funciona em NF com chave. Na amostra de 19/10, **83 de 190 NFs** tinham chave | F (`docs/modulos/comercial-pedidos.md`) |

---

## 2. Urgências operacionais (independem do sistema)

| # | Assunto | Fato | Ação sugerida | Responsável | Prazo |
|---|---|---|---|---|---|
| U1 | Exclusão do DIFAL do PIS/COFINS em 09, 10 e 11/2026 | Sem confirmação de que foi aplicada; o Consistem só respondeu com a FAQ 151013 | Perguntar ao contador (checklist A1–A3) | Alan → Aelson | **antes de 25/12/2026** |
| U2 | Notificação CE NR-2026-004351 | **NF 887** (chave 51250517209767000128550010000008871224545600; FG 06/06/2025), DIFAL de R$ 38.280,00. Não consta GNRE da NF 887 no levantamento. O prazo de contestação de 10 dias (de 21/11) **provavelmente venceu**. Cabe REFIS 2026 (fatos geradores até 30/04/2026; o da NF 887 é de 06/06/2025) | Verificar se houve guia para a NF 887 (a GNRE de R$ 38.280,00 de 14/03/2025 está vinculada à NF 837). Se não houve, avaliar o REFIS (redução de até 100% de multa e juros). Se houve, contestar no SAC | Alan + Aelson | imediato |
| U3 | Parcelamento DIFAL PB (60 parcelas, desde 13/10/2026) | A DAR mensal é pedida **por e-mail** a parcelamento.gr1@sefaz.pb.gov.br. A SEFAZ-PB sugeriu **inscrição de substituto** na PB | Controlar as parcelas (candidato ao módulo Fiscal > Parcelamentos). Decidir sobre a IE de substituto na PB (D-10, abaixo) | Alan | mensal |
| U4 | Pará: substituição tributária para NCMs 7308.40/7610 | RICMS-PA, Anexo XIII; protocolo com MT não verificado | Contador confirmar antes do próximo faturamento ao PA | Aelson | antes da próxima NF para o PA |
| U5 | Certidão de trânsito em julgado e respostas de 22/09 | Inexistentes | Enviar `fase-0-perguntas-juridico.md` | Alan | esta semana |
| U6 | NFs a não contribuinte saindo sem DIFAL | Casos 994, 995, 1259 (PB) e 887 (CE) | Até o sistema existir: conferência manual de toda NF interestadual com indFinal = 1 antes da expedição | Alan / faturamento | contínuo |

---

## 3. Matriz de decisões

| # | Decisão necessária | Recomendação técnica | Impacto no sistema | Aprova | Depende de | Se não decidir |
|---|---|---|---|---|---|---|
| **D-1** ✅ **APROVADA por Alan em 02/12/2026** (registro em `docs/modulos/fiscal-difal.md`) | Dono do motor e dos parâmetros de DIFAL: Neo Admin ou Vigilância Fiscal | **Neo Admin** (`fiscal.difal`) é dono dos parâmetros versionados e do motor (três métodos, vigência, snapshot). A Vigilância passa a **ler** os parâmetros validados por endpoint `versao:1` e aposenta a `aliquotas_uf` própria | Define onde ficam as tabelas `fis_trib_parametros` e o motor. Exige uma pequena mudança na Vigilância depois | Alan (+ Rodrigo) | — | Dois motores divergentes; a regra S05 da Vigilância segue com parâmetros "[A CONFIRMAR]" |
| **D-2** | Critério da exclusão: DIFAL destacado ou recolhido; inclui FCP? | Modelar os dois critérios e o FCP como **parâmetros do processo judicial** (`fis_processos_judiciais.parametros_alcance`), preenchidos só com a resposta do advogado | Cálculo da exclusão e da recuperação | Advogado → Alan | J-4, J-5 | Valor a recuperar indefinido (caso PB: NFs 994/995/1259) |
| **D-3** | Modalidade: compensação (habilitação + PER/DCOMP) ou precatório/RPV | Decidir com advogado e contador; o sistema prevê os dois fluxos de estado | Estados finais da §12.3 do PLAN e conta em `fis_creditos` | Rodrigo + advogado + contador | Trânsito | Atraso na liquidação; risco de prazo de 5 anos |
| **D-4** | Montar a recuperação antes da certidão de trânsito | **Sim**: inventário, importação e conciliação. Valor final só depois do trânsito e da J-1 a J-7 | Permite antecipar F6 | Alan | — | A liquidação espera meses por dados |
| **D-5** | Certificado e-CNPJ A1 no servidor (GNRE por web service) | **Adiar**; começar pela alternativa C (dados prontos, emissão manual) | Segredo novo e Edge com TLS mútuo | Rodrigo | F4 estável | Nenhum agora |
| **D-6** | Datas exatas de troca de ERP e onde estão os XMLs antigos | Confirmar (R7) | Define as fontes do inventário | Alan + contador + Consistem/Sankhya | — | Lacunas de competência na recuperação |
| **D-7** | GNRE vira título em Contas a pagar | Não na 1ª entrega. Depois, título automático com vínculo à NF | Integração com `financeiro.contas-pagar` | Alan + financeiro | F4 | Pagamento controlado fora do sistema (como hoje) |
| **D-8** | Quem da expedição e do comercial vê a situação fiscal da NF | Visão só de leitura ("pode seguir" / "falta guia"), sem valores tributários | Permissão de consulta na área Fiscal ou visão no Comercial | Alan | F5 | A expedição segue sem informação |
| **D-9** | Filial /0002 (Contagem) no escopo | Incluir só se vender para outras UFs (confirmar) | Estabelecimento em `fis_estabelecimentos` | Alan | — | Operações da filial fora do controle |
| **D-10** (nova) | Pedir inscrição de substituto (IE) nas UFs de maior volume (PB sugeriu; CE e SP oferecem apuração) | Avaliar com o contador UF por UF: troca guia por operação por **apuração mensal** | Muda o fluxo de guia (mensal × por NF) e o parâmetro `ie_substituto` | Rodrigo + contador | Volume por UF (F2) | Guia por NF e risco de notificação continuam |
| **D-11** (nova) | Política para venda a não contribuinte sem DIFAL na NF (casos 994, 995, 1259, 887) | Auditoria preventiva (F3) + conferência manual até lá (U6) | Regras de auditoria | Alan + contador | — | Novas notificações com multa de 50% (PB) |

---

## 4. Critérios objetivos para concluir a Fase 0

A Fase 0 **não** está concluída com a criação dos documentos. Ela termina quando todos os itens abaixo estiverem marcados:

| # | Critério | Situação em 02/12/2026 |
|---|---|---|
| C1 | D-1, D-4, D-6 e D-9 decididas e registradas | D-1 aprovada em 02/12/2026; D-4, D-6, D-9 pendentes (Alan) |
| C2 | Certidão de trânsito **ou** posição formal do advogado sobre quando ocorrerá | pendente (jurídico) |
| C3 | Respostas J-1 a J-7 do jurídico | pendente |
| C4 | Contador confirmou o tratamento de 09, 10 e 11/2026 (A1–A3) | pendente; **prazo 25/12/2026** |
| C5 | Contador validou a matriz para as 15 UFs com venda recente (bloco C do checklist), mesmo que parcialmente | pendente |
| C6 | Consistem respondeu às perguntas P1–P6 do questionário (retenção do XML, histórico, DIFAL por item) | pendente |
| C7 | Inventário: para cada competência de 03/2021 a 08/2026, fonte identificada para XML, EFD-Contribuições, EFD ICMS/IPI e DARF (mesmo que "a pedir") | pendente (contador) |
| C8 | U2 (CE) e U4 (PA) resolvidas ou com responsável e data | pendente |

**Pode começar antes da conclusão** (ver `fase-0-plano-de-implementacao.md`):
- F1 (base tributária, só com status `pesquisada`), depois de C1/D-1;
- F2 (ingestão de NF-e), depois de C6 parcial.
