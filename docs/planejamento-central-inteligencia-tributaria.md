# Planejamento: Central de Inteligência Tributária (DIFAL + exclusão do DIFAL da base de PIS/COFINS)

Status: **diagnóstico para decisão** (02/12/2026). Nada foi implementado. Não houve migration, alteração de código,
de banco, de integração, de configuração, commit, push ou publicação. Nenhuma GNRE foi emitida ou paga e nenhuma
nota foi alterada.

**Base da investigação**
- **Código:** `neo-admin` (branch local `publicar/projeto-id` e `origin/main` 51478ec), Vigilância Fiscal (`neo-fiscal-r39` a607fe3) e
  NEOControl (`protect-track` 33b0707), tudo só leitura.
- **Documentos da empresa:** caixa de e-mail do Alan (processo, sentença, chamado no Consistem, notificações das SEFAZ) e Drive
  compartilhado (levantamento das GNREs).
- **Pesquisa em fontes oficiais:** Planalto, CONFAZ, STF, STJ, SEFAZ estaduais e Portal DIFAL, em 02/12/2026.

**Legenda de segurança**, usada em todo o documento:

| Marca | Significado |
|---|---|
| **[LEI]** | confirmada em legislação expressa |
| **[OFICIAL]** | confirmada por orientação oficial (parecer, consulta, portal da SEFAZ) |
| **[CONTROV.]** | controvertida |
| **[A CONFIRMAR]** | não suficientemente esclarecida, ou vista só em fonte secundária |

> Nenhum percentual desta matriz pode virar parâmetro de cálculo de guia ou de restituição antes da validação do contador.
> A matriz é o **ponto de partida da Fase 1**, não um cadastro pronto.

---

## 1. Resumo executivo

**1. A decisão judicial existe e foi lida.**
- **Processo:** Proc. **1008000-60.2026.4.01.3600**, 3ª Vara Federal Cível da SJMT.
- **Sentença:** sentença tipo A de **01/09/2026**, que julgou procedentes os pedidos. Fundamento: **Tema 1.372/STJ**.
- **O que autoriza:**
  - apurar e recolher PIS/COFINS **excluindo o ICMS-DIFAL**, com tutela deferida, o que vale desde já;
  - a **repetição** (restituição ou compensação) do quinquênio anterior ao ajuizamento, corrigida só pela **SELIC**.
- **Condição:** a repetição só depois do **trânsito em julgado** (art. 170-A do CTN).
- **O que falta:**
  - a **certidão de trânsito em julgado**: não foi localizada;
  - há três datas diferentes para o termo inicial;
  - não está claro se o **FCP** e qual "DIFAL" (destacado ou recolhido) entram na exclusão. Ver §10.

**2. A janela da exclusão mensal é curta.**
- PIS e COFINS são **extintos em 2027** (EC 132/2023, ADCT art. 126).
- A exclusão mensal "a partir de 09/2026" alcança, na prática, **só as competências 09 a 12/2026**.
- A partir de 2027, o ICMS já fica fora da base da CBS por lei (LC 214/2025, art. 12, §2º, V).
- Conclusão: o valor financeiro do subprojeto está na **recuperação histórica** (03/2021 a 08/2026), não num motor mensal.
  Um relatório mensal leve basta para 09–12/2026.

**3. Urgência operacional, independente do sistema.**
- As competências 09/2026 e 10/2026 já venceram: o DARF de PIS/COFINS vence no dia 25 do mês seguinte.
- Não há confirmação de que a exclusão foi aplicada nelas.
- O Consistem respondeu ao chamado 621778 (01/10/2026) apenas com um artigo da base de conhecimento (FAQ 151013).
- **Confirmar com o contador antes de 25/12/2026** (vencimento da 11/2026).

**4. Estimativa grosseira do indébito.**
- Não é crédito reconhecido. Serve para dimensionar o esforço.
- O levantamento já feito lista **63 GNREs de DIFAL (código 100102) de 09/2023 a 02/2026, total R$ 1.476.669,51**.
- Fazendo R$ 1.476.669,51 × 9,25% (PIS 1,65% + COFINS 7,6%, se o regime foi não cumulativo em todo o período), o principal fica
  em ≈ **R$ 136,6 mil, sem SELIC**.
- Faltam três períodos no levantamento:
  - 03/2021 a 08/2023, que estava no sistema anterior;
  - 03/2026 a 08/2026;
  - a confirmação de que cada valor esteve de fato na base do PIS/COFINS.
- A planilha "Relatorio_DIFAL_Preenchido.xlsx" calcula o indébito como "DIFAL destacado − GNRE recolhida", o que dá **R$ 0,00**.
  **Essa metodologia está errada** para esta ação (ver §12).

**5. O DIFAL hoje é manual.**
- O Alan manda o PDF da NF ao contador, e o contador calcula e emite a GNRE. Exemplo: NF 1472, em 01–02/12/2026.
- Já houve erro de alíquota (17% em vez de 19%).
- Há **notificações automáticas** de SEFAZ de destino:
  - PB: Notificação 00188852/2026, já em parcelamento de 60 vezes;
  - CE: NR-2026-004351, no REFIS 2026.
- Na PB, a cobrança incluiu **remessas de locação (CFOP 6908)** e **simples faturamento (CFOP 6922)**.
- Conclusão: a auditoria precisa classificar a operação pelo CFOP, não só pela UF.

**6. O que já existe e evita integração paralela.**
- O Neo Admin já chama `comercial/v10/notaFiscalSaida` e `notaFiscalXML` (baixa o XML autorizado), mas **não guarda** nada.
- A **Vigilância Fiscal** já lê as saídas com itens e campos de DIFAL desde 08/2025. Ela tem:
  - um motor de DIFAL (`_shared/motor/difal.ts`);
  - uma regra S05;
  - uma tabela `aliquotas_uf` com todos os valores marcados **"[A CONFIRMAR]"**.
- **Decisão necessária (D-1):** qual sistema é dono do DIFAL. Isso evita dois motores divergentes.

**7. As regras estaduais variam muito.**
- Em pelo menos 8 UFs a base do não contribuinte é "única **por dentro**" (AC, AL, BA, CE, PI, RN, RO, SE).
- MG e MS aplicam **base dupla** também ao não contribuinte, o que é controvertido.
- AL e SE cobram **FCP de 1% sobre bens em geral**.
- O PA lista as NCMs 7308.40 e 7610 em **substituição tributária**, com risco de protocolo com MT a verificar.
- Conclusão: usar base simples para todas as UFs gera recolhimento a menor, e o histórico de 17%→19% mostra que a vigência precisa
  ser versionada.

**8. GNRE.**
- Existe web service oficial (GnreLoteRecepcao, GnreResultadoLote, GnreConfigUF), com certificado e-CNPJ. O manual oficial
  **não pôde ser lido**, porque o portal bloqueou o acesso automatizado.
- O emitente **não baixa os próprios XMLs** pela Distribuição DF-e. A fonte do XML de saída tem de ser o ERP.
- Recomendação: começar pela **alternativa C** (dados prontos para emissão manual, vinculados à NF) e avaliar a A
  (web service) depois.

**9. Recomendação de ordem.**
1. Fase 0: decisões e documentos, sem código.
2. Base tributária nacional versionada, validada pelo contador.
3. Ingestão de NF-e de saída com o XML guardado.
4. Simulador e cálculo pós-emissão.
5. Controle de GNRE e situação para a expedição.
6. **Recuperação histórica**, que começa a ser preparada já, porque os documentos da liquidação foram pedidos pelo escritório jurídico.
7. Exclusão mensal, só como relatório.
8. Monitoramento legislativo e indicadores.

---

## 2. Diagnóstico da arquitetura do Neo Admin

| Camada | Situação | Referência |
|---|---|---|
| Frontend | Next.js App Router + Tailwind + shadcn; um módulo é uma pasta; menu montado a partir da tabela `modulos` (`fiscal.difal` → `/fiscal/difal`) | `lib/nucleo/permissoes.ts:73,100-133` |
| Banco | Supabase/Postgres, RLS em tudo; migrations por faixa. **Fiscal: última 0207, próxima livre 0208** | `supabase/migrations/` |
| Permissões | Enum `nivel_acesso` (sem_acesso < consulta < operador < gestor < administrador); `tem_acesso_area()`, `nivel_area()`, `tem_acesso_modulo()`. O Fiscal tem papéis próprios (`fis_papel`: leitor, analista, revisor, contador, administrador) com escopo por empresa | `0001:7,89-99`; `0200:65-99` |
| Pendências | `publicar_pendencia(jsonb)` com dedupe `modulo + chave_origem`; modelo fiscal em `0206_fis_pendencias.sql` (gatilhos que não derrubam a gravação, rotina diária no pg_cron) | `0097:25`, `0206` |
| Anexos | Bucket `anexos` (25 MB) e bucket `fiscal` (20 MB, `fiscal.creditos/<empresa>/…`); sem update nem delete | `0004`, `0201:172-186` |
| Auditoria | `fn_auditoria()` (antes e depois em jsonb), `fn_bloquear_delete()` | `0001:196-224` |
| Interruptores | Modelo `administrativo.ged.indexar` (nasce `false`) | `0806:16` |
| Edge Functions | `supabase/functions/<area>-<modulo>-<funcao>`; segredo `x-sincronizacao-segredo` ou service role; pg_cron + pg_net com URL e segredo no Vault. **Nenhuma do Fiscal** | `nucleo-apps-pendencias/index.ts:31-55`, `0807` |
| Testes | Vitest (regras puras ao lado do código; SQL com PGlite rodando as migrations reais); Playwright `playwright.fiscal.config.ts` | `tests/db/harness.ts` |
| Visual | Estilo Consistem, `#d63e3d`, Roboto; `components/ui/table.tsx` obrigatório (classificação e filtro) | `docs/VISUAL.md` |

**Módulos fiscais já cadastrados no banco**, todos inativos: `fiscal.parcelamentos`, `fiscal.entradas`, `fiscal.notificacoes` e
`fiscal.vigilancia`. O único módulo fiscal em uso é **Fiscal > Créditos (`fiscal.creditos`)**.

**Lacunas de cadastro que o DIFAL expõe**
- `empresas` não tem UF nem IE. UF e IE existem só em `fis_estabelecimentos`, e só a matriz /0001-28 está implantada.
- `contrapartes` não tem UF, IE nem indicador de contribuinte.
- Não existe tabela de NF-e com itens. `com_notas` e `rec_notas_saida` guardam só cabeçalho e só um recorte (NF de pedido, ou NF
  ligada a título em aberto).

**Problemas técnicos encontrados.** Ficam só documentados aqui, sem correção:
1. A migration número 0163 existe duas vezes (`0163_crt_portadores_cartoes.sql` e `0163_rec_kits_sem_comodato.sql`).
2. A `0206` executa `select fis_pendencias_rotina()` ao ser aplicada, um efeito colateral na reaplicação.
3. A documentação do Fiscal Control está inconsistente:
   - `docs/fiscal-control/STATUS.md` diz "não publicada", e `fiscal-creditos.md` diz publicada em 22/10;
   - o comentário em `0200:62` cita um `permissoes.ts` que não existe (o real é `modulo.ts`).
4. Limites de tamanho: EFD de até 9 MB pela tela, server action de 10 MB e bucket de 20 MB. Uma EFD com C170 e o histórico de
   5 anos passam disso, então o processamento terá de ir para o Storage com Edge Function.
5. O branch local está atrás da `main`, e há uma worktree esquecida em `.claude/worktrees/rh-folha-cancelar-titulo`.

---

## 3. Recursos existentes reaproveitáveis

| Recurso | Uso na Central |
|---|---|
| Cliente HTTP do Consistem (`supabase/functions/_shared/consistem-receber.ts`: paginação, nova tentativa no erro 429, header `empresa`) | Ingestão de NF-e de saída e do cadastro de clientes, sem cliente novo |
| `com-pedidos-sincronizar` → `documentoDaNota` (`notaFiscalXML` e `danfeNotaFiscal` em base64) | Baixar o XML autorizado de cada chave. Hoje é entregue e descartado |
| Fiscal > Créditos: `fis_estabelecimentos`, `fis_periodos`, `fis_documentos` (versionados), `fis_divergencias`, `fis_tarefas`, `fis_decisoes`, `fis_creditos` + `fis_movimentos` (razão imutável) | Estabelecimento/UF de origem; competência; guarda de EFD, sentença e certidões; divergências; **o crédito judicial habilitado pode virar uma conta `fis_creditos`, com razão de compensações** |
| `lib/modulos/fiscal/creditos/efd-mensal.ts` | Ponto de partida do leitor da EFD-Contribuições. Hoje lê só saldos (M200/M600, 1100/1500) |
| Pendências (`0206`), atividades (`0207`), auditoria, `fn_bloquear_delete` | Fila do dia ("NF sem GNRE", "parâmetro vencendo", "divergência"), rastro e prova |
| Vigilância Fiscal: `normalizar-saida.ts`, `cadastros-saida.ts`, `motor/difal.ts`, regra S05 | Lógica pura a portar (com testes) ou a consumir. Ver decisão D-1 |
| `scripts/gravar-segredo.mjs`, `scripts/publicar.mjs` | Segredos e publicação, sem caminho novo |
| `components/ui/table.tsx` | Todas as grades |

---

## 4. Diagnóstico da integração com o Consistem

**Como funciona**
- Endereço base `https://erp.neoformas.com.br/api`.
- Autenticação: `Authorization: <token do CSMEN050>` (sem "Bearer") e `empresa: <codigo_erp>`.
- Segredo `CONSISTEM_API_KEY`, usado só em Edge Function.
- Não existe Swagger salvo no repositório. A referência ao vivo é `…/api/resources/documents`.

**Endpoints já chamados**
- **Financeiro:** `contasReceber`, `contasPagar`, `lancamentoContasPagar`, `titulosPagos`, `dadosBancarios`, `gruposFluxoCaixa`.
- **Cadastros:** `cliente`, `fornecedor`, `tipoNota`.
- **Comercial:**
  - `notaFiscalSaida` (situação 2 = emitida, 3 = cancelada; filtros de data de emissão);
  - `notaFiscalSaidaResumida`;
  - `notaFiscalSaida/{chave}/titulo`;
  - `notaFiscalSaidaPedido`;
  - `devolucaoNota`, `mdfe`, `danfeNotaFiscal`, `notaFiscalXML`.
- **Comissões:** `extratoComissoes`.

**O que serve ao DIFAL**
- A `notaFiscalSaida` traz itens com NCM, CFOP, CST e origem, valores proporcionais de frete, seguro e despesas, e campos de DIFAL.
  A Vigilância já normaliza esses campos.
- **Atenção:** pelo código da Vigilância, o Consistem grava o DIFAL e o FCP **só no cabeçalho** (`valICMSDest`, `valFCP`). Os campos
  por item podem vir vazios. Por isso, **o XML autorizado é a fonte de prova**: ele tem o grupo `ICMSUFDest` por item, `indFinal`,
  `indIEDest` e `idDest`.
- O cadastro `cliente` traz `estado`, `inscEstadual`, `inscSuframa` e `clienteEquipContri` (2 = contribuinte). O Neo Admin hoje
  descarta esses campos.

**Lacunas a confirmar com o suporte do Consistem**
1. Por quanto tempo o `notaFiscalXML` guarda o XML, se devolve o procNFe com protocolo, se cobre NF cancelada, e se a chamada por
   `codNota` + `dataEmissao` é ambígua entre séries.
2. Se `notaFiscalSaida` aceita janelas antigas e com que volume. Hoje o Consistem só tem dados **desde a sua implantação**.
3. Se os campos de DIFAL por item vêm preenchidos.
4. Onde ficam `indFinal` e `indIEDest` na API.
5. Se há serviço de eventos (carta de correção, cancelamento) e de exportação de SPED.
6. Se dá para criar um token só de leitura para o Fiscal.

**Histórico de sistemas** (risco para a recuperação):
- notas **antes de 09/2023** estão no "sistema anterior";
- de 09/2023 até a migração, no **Sankhya**;
- desde 2026, no **Consistem** (treinamento fiscal em 16–19/03/2026).

As datas exatas de cada troca precisam ser confirmadas (D-6). Para 2021–2026, a fonte uniforme é **EFD + XML**, não a API.

---

## 5. Matriz tributária das 27 UFs (pesquisada em 02/12/2026; NÃO validada)

**Premissas comuns**
- **Origem MT, alíquota interestadual de 12% para todas as UFs** (Res. SF 22/1989, porque os 7% valem só para saídas do S/SE exceto
  ES). Cai para 4% para importado ou conteúdo de importação acima de 40% (Res. SF 13/2012, CST de origem 1, 2, 3 ou 8). **[LEI]**
- Venda para dentro de MT é operação interna, sem DIFAL.
- **Quem recolhe** (LC 87/96, com a redação da LC 190/2022, art. 4º, §2º): **[LEI]**
  - destinatário **não contribuinte**: o remetente, isto é, a Neo;
  - destinatário **contribuinte** comprando para ativo, uso ou consumo: o próprio destinatário. Nesse caso a NF não leva
    `ICMSUFDest` e a Neo não recolhe.
- **Alíquota específica para alumínio ou estrutura metálica:** nenhuma encontrada nas 27 UFs.
  - O Conv. 52/91 não lista 7308.40.00 nem 7610.90.00 (a leitura do anexo ficou incompleta).
  - MG tem 12% para "máquinas e equipamentos industriais" de lista própria, provavelmente sem alcançar formas. **[A CONFIRMAR]**
- **NCM do produto:** o registro interno do caso de IPI indica 7610.90.00. Confirmar a NCM de cada item (formas, acessórios, peças).

### 5.1 Tabela por UF

Siglas da tabela:
- **NC** = não contribuinte, em que a Neo recolhe.
- **C** = contribuinte, em que o destinatário recolhe.
- **Única** = DIFAL = V × (int − inter).
- **Única por dentro** = a base inclui o ICMS do destino.
- **Dupla** = a base sai do ICMS da origem e entra o do destino.

| UF | Modal 2026 e vigência | Histórico desde 2021 | FCP aplicável ao alumínio | Base NC | Base C | Segurança |
|---|---|---|---|---|---|---|
| AC | 19% desde 01/04/2023 (LC 422/2022) | 17% até 03/2023 | não há FCP | Única por dentro (LC 55/97 art. 6º XII §9º) | Dupla (art. 6º XI §8º) | [LEI] (texto consolidado secundário) |
| AL | **20,5% desde 01/04/2026** (Lei 9.776/2025) | 17% → 19% (01/04/2023) → 20,5% | **1% geral (FECOEP, Lei 6.558/2004 art. 2º-A), carga de 21,5%** | Única por dentro (Lei 5.900/96 art. 6º XVIII §8º) | [A CONFIRMAR] (dupla segundo fonte secundária) | [LEI] para alíquota, FCP e NC |
| AP | 18% | sem alteração | não encontrado | **[CONTROV.]** lei traz dupla; RICMS art. 11-A seria única | Dupla (Lei 400/97) | [CONTROV.] |
| AM | 20% (LC 242/2022; efeito 29/03 ou 01/04/2023) | 18% | só produtos específicos | [A CONFIRMAR] | [A CONFIRMAR] | [A CONFIRMAR] |
| BA | 20,5% desde 07/02/2024 (Lei 14.629/2023) | 18% → 19% (22/03/2023) → 20,5% | só produtos específicos | Por dentro (Lei 7.014/96 art. 17 XI-A §14) | Dupla (art. 17 XI §13) | [LEI] |
| CE | 20% desde 01/01/2024 | 18% | FECOP só para produtos do art. 47 do Dec. 33.327/19 | "Base única e imposto por dentro" (N.E. 1/2024 art. 2º) | Dupla por dentro (N.E. 1/2024 art. 3º §1º), DAE 1090 | **[OFICIAL]** + [LEI] |
| DF | 20% desde 22/01/2024 (Lei 7.326/2023) | 18% | fundo de 2% só para produtos listados | Única por dentro de 20% (COTRI 31/2024) | Dupla (COTRI 31/2024) | [OFICIAL] |
| ES | 17% | 17% (aumento revogado antes de vigorar) | só produtos listados | [A CONFIRMAR] (indício de única) | Dupla desde 01/01/2023 (fonte secundária) | [A CONFIRMAR] |
| GO | 19% desde 01/04/2024 (Lei 22.460/2023) | 17% | Protege 2% só para supérfluos | Única, V ÷ (1 − 19%) (Parecer GEOT 77/2024) | Dupla | [OFICIAL] |
| MA | **23% desde 23/02/2025** (Lei 12.426/2024) | 18% → 20% (01/04/2023) → 22% (19/02/2024) → 23% | só produtos específicos | Por dentro pela lei (Lei 7.799/2002 art. 13 §10), sem fórmula oficial | Dupla por dentro (SC 1/2024) | C [LEI]; NC [A CONFIRMAR] |
| MG | 18% (Lei 6.763/75 art. 12 I d.1) | 18% | FEM 2% só para lista fechada (não alcança alumínio) | **Dupla/por dentro (art. 13 §1º-C)** | Dupla (art. 13 §1º-A) | [LEI], mas **[CONTROV.]** para NC |
| MS | 17% (Lei 1.810/97 art. 41); **projeto de 19% ou 19,5% em tramitação (nov/2026)** | 17% | Fecomp 2% só para produtos sujeitos | **Dupla também para NC desde 01/04/2023** (Lei 5.993/2022) | Dupla (IN SAT 4/2023) | **[CONTROV.]**; conferir o DOE depois de 17/12/2026 |
| MT | 17% (interna; não é destino de DIFAL) | 17% | — | não se aplica | não se aplica | [OFICIAL] |
| PA | 19% desde 16/03/2023 (Lei 9.755/2022) | 17% | não há | **[CONTROV.]** (SC 5/2025: única; Lei 8.315/2015: dupla) | [A CONFIRMAR] | **Risco de ST: ver §5.3** |
| PB | 20% desde 01/01/2024 (Lei 12.788/2023) | 18% | FUNCEP só para supérfluos | **[CONTROV.]** (Dec. 42.843/2022: única; fonte secundária: dupla) | [A CONFIRMAR] | GNRE com guia separada para FCP (Dec. 42.843 art. 5º §2º) |
| PE | 20,5% desde 01/01/2024 (Lei 18.305/2023) | 18% | FECEP só para os anexos | Tendência a por dentro (Lei 15.730 art. 12 §20) | Dupla por dentro (art. 12 XI §1º) | C [LEI]; NC [A CONFIRMAR]; **SEFAZ-PE retém NF sem DIFAL** |
| PI | **22,5% desde 01/04/2025** (Lei 8.558/2024) | 18% → 21% (08/03/2023) → 22,5% | só produtos específicos | Única por dentro (RICMS art. 29; Comunicado UNATRI 3/2023) | Dupla por dentro (art. 28) | [OFICIAL] + [LEI] |
| PR | 19,5% (Lei 21.850/2023; vigência 13 ou 18/03/2024) | 18% → 19% (13/03/2023) → 19,5% | FECOP só para produtos listados | Única (RICMS-PR art. 8º IX) | Dupla (art. 8º §12) | [A CONFIRMAR] (dispositivo dos 19,5% não localizado) |
| RJ | **20% + FECP 2% = 22%** desde 20/03/2024 (Lei 10.253/2023) | 18% + 2% | **FECP 2% geral, entra no DIFAL** (guia única segundo o portal) | Única (portal SEFAZ-RJ) | [CONTROV.] | [OFICIAL] (trecho indexado) |
| RN | 20% desde 20/03/2025 (Lei 11.999/2024) | 18% → 20% (04/2023, temporária) → 18% (2024) → 20% | FECOP só para a lista do art. 30-A | Por dentro (RICMS art. 10 XXVIII §27) | [A CONFIRMAR] | [LEI] parcial |
| RO | 19,5% desde 12/01/2024 (Lei 5.634/2023) | 17,5% | só produtos listados | Única por dentro (RICMS art. 15 X, 16 §3º, 17) | Dupla (art. 15 §2º) | [LEI] para a base; 19,5% [A CONFIRMAR] |
| RR | 20% (Lei 1.767/2022, ≈ 30/03/2023) | 17% | não encontrado | [A CONFIRMAR] | [A CONFIRMAR] | [A CONFIRMAR] |
| RS | 17% desde 01/01/2022 | 17,5% em 2021 | AMPARA só para produtos específicos | Única (Dec. 56.432/2022, fonte secundária) | Dupla por dentro (FAQ da Receita-RS) | C [OFICIAL]; NC [A CONFIRMAR] |
| SC | 17% (Lei 10.297/96 art. 19 I); os 12% "para contribuinte" **não** valem para ativo | 17% | **não tem FCP** | Única por dentro (art. 10 XI §7º) | Dupla (art. 10 IX §6º) | **[LEI]** |
| SE | 19% | 18% → 22% (20/03/2023, janela **[CONTROV.]**) → 19% | **1% geral desde 01/05/2023**; incide no NC; **não incide no ativo de contribuinte**; código próprio 0150 | Por dentro (Lei 3.796/96 art. 11 §12) | [A CONFIRMAR] | FCP [OFICIAL] |
| SP | 18% | 18% | FECOEP só para produtos específicos | Única (Conv. 236; exigível desde 01/04/2022) | Dupla desde 14/03/2022 (Lei 17.470/2021) | C [LEI]; NC secundária; **Portal DIFAL-SP permite apuração consolidada** |
| TO | 20% (Lei 4.141/2023); **STF (ADI 7.375) só admitiu a cobrança desde 01/01/2024** | 18% | só produtos listados | [A CONFIRMAR] | Dupla (Consulta 65/2021) | C [OFICIAL] |

**Vigência histórica:** a matriz precisa cobrir **2021–2026**, porque a recuperação usa o DIFAL efetivamente destacado e não um
recálculo. O histórico é necessário para **auditar** se o DIFAL destacado estava certo, por exemplo o caso 17%→19%.

### 5.2 Fontes principais (todas consultadas em 02/12/2026)

- **Federais**
  - LC 87/96 consolidada: https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm
  - Conv. ICMS 236/2021: https://www.confaz.fazenda.gov.br/legislacao/convenios/2021/CV236_21
  - Res. SF 22/1989: https://www2.camara.leg.br/legin/fed/ressen/1989/resolucao-22-19-maio-1989-481183-publicacaooriginal-1-pl.html
  - Portal nacional do DIFAL: https://dfe-portal.svrs.rs.gov.br/Difal/Aliquotas (oficial, mas **desatualizado**: ainda mostra CE 18% e AL 19%)
- **CE**: http://servicos.sefaz.ce.gov.br/internet/download/dae/Informacoes_do_DIFAL_no_Ceara-v2.pdf
- **PE**
  - Lei 15.730: https://www.sefaz.pe.gov.br/Legislacao/Tributaria/Documents/legislacao/Leis_Tributarias/2016/Lei15730_2016.htm
  - NF retida por DIFAL: https://www.sefaz.pe.gov.br/Servicos/ICMS/Paginas/NF_retida_DIFAL.aspx
- **RO**: https://www.sefin.ro.gov.br/portalsefin/anexos/D23-27901---Altera,-acresce-e-revoga-dispositivos-do-RICMS_RO-(Regulamenta-o-ICMS-DIFAL).pdf
- **SC**: https://legislacao.sef.sc.gov.br/legtrib_internet/HTML/Leis/1996/Lei_96_10297.htm e https://www.sef.sc.gov.br/saiba-mais/difal-lc-190-22
- **SP**: https://portal.fazenda.sp.gov.br/servicos/difal/Paginas/Sobre.aspx e https://legislacao.fazenda.sp.gov.br/Paginas/Lei-17470-de-2021.aspx
- **MG**
  - Lei 6.763: https://www.fazenda.mg.gov.br/export/sites/fazenda/empresas/legislacao_tributaria/leis/lei_6763_1975_seca.pdf
  - Acórdão do Conselho de Contribuintes sobre base dupla: https://www.fazenda.mg.gov.br/secretaria/conselho_contribuintes/acordaos/2025/3/25255253.pdf
- **RJ**: https://portal.fazenda.rj.gov.br/pagamentos/aliquotas-internas/ (lido por trecho indexado; o acesso direto foi bloqueado por IP)
- **RS**: https://atendimento.receita.rs.gov.br/como-devo-calcular-o-icms-das-compras-interestaduais-difal
- **DF (COTRI 31/2024)**, **GO (Parecer GEOT 77/2024)**, **MS (IN SAT 4/2023)**, **AC**, **AL**, **BA**, **MA**, **PI**, **RN**, **PB**: texto
  oficial reproduzido em legisweb.com.br e normasbrasil.com.br. A reprodução é fiel, mas o site **não é oficial**: conferir no diário
  oficial antes de validar.
- **Econet:** não usada. Pode servir de conferência complementar na validação.

### 5.3 Alertas da matriz

1. **Substituição tributária no Pará.** O Dec. 2.401/2022 (RICMS-PA, Anexo XIII) lista as NCMs **7308.40.00/7308.90**
   (CEST 10.048.00, "material para andaimes, para construção") e **7610** (CEST 10.071.00).
   - Pela página do CONFAZ, MT não assina o Protocolo 26/10.
   - Os Protocolos 85/11, 196/09 e 60/11 **não foram verificados**.
   - Se houver acordo MT–PA, a Neo teria de reter ST. **Conferir antes da próxima venda ao PA** (há contrato de 2026 com obra em
     Santarém).
2. **Base dupla para não contribuinte (MG, MS)** é controvertida. A regra deve ser parametrizada com os dois cenários e com a
   escolha do contador registrada.
3. **Alíquotas em mudança:** MS (projeto 19%/19,5%) e possíveis leis de fim de ano para 2027. É o caso de uso do monitoramento (§11).
4. **Vigência da LC 190:** a cobrança do DIFAL de não contribuinte vale desde **abril/2022** (Tema 1.266 do STF e ADIs 7066/7070/7078).
   Isso é relevante para o histórico de 2021–2022.

---

## 6. Matriz de base simples × base dupla

**Fórmulas.** V = valor da operação já com o ICMS da origem; inter = 12%; int = alíquota interna do destino; fcp = adicional.

| Método | Fórmula | Fundamento | Onde se usa (NC) |
|---|---|---|---|
| **Única simples** | DIFAL = V × (int − inter); FCP = V × fcp | Conv. 236, cl. 2ª §1º ("base única = valor da operação") | RJ, SP, PR, RS; PB pelo decreto; PA pela SEFA [ver cada UF; quase todas A CONFIRMAR] |
| **Única por dentro** | B = (V − V × inter) ÷ (1 − int); DIFAL = B × int − V × inter; FCP = B × fcp | LC 87 art. 13 X e §7º (base formada com a alíquota interna do destino) | AC, AL, BA, CE, DF, GO, PI, RN, RO, SC, SE; provável em MA, PE |
| **Dupla** | B = (V − V × inter) ÷ (1 − int [+ fcp, conforme UF]); DIFAL = B × int − V × inter | LC 87 art. 13 IX e §6º (contribuinte); estendida a NC por MG e MS | **C em quase todas as UFs**; NC em MG e MS [CONTROV.] |

**Observação.** A "única por dentro" e a "dupla" dão o mesmo número quando V já está sem nenhum ICMS do destino. A diferença
entre os estados está em **qual valor entra como V** e se o **FCP entra no divisor**. Esses dois pontos precisam ser parâmetros
separados (`fcp_no_divisor`), não um rótulo.

**Exemplo numérico** (V = R$ 100.000,00; inter 12%; int 19%; FCP 2%; sem IPI):

| Cenário | Base | DIFAL | FCP | Total ao destino |
|---|---|---|---|---|
| Única simples | 100.000,00 | 7.000,00 | 2.000,00 | **9.000,00** |
| Por dentro / dupla, FCP fora do divisor | 88.000 ÷ 0,81 = 108.641,98 | 8.641,98 | 2.172,84 | **10.814,82** |
| Por dentro / dupla, FCP no divisor (21%) | 88.000 ÷ 0,79 = 111.392,41 | 9.164,56 | 2.227,85 | **11.392,41** |

A diferença entre o cenário mais barato e o mais caro é de 26% neste exemplo.
- Aplicar base simples onde o estado exige por dentro gera **recolhimento a menor**, que vira notificação, como já ocorreu na PB e no CE.
- Aplicar por dentro onde a regra é simples gera **pagamento a maior**.

**Riscos e controvérsias**
- Não há decisão do STF sobre a base dupla. A ADI 7158 tratou de outro tema (o local da entrada física).
- Os conselhos estaduais (MG) mantêm autuações por base dupla.
- Quando houver IPI, ele entra na base na venda a consumidor final (LC 87 art. 13 §2º, a contrario).

**Regra do sistema:** quando o parâmetro da UF estiver [CONTROV.] ou [A CONFIRMAR], o simulador mostra **os cenários lado a
lado** e **não libera a guia** sem a escolha registrada por quem tem o papel `contador`.

---

## 7. Regras de FCP

| Situação | UFs | Efeito |
|---|---|---|
| FCP **geral**, alcança o alumínio | **RJ** (FECP 2%), **AL** (FECOEP 1%), **SE** (1%; não incide no ativo de contribuinte) | Entra no DIFAL de não contribuinte |
| FCP só para produtos específicos ou supérfluos (não alcança o alumínio, a confirmar pelas listas) | BA, CE, DF, ES, GO, MA, MG, MS, PB, PE, PI, PR, RN, RO, SP, TO, AM, RS | Zero para este produto |
| Sem FCP | AC, PA, SC (AP e RR não encontrados) | Zero |

**Detalhes**
- **Código GNRE:**
  - 100129 = FCP por operação; 100137 = FCP por apuração (confirmado em material da SEFAZ-RJ e da SEFAZ-CE);
  - SE usa código próprio 0150;
  - a PB exige guia separada.
- **Regra do sistema:** o FCP é um parâmetro por UF **e por NCM**, com lista de NCMs sujeitas. Nunca é aplicado automaticamente
  sem parâmetro validado.

---

## 8. Fundamentação legal e fontes oficiais

| Tema | Fundamento | Situação |
|---|---|---|
| DIFAL | CF art. 155 §2º VII e VIII (EC 87/2015); LC 87/96 arts. 4º §2º, 11 V e §7º, 12 XV/XVI, 13 IX/X e §§1º, 3º, 6º, 7º, 20-A, 24-A (LC 190/2022) | [LEI] |
| Convênio | Conv. ICMS 236/2021 (substituiu o 93/2015; efeitos desde 01/01/2022) | [LEI] |
| STF | Tema 1.093 e ADI 5469 (exige LC); ADIs 7066/7070/7078 e Tema 1.266 (noventena; cobrança desde abril/2022); ADI 7158 (§7º do art. 11) | [OFICIAL] |
| Alíquotas interestaduais | Res. SF 22/1989; Res. SF 13/2012; Conv. 38/2013 (FCI) | [LEI] / 13/2012 [A CONFIRMAR] no texto |
| Construtoras | Súmula 432/STJ (insumos; anterior à EC 87; **não** garante que toda construtora é não contribuinte) | [OFICIAL], aplicação [CONTROV.] |
| PIS/COFINS | Tema 69/STF (ICMS destacado, modulação a partir de 15/03/2017); **Tema 1.372/STJ** (REsp 2.174.178/SC, 2.181.166/SP, 2.191.532/ES; julgado em 20/08/2026, publicado em 28/08/2026); Parecer SEI 71/2025/MF (PGFN estende a dispensa de contestar ao DIFAL); Leis 10.637 e 10.833 art. 1º | [OFICIAL] |
| Compensação | CTN art. 170-A; Lei 9.430 art. 74 e 74-A (limite mensal para créditos de R$ 10 milhões ou mais, Lei 14.873/2024); habilitação no e-CAC (IN RFB 2.055/2021); PER/DCOMP; prazo de 5 anos do trânsito; SELIC (Lei 9.250/95 art. 39 §4º) | [OFICIAL] / artigos da IN [A CONFIRMAR] |
| Escrituração | EFD-Contribuições: ajuste de redução no M210/M610 detalhado em M215/M615 (tabela 4.3.18); extemporâneo no 1050; processo no 1010/1011 | [A CONFIRMAR] (conferir no Guia Prático vigente) |
| Reforma | EC 132/2023 (ADCT 125–133); LC 214/2025 art. 12 §2º V; NT 2025.002 (IBS/CBS informativos em 2026) | [LEI] / posição estadual sobre a base do ICMS [CONTROV.] |

**URLs-chave**
- Tema 1.372/STJ: https://processo.stj.jus.br/repetitivos/temas_repetitivos/pesquisa.jsp?novaConsulta=true&tipo_pesquisa=T&cod_tema_inicial=1372&cod_tema_final=1372
- Tema 1.266/STF: https://portal.stf.jus.br/jurisprudenciaRepercussao/verTeseTema.asp?numTema=1266
- Habilitação de crédito judicial: https://www.gov.br/pt-br/servicos/habilitar-credito-tributario-decorrente-de-decisao-judicial-transitada-em-julgado
- Perguntas e respostas da Receita sobre crédito judicial: https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/utilizacao-de-creditos/utilizacao-de-creditos-decorrentes-de-decisao-judicial.pdf
- Lei 14.873/2024: https://planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14873.htm
- EC 132/2023: https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc132.htm

---

## 9. GNRE: análise e viabilidade de integração

**O que existe**
- **Portal Nacional** gnre.pe.gov.br, com web services:
  - **GnreLoteRecepcao**: envia o lote XML e devolve o recibo;
  - **GnreResultadoLote**: devolve situação, linha digitável e código de barras;
  - **GnreConfigUF**: regras por UF (receitas, detalhamento, produto, tipo de documento de origem, campos extras);
  - consulta de guia.
- Leiaute 2.00; o manual de integração está na versão 2.15. [A CONFIRMAR] O portal **bloqueou** o acesso automatizado, então o
  manual oficial não foi lido.
- Autenticação por certificado **e-CNPJ ICP-Brasil (A1/A3)** em TLS mútuo. [A CONFIRMAR] É o padrão dos web services fiscais.

**Exceções e variações por UF**
- **Códigos de receita:**
  - 100102 = DIFAL não contribuinte por operação; 100110 = por apuração;
  - 100129 = FCP por operação; 100137 = FCP por apuração;
  - cada UF aceita um subconjunto, e o **GnreConfigUF é a fonte**.
- **SP:** DARE ou GNRE por operação, ou **apuração consolidada no Portal DIFAL-SP**.
- **RS:** portal próprio que gera a guia por NF-e.
- **CE:** aceita DAE próprio.
- **SC:** três caminhos (inscrição de substituto, DARE pelo SAT ou GNRE com a chave).
- **PE:** **retém a NF-e** sem DIFAL.
- **Inscrição de substituto na UF de destino:** com IE de substituto, o recolhimento passa a ser mensal (até o dia 15 do mês
  seguinte, Conv. 236 cl. 6ª §2º). Sem inscrição, a guia é por operação e **acompanha o transporte** (cl. 5ª).
- **Retorno em PDF:** não confirmado. A guia pode ser montada a partir da linha digitável e do código de barras. [A CONFIRMAR]

**Alternativas**

| | Descrição | Prós | Contras | Recomendação |
|---|---|---|---|---|
| **A. Web service oficial** | Edge Function monta o lote XML, assina e envia com o e-CNPJ, consulta o resultado, guarda linha digitável e recibo | Zero digitação; vínculo automático NF↔guia | Exige o **certificado A1** no Supabase (segredo, como no NEOControl); manual não lido; regras do ConfigUF por UF; homologação; risco de emitir guia errada em lote | Fase posterior, depois de 2 a 3 meses da C sem divergência |
| **B. Arquivo para importar no portal** | Gera lote XML/TXT para o upload do portal | Sem certificado no servidor | **Não confirmado** que o portal aceita upload de lote sem web service | Investigar no manual; não planejar antes |
| **C. Dados prontos para emissão manual** | A tela mostra por NF: UF, código de receita, valor, vencimento, documento de origem (chave), detalhamento, com botão "copiar" e link para o portal da UF; o usuário anexa o PDF e o sistema lê linha digitável e valor | Rápido, sem certificado, mantém a conferência humana | Ainda há digitação no portal | **Começar por aqui (Fase 5)** |
| Provedor pago com API de GNRE | Existe no mercado | Rápido | Custo, dependência, dados fiscais em terceiro | Só se a A se mostrar inviável |

**Ciclo de vida da guia** (estados, todos auditados e sem exclusão):

`a_emitir` → `emitida` (número, linha digitável, vencimento, PDF anexado) → `paga` (data, valor pago, comprovante)

Desvios possíveis: `divergente` (valor pago ≠ calculado) e `cancelada` (com motivo; a NF cancelada gera esta pendência).

**Vínculo opcional com Contas a pagar:** decisão D-7, porque hoje quem paga é o financeiro.

---

## 10. Análise da decisão judicial da Neo Formas

### 10.1 Documentos localizados

| Documento | Onde | Lido? |
|---|---|---|
| Comprovante de protocolo e guia de distribuição (13/03/2026) | E-mail do escritório jurídico, 13/03/2026 | metadados |
| Petição inicial | E-mail de 13/03/2026 (anexo "Petiçãoinicial.pdf") | **não lida** (pedido reproduzido na sentença) |
| Levantamento das GNREs de DIFAL dos últimos 5 anos + cópias de NFs, GNREs e comprovantes | E-mail de 26/03/2026; Drive "Relatorio_DIFAL_Preenchido.xlsx" | lido (§12.4) |
| Decisão liminar (indeferimento, 24/03/2026) | E-mail de 16/04/2026 | metadados (motivo: falta de garantia do juízo) |
| Agravo de Instrumento 1013752-46.2026.4.01.0000 | E-mail de 16/04/2026 | metadados |
| **Sentença tipo A, 01/09/2026** (Id 2283248449, Juiz Federal Cesar Augusto Bearsi) | E-mail de 21/09/2026 | **lida na íntegra** |
| Orientação ao contador e perguntas ao escritório (22/09/2026) | E-mails do Alan | lido |
| Parecer SEI 71/2025/MF (PGFN) | Drive | trecho |
| **Certidão de trânsito em julgado** | — | **NÃO LOCALIZADA** |
| Resposta do escritório às perguntas de 22/09 (termo inicial, período pós-ajuizamento, modalidade) | — | **NÃO LOCALIZADA** |
| Parecer do contador sobre a aplicação em 09/2026 e 10/2026 | — | **NÃO LOCALIZADO** |
| EFD-Contribuições, DCTF/DCTFWeb e DARFs de 03/2021 a 08/2026 | — | **não localizados no Neo Admin** (o contador está providenciando) |

### 10.2 O que a sentença diz (fatos)

- **Processo:** 1008000-60.2026.4.01.3600, procedimento comum cível, 3ª Vara Federal Cível da SJMT.
  - Partes: Neo Formas para Concreto Ltda × União (Fazenda Nacional).
  - Valor da causa: R$ 100.000,00. Sigilo nível 0 (público).
- **Dispositivo:**
  - "JULGO PROCEDENTES os pedidos (…) para autorizar (…) a apurar e recolher o PIS e COFINS, decorrentes de sua atividade, com a
    exclusão, sobre as respectivas bases de cálculo, dos valores correspondentes ao 'ICMS-DIFAL' (…), nos termos do Tema
    n. 1.372/STJ";
  - reconsidera a decisão agravada e **defere a tutela** quanto à não incidência e à abstenção de cobrança;
  - autoriza a **repetição (restituição ou compensação)** "desde o quinquênio que precedeu o ajuizamento", com **SELIC desde cada
    recolhimento**, sem outro índice nem juros (Lei 9.250/95 art. 39 §4º);
  - "A restituição, entretanto, deverá aguardar o trânsito em julgado."
- **Também consta:**
  - honorários pelos mínimos do art. 85 §3º do CPC sobre o valor da condenação;
  - custas em reembolso;
  - **não sujeita a reexame necessário**;
  - depois do trânsito, intimação para cumprimento em 15 dias (art. 535 do CPC).
- **Fundamentos:**
  - RE 240.785; Tema 69/STF ("ICMS destacado", na fundamentação);
  - REsp 2.128.785/RS;
  - Tema 1.125/STJ (ICMS-ST);
  - **Tema 1.372/STJ**: "O ICMS-DIFAL não compõe a base de cálculo da Contribuição ao PIS e da COFINS". Julgado em 20/08/2026,
    publicado em 28/08/2026; a sentença registra "ainda não transitou em julgado".
- **Preliminar rejeitada:** a União alegou falta de interesse ("não há incidência de PIS/COFINS sobre tal parcela"). O juiz
  entendeu que o DIFAL é destacado e o fisco o considera receita bruta.
- **Prescrição:** "Encontram-se prescritas as prestações anteriores a 12/03/2021."

### 10.3 Ambiguidades e lacunas. Não presumir; levar ao escritório jurídico

| # | Ponto | O que se sabe | Por que importa |
|---|---|---|---|
| J1 | **Trânsito em julgado** | Em 21/09 o escritório informou que a União "apontou desinteresse" em recorrer. Não há certidão | Sem trânsito não há compensação nem habilitação (170-A). A tutela vale para a exclusão mensal |
| J2 | **Termo inicial** | A sentença diz 17/03/2021 (repetição) e 12/03/2021 (prescrição); o escritório disse 13/03/2021. Ajuizamento em 12 ou 13/03/2026. A capa do PJe mostra "última distribuição 07/08/2026" (redistribuição após suspeição) e houve uma distribuição cancelada (1007973-77) | Define as competências de 03/2021 (parcial?) e o primeiro recolhimento alcançado |
| J3 | **Período depois do ajuizamento** (03/2026 → competência anterior à aplicação da exclusão) | O Alan perguntou em 22/09; sem resposta | Esses recolhimentos também são indevidos pela tese; precisam entrar no cálculo |
| J4 | **"ICMS-DIFAL destacado" × recolhido** | A inicial pede o destacado; a fundamentação cita o Tema 69 (destacado); o **dispositivo diz só "valores correspondentes ao ICMS-DIFAL"** | Normalmente coincidem (vICMSUFDest = GNRE), mas divergem em NF com DIFAL errado, NF cancelada e guia paga em notificação |
| J5 | **FCP** | Não mencionado. O Tema 1.372 fala em "ICMS-DIFAL" | O FCP do RJ, AL e SE é adicional de ICMS; incluir ou não muda o valor |
| J6 | **Alcance** | O dispositivo não limita a não contribuinte. Na prática, só o DIFAL **suportado pela Neo** (venda a não contribuinte, `ICMSUFDest`) pode estar na receita dela | O DIFAL do destinatário contribuinte não é da Neo e não pode entrar |
| J7 | **Regime tributário no período** | Hoje Lucro Real, não cumulativo. Na ação do ICMS próprio (1042881-97.2025), a União alegou período no **Simples Nacional** | Competências no Simples não têm PIS/COFINS apurado à parte, logo não há indébito nesta ação. Pode reduzir o período útil |
| J8 | **Modalidade** | Restituição (precatório/RPV) ou compensação após habilitação (D-3). Pelo Tema 1.262/STF [A CONFIRMAR], não cabe restituição em dinheiro na via administrativa de indébito judicial | Define o fluxo e o controle do crédito |
| J9 | Erro material | O dispositivo chama a autora de "Impetrante" | Irrelevante, mas convém registrar para a liquidação |

**Diferença entre direito próprio e jurisprudência geral**
- A Neo tem **título judicial próprio**, que inclui o direito de repetir.
- O Tema 1.372 e o Parecer PGFN 71/2025 dão **segurança adicional para a exclusão corrente** (a Receita fica impedida de autuar),
  mas **não** substituem a sentença para a recuperação do passado.
- O sistema deve guardar a sentença como fundamento e o tema como reforço.

**Ações paralelas** (fora deste escopo, mas devem ser tratadas no mesmo cadastro de processos para evitar dupla contagem):
- 1042881-97.2025 (ICMS próprio): liminar deferida;
- 1042897-51.2025 (ICMS-ST): aguarda mérito.

---

## 11. Metodologia da exclusão mensal (competências 09/2026 a 12/2026)

**Por que é leve:** são só 4 competências, porque o PIS e a COFINS deixam de existir em 2027. Não vale construir um motor de
apuração. O sistema produz **um relatório de conferência por competência** para o contador e confere a EFD transmitida.

**Passo a passo**
1. Selecionar as NF-e de saída da competência com `idDest = 2`, `indFinal = 1`, `indIEDest = 9` e grupo `ICMSUFDest` preenchido,
   **pelo XML**. Excluir as canceladas e tratar as devoluções do período (estorno proporcional).
2. Somar `vICMSUFDest` e, conforme a decisão J5, `vFCPUFDest`. Isso dá o **DIFAL juridicamente excluível**. Mostrar ao lado o
   total de GNREs pagas da competência, só para conferência (J4).
3. Base PIS/COFINS ajustada = base informada na EFD (M210/M610 ou C170/C175) − DIFAL excluível.
   - Mostrar também a base original e a exclusão do ICMS próprio (Tema 69), para não excluir duas vezes.
4. PIS = base ajustada × 1,65%; COFINS = × 7,6% (não cumulativo; confirmar alíquotas e eventuais receitas com outra alíquota).
5. Comparar com M210/M610 e com o DARF pago, e registrar a divergência.
6. Gerar a memória de cálculo (NF por NF) e o relatório para o contador, com referência ao processo para o registro **1010**.
7. Status por competência: `calculada` → `conferida_contador` → `escriturada` (EFD transmitida, recibo anexado).

**Atenção operacional:**
- 09/2026 e 10/2026 já venceram. Se a exclusão não foi aplicada, esses meses **entram na recuperação**: o caminho é retificar a
  EFD ou compensar depois do trânsito, a critério do contador.
- O sistema deve marcar a competência como "exclusão não aplicada na origem", em vez de presumir.

---

## 12. Metodologia da reconstrução histórica (03/2021 → 08/2026)

### 12.1 Princípios
- Cada valor tem **origem rastreável**: arquivo, registro, linha, hash do arquivo, quem importou e quando.
- **Estimado ≠ validado ≠ habilitado ≠ compensado.** Cada estado é separado, e o painel nunca soma estados diferentes.
- O cálculo nunca usa a matriz da §5 para "recalcular" o DIFAL do passado. Ele usa o **DIFAL que efetivamente esteve na receita**.
  A matriz só **audita** se o DIFAL destacado estava certo.

### 12.2 Por competência
1. **Regime:** confirmar se a competência era Lucro Real não cumulativo (J7). Simples Nacional ou presumido ficam fora ou têm
   regra própria.
2. **Base original:** EFD-Contribuições transmitida (a última retificadora): M210/M610 (base e contribuição apurada), C170/C175
   (base por documento) e 1010/1050.
3. **DIFAL da competência:**
   - fonte primária: XML (`vICMSUFDest`, `vFCPUFDest`) das NFs de saída a não contribuinte;
   - fonte secundária: GNREs pagas (código 100102/100129) com a NF vinculada;
   - fonte terciária: EFD ICMS/IPI **E300/E310/E316** (apuração do DIFAL/FCP por UF).
   - Regra de conflito: quando as três divergem, **não escolher automaticamente**; abrir divergência.
4. **Prova de que o DIFAL estava na base:** conferir se a base do C170 (VL_BC_PIS) do item é o valor da operação sem dedução do
   DIFAL. Se a base já estava reduzida em algum mês, aquele mês não gera indébito.
5. **Indébito do mês** = DIFAL excluível × alíquota efetiva (1,65% + 7,6%), limitado ao que foi efetivamente pago (DARF), menos
   créditos já usados ou compensações anteriores para a mesma rubrica (evitar duplicidade com o processo do ICMS próprio).
6. **SELIC:** fator acumulado da data de **cada recolhimento** (DARF) até a data do cálculo, pela tabela oficial da Receita
   importada com fonte e data. Não fixar no código.
7. **Memória por competência**, com notas, guias, registros da EFD, DARF e fator SELIC, mais a consolidação do período.

### 12.3 Estados do valor

`estimado` → `apurado` (fontes completas) → `validado_contador` → `validado_juridico` → `apresentado_liquidacao` →
`habilitado` (despacho da Receita) → `compensado`/`restituído` (PER/DCOMP ou precatório; saldo em `fis_creditos`)

### 12.4 Sobre os levantamentos já existentes

**"Relatorio_DIFAL_Preenchido.xlsx" (Drive, 26/03/2026)**
- Contém 63 GNREs de 09/2023 a 02/2026, total R$ 1.476.669,51.
- Problemas:
  - a aba de resumo preenche só 5 meses (R$ 629.062,30);
  - calcula o indébito como "destacado − recolhido = 0";
  - cita o Tema 69 em vez da sentença e do Tema 1.372;
  - tem uma GNRE para **MT** (nº 50, R$ 1.740,00, 02/2025) que não deveria existir numa saída interna. Verificar.
- Serve como **fonte secundária** e lista de conferência, não como cálculo.

**"Planilha_Ajustada_-_Exclus_o_do_DIFAL…csv" (Drive, 03/2025)**
- Modela "Valor total da NF = mercadoria + ICMS interestadual + DIFAL".
- Isso não corresponde à NF-e: o `vICMSUFDest` **não** soma no `vNF`, e o ICMS próprio já está dentro do preço.
- Não usar como metodologia.

**Estimativa do e-mail de 06/2025** (R$ 20 milhões × 7% × 9,25% ≈ R$ 129,5 mil por ano)
- Serve para ordem de grandeza da economia corrente.
- Não vale para 2027 em diante (fim do PIS/COFINS).

---

## 13. Dados necessários para a recuperação

| Dado | Período | Fonte provável | Situação |
|---|---|---|---|
| EFD-Contribuições transmitidas (todas as retificadoras) + recibos | 03/2021–08/2026 | Contador / ReceitanetBX | pedido em 22/09; não recebido |
| EFD ICMS/IPI (E300/E310/E316, C100/C190) | idem | Contador / ReceitanetBX | não recebido |
| XML autorizado de todas as NF de saída interestaduais | idem | Consistem (desde a implantação), Sankhya (09/2023→), sistema anterior (até 08/2023), contador | **a localizar**; o Ambiente Nacional não entrega ao emitente |
| GNREs e comprovantes | idem | já levantado (09/2023–02/2026); falta 03/2021–08/2023 e 03–08/2026 | parcial |
| DARFs de PIS/COFINS (8109/2172 ou os códigos usados) e DCTF/DCTFWeb | idem | e-CAC / contador | não recebido |
| PER/DCOMPs e compensações já feitas | idem | e-CAC | **verificar** para evitar duplicidade |
| Regime tributário por ano (Simples/Presumido/Real) | 2021–2026 | Contrato social, opções, ECF | **verificar (J7)** |
| Razão contábil das receitas e do ICMS-DIFAL | idem | contabilidade | pedido em 22/09 |
| Tabela SELIC acumulada | até a data do cálculo | Receita Federal | importar com a fonte |
| Certidão de trânsito em julgado e decisões posteriores | — | escritório jurídico | **faltando** |

---

## 14. Arquitetura proposta

**Lugar:** módulo `fiscal.difal` ("Fiscal > DIFAL e Tributos") no Neo Admin. Usa o mesmo núcleo, os papéis `fis_*` e o padrão do
Fiscal > Créditos.
- A **recuperação de PIS/COFINS** fica como **submódulo do mesmo**, com acesso restrito.
- O crédito habilitado é lançado em `fiscal.creditos` como conta com razão. Não é um módulo novo.

```
Consistem API ──(Edge fis-difal-sincronizar, pg_cron, interruptor)──► fis_nfe_saida / itens  ◄── XML (Storage, hash)
        │                                                                     │
        └─ cliente (UF/IE/contribuinte) ─► fis_clientes_tributario ◄─ validação humana
                                                                              ▼
fis_trib_parametros (versionado, validado) ──► motor puro lib/modulos/fiscal/difal/ ──► fis_difal_calculos (imutável, memória)
        ▲                                         │            ├─► auditoria da NF (divergências)
monitoramento (fontes, hash, alertas) ────────────┘            └─► fis_gnre (estados, comprovante) ─► situação de expedição
EFD-Contribuições / ICMS (Storage + Edge leitor) ─► fis_efd_* ─► fis_pc_competencias (exclusão mensal e recuperação) ─► fis_creditos
```

**Princípios**
- **Motor de cálculo em função pura** (`lib/modulos/fiscal/difal/calculo.ts`), testada no Vitest. Ela recebe os parâmetros e devolve
  base, método, DIFAL, FCP e a memória passo a passo. É a mesma função para o simulador, o pós-emissão e a auditoria.
- Os **parâmetros nunca são lidos sem vigência**: escolha por (UF, tipo, data do fato gerador).
- O cálculo guarda a **cópia dos parâmetros usados** (snapshot), para reproduzir depois mesmo que o parâmetro mude.
- Nada sai para terceiros (SEFAZ, GNRE, e-mail) sem interruptor e sem `modo_rascunho = false` (regra global 2).
- **Decisão D-1, recomendação:**
  - o Neo Admin é o dono dos parâmetros e do fluxo;
  - a lógica pura da Vigilância é portada com os testes;
  - a Vigilância passa a **ler** os parâmetros validados do Neo Admin (endpoint `versao:1`) em vez de manter a `aliquotas_uf` própria.
  - Resultado: um só motor e uma só tabela.

### 14.1 Permissões

| Ação | Papel `fis_papel` | Observação |
|---|---|---|
| Consultar cálculos, simulações, situação de expedição | leitor | A expedição e o comercial ganham **só** a visão de situação (D-8) |
| Simular, importar notas, preparar GNRE, anexar comprovante | analista | |
| Validar parâmetro tributário, escolher cenário controvertido, liberar guia com dúvida | **contador** / revisor | Duas pessoas: quem cadastra não valida |
| Autorizar emissão (alternativa A) e conferir pagamento | administrador (área Fiscal) + financeiro para baixa | |
| Recuperação PIS/COFINS (consultar e alterar) | **acesso restrito**: administrador geral + contador nomeado | Regra 6 (área sensível); dados judiciais |

---

## 15. Fluxos operacionais

**F-A. Simulação antes da NF**
1. O comercial ou o faturamento informa UF, valores, NCM, CFOP, origem e condição do destinatário.
2. O motor usa os parâmetros vigentes **na data prevista**.
3. Mostra o resultado com memória e fundamento. Se o parâmetro estiver [CONTROV.] ou não validado, mostra os cenários e o aviso.
4. A simulação fica salva.

**F-B. Pós-emissão**
1. A sincronização traz a NF e o XML.
2. Classifica a operação: venda × remessa de locação (6908) × simples faturamento (6922) × remessa de entrega futura (6116/6117) ×
   devolução.
3. Decide se há DIFAL da Neo.
4. Calcula, compara com o `ICMSUFDest` do XML e abre divergência quando houver.
5. Situação: `aguardando_conferencia`.

**F-C. Guia**
1. O analista confere.
2. O sistema monta os dados da GNRE (alternativa C).
3. O analista emite no portal, anexa o PDF e a situação vai a `guia_emitida`.
4. O financeiro paga e anexa o comprovante: `paga`.
5. A situação de expedição passa a "documentação fiscal ok".

**F-D. Expedição** (informativa, sem bloqueio nesta fase)
- Lista do dia de NFs interestaduais: "pode seguir" × "falta guia" × "divergência".
- Gera pendência para o Fiscal quando a NF tem DIFAL e não tem guia paga.

**F-E. Mudança de legislação**
1. O monitor detecta mudança numa fonte.
2. Abre alerta.
3. Uma pessoa cadastra o novo parâmetro com vigência, com status `pesquisada`.
4. O contador valida.
5. O sistema lista as NFs/simulações afetadas no período.

**F-F. Exclusão mensal:** ver §11.

**F-G. Recuperação:** ver §12.

**Estados da nota no controle fiscal**

`identificada` → `aguardando_calculo` → `calculada` → `aguardando_conferencia` → `aguardando_guia` → `guia_emitida` →
`aguardando_pagamento` → `paga` → `documentacao_ok`

Estados laterais: `sem_difal_neo` (contribuinte, interna, locação), `pendente`, `divergencia`, `cancelada`.

---

## 16. Modelo de dados sugerido (migrations 0208+; nomes provisórios)

Todas as tabelas têm RLS por `fis_pode()`, `fn_auditoria`, `fn_bloquear_delete` nas que servem de prova, valores em
`numeric(14,2)`, datas no fuso America/Cuiaba.

| Tabela | Campos principais | Notas |
|---|---|---|
| `fis_trib_parametros` | id, uf, tipo (`aliquota_interna`, `fcp`, `fcp_ncm`, `metodo_base_nc`, `metodo_base_c`, `fcp_no_divisor`, `codigo_receita`, `forma_recolhimento`, `prazo`, `ie_substituto`), ncm_padrao (nulo = geral), valor jsonb, vigencia_inicio, vigencia_fim, fundamento, fonte_url, consultado_em, status (`pesquisada`/`pendente`/`validada`/`controvertida`/`revogada`), cadastrado_por, validado_por, validado_em, substitui_id | Nunca alterar valor: nova versão com `substitui_id`. Exclusão impossível |
| `fis_trib_fontes` | uf, url, tipo, ultimo_hash, ultima_verificacao, ativa | Monitoramento |
| `fis_trib_alertas` | fonte_id, detectado_em, resumo, status, parametro_id, tratado_por | Nunca altera parâmetro sozinho |
| `fis_clientes_tributario` | contraparte_id, cnpj, uf, ie, contribuinte (`sim`/`nao`/`isento`/`a_verificar`), evidencia_anexo, origem (`api`/`manual`/`xml`), valido_de, valido_ate, validado_por | Histórico; o XML da época prevalece |
| `fis_nfe_saida` | chave (PK, 44), estabelecimento_id, numero, serie, emissao, competencia, cfop_predominante, dest_cnpj, dest_ie, dest_uf, ind_ie_dest, ind_final, id_dest, situacao, cancelada_em, v_nf, v_icms, v_icms_uf_dest, v_fcp_uf_dest, xml_caminho, xml_hash, origem (`api`/`xml`/`sped`), importada_em | Gravação idempotente pela chave |
| `fis_nfe_saida_itens` | chave, n_item, ncm, cfop, cst, origem, v_prod, v_frete, v_seg, v_outro, v_desc, v_bc_icms, p_icms, v_bc_uf_dest, p_icms_uf_dest, p_icms_inter, p_fcp_uf_dest, v_icms_uf_dest, v_fcp_uf_dest, v_bc_pis, v_pis, v_cofins | |
| `fis_difal_calculos` | id, chave (nulo se simulação), simulacao_id, versao, parametros_snapshot jsonb, metodo, base, difal, fcp, total, cenarios jsonb, memoria jsonb, status, calculado_por, calculado_em | Imutável por versão |
| `fis_difal_simulacoes` | entradas jsonb, criado_por, criado_em | |
| `fis_nfe_divergencias` | reaproveitar `fis_divergencias` com tipo novo | |
| `fis_gnre` | id, chave, uf, codigo_receita, tipo (`difal`/`fcp`), valor_calculado, vencimento, numero, linha_digitavel, status, pdf_anexo, pago_em, valor_pago, comprovante_anexo, titulo_cap_id (D-7) | Sem exclusão |
| `fis_processos_judiciais` | numero, objeto, tributo, decisoes jsonb, transito_em, termo_inicial, parametros_alcance jsonb (inclui_fcp, base: destacado/recolhido, so_nao_contribuinte), status, documentos | Também as ações do ICMS próprio e do ICMS-ST |
| `fis_efd_arquivos` | tipo (contribuições/icms_ipi), periodo, retificadora, recibo, caminho, hash, importado_por | Arquivo no Storage |
| `fis_efd_registros` | arquivo_id, registro, linha, campos jsonb | Só os registros necessários: C100/C170/C175, M210/M610, M215/M615, 1010, 1050, E300/E310/E316 |
| `fis_pc_competencias` | competencia, estabelecimento, regime, processo_id, base_original, difal_excluivel, fcp_excluivel, base_ajustada, pis_original, pis_devido, cofins_original, cofins_devido, darf_pago, indebito, selic_fator, indebito_atualizado, status (estados da §12.3), memoria jsonb | Uma linha por competência; 09–12/2026 em modo "exclusão corrente" |
| `fis_selic` | mes, taxa, acumulado, fonte, importado_em | |

**Configurações (interruptores, todos nascendo `false`)**
- `fiscal.difal.sincronizar`
- `fiscal.difal.monitorar`
- `fiscal.difal.gnre_webservice`

---

## 17. Plano de implementação por fases

Cada fase precisa de aprovação. Nenhuma publica nada sem autorização separada (D-08).

| Fase | Entrega | Depende de | Pode começar sem validação jurídica ou tributária? |
|---|---|---|---|
| **F0** | Decisões D-1 a D-9; documentos J1–J9; respostas do Consistem; datas dos ERPs; **conferir se 09 e 10/2026 tiveram exclusão** | — | sim (é a própria validação) |
| **F1** | Base tributária nacional: tabela versionada + tela de cadastro e validação + carga desta matriz com status `pesquisada` | D-1 | sim (nada é usado para guia até `validada`) |
| **F2** | Ingestão de NF-e de saída (API + XML no Storage, idempotente, canceladas, histórico de processamento) + cadastro tributário de clientes | Consistem (lacunas 1–4) | sim |
| **F3** | Motor puro + simulador + cálculo pós-emissão + auditoria da NF (CFOP 6908/6922, UF, contribuinte, alíquota, base, ICMSUFDest) | F1, F2 | sim, com aviso "parâmetro não validado" |
| **F4** | GNRE alternativa C + estados + comprovantes + pendências | F3; parâmetros das UFs mais usadas **validados** | **não**: precisa da validação do contador para as UFs |
| **F5** | Situação fiscal para a expedição (visão, sem bloqueio) | F4 | sim |
| **F6** | Recuperação histórica: importação EFD, conciliação XML × GNRE × E300, cálculo, SELIC, memória, relatório da liquidação | F2 (leitor de XML), EFD do contador, **J1–J7** | a montagem dos dados sim; **o valor final não** |
| **F7** | Exclusão mensal 09–12/2026: relatório de conferência | F2, J4/J5 | não (critério jurídico) |
| **F8** | Monitoramento legislativo (fontes, hash, alertas, fila de validação) | F1 | sim |
| **F9** | Indicadores | F3–F7 | sim |
| **F10** (opcional) | GNRE alternativa A (web service + certificado) | F4 estável por 2 a 3 meses, D-5 | não |

**Ordem recomendada:** F0 → F1 → F2 → **F6 (preparação de dados) em paralelo com F3** → F4 → F7 → F5 → F8 → F9.

O motivo de puxar a F6: é onde está o dinheiro, e a liquidação depende de documentos que já foram pedidos. A F7 entra cedo,
mas é pequena.

### Tabela de priorização

| Funcionalidade | Prioridade | Dependências | Complexidade |
|---|---|---|---|
| Base tributária nacional | Alta | Pesquisa legal (feita) + validação do contador | Média (modelo simples; o esforço é a validação) |
| Simulador de DIFAL | Alta | Base tributária | Baixa–média (motor puro + tela) |
| Integração Consistem | Alta | API existente; lacunas do suporte | Média |
| GNRE | Alta | Integração e regras validadas | C: média · A: alta |
| Exclusão mensal PIS/COFINS | **Média** (só 4 competências) | Decisão judicial (J4/J5), EFD | Baixa |
| Recuperação histórica | **Alta** | Documentos (EFD, XML, DARF), trânsito, regime | **Alta** (3 ERPs, 5 anos, conciliação) |
| Auditoria fiscal | Média | Cálculos e NF-e | Média |
| Monitoramento legislativo | Média | Fontes oficiais | Média (detecção simples; interpretação sempre humana) |
| Liberação da expedição | Média | GNRE e pagamentos | Baixa |
| Indicadores gerenciais | Média | Dados consolidados | Baixa–média |

---

## 18. Riscos

**Técnicos**
- O XML histórico está espalhado em 3 sistemas.
- A API do Consistem tem limites desconhecidos (janelas antigas, retenção do XML).
- O DIFAL vem só no cabeçalho da API.
- Os arquivos SPED passam dos limites atuais de upload.
- Pode haver dois motores divergentes (Neo Admin × Vigilância).
- O certificado A1 teria de ficar no servidor (alternativa A).
- O portal da GNRE bloqueia acesso automatizado (o manual precisa ser obtido manualmente).

**Fiscais**
- Alíquota desatualizada (caso 17%→19%; MS em tramitação).
- Base errada (simples × por dentro), FCP de AL/SE/RJ esquecido.
- Construtora classificada errado como contribuinte ou não contribuinte.
- ST no PA para as NCMs 7308/7610.
- CFOP de locação e de simples faturamento cobrados como venda (caso PB).
- Notificações automáticas de outras UFs.

**Jurídicos**
- Ausência de trânsito.
- Termo inicial impreciso.
- FCP e critério destacado × recolhido não definidos.
- Período no Simples Nacional.
- Dupla contagem com a ação do ICMS próprio ou com compensações anteriores.
- Prazo de 5 anos para usar o crédito depois do trânsito.
- Limite mensal se o crédito passar de R$ 10 milhões (improvável pela estimativa).

**Operacionais**
- A dependência do contador continua para a validação. O sistema reduz o trabalho de conferência, não elimina a responsabilidade
  técnica.
- A expedição não pode ser bloqueada pelo sistema nesta fase.

---

## 19. Pontos que dependem do contador ou do advogado

**Contador**
- Validar a matriz UF por UF (prioridade: UFs com venda nos últimos 12 meses: CE, PI, MA, GO, SC, PA, RJ, SE, MG, SP, RS, PB, AL,
  RN, PE).
- Escolher o cenário nas UFs [CONTROV.].
- Confirmar a NCM de cada item.
- Dizer como 09/2026 e 10/2026 foram apurados.
- Explicar a escrituração da exclusão (M215/M615, 1010) e da recuperação (retificação × crédito extemporâneo).
- Entregar EFD, DARF e DCTF de 2021 a 2026.
- Informar o regime por ano.
- Orientar o tratamento contábil do crédito (IRPJ/CSLL sobre o indébito).

**Advogado**
- J1 (certidão de trânsito).
- J2/J3 (termo inicial e período pós-ajuizamento).
- J4/J5 (destacado × recolhido; FCP).
- J6/J7 (alcance e regime).
- J8 (modalidade).
- Lista formal de documentos da liquidação.
- ST do PA e a classificação de construtora com IE, em conjunto com o contador.

---

## 20. Critérios de aceite e estratégia de testes

**Motor de DIFAL (Vitest, obrigatório por ser cálculo)**
- Os três métodos da §6, com o exemplo numérico como teste de referência.
- FCP no divisor e fora dele.
- Origem 4% (CST 1, 2, 3, 8).
- Destinatário contribuinte retorna "sem DIFAL da Neo".
- CFOP 6908 e 6922 retornam "sem DIFAL".
- Troca de vigência na data limite: NF de 31/03 × 01/04.
- Arredondamento em 2 casas por etapa, conforme o MOC.

**Parâmetros (PGlite)**
- Não é possível alterar valor nem excluir.
- Sobreposição de vigência para a mesma UF e tipo é recusada.
- Parâmetro `pesquisada` não libera guia.
- Quem cadastra não valida.

**Ingestão**
- Reimportar a mesma chave não duplica.
- Cancelamento posterior muda o status e gera pendência de guia.
- XML guardado com hash.
- Divergência API × XML registrada.

**GNRE**
- Estados válidos.
- Comprovante obrigatório para `paga`.
- Valor pago ≠ calculado gera divergência.

**Recuperação**
- Para uma competência de teste montada com EFD sintética e XML sintético, o indébito confere com o cálculo manual.
- Cada número da memória aponta para o registro de origem.
- Os estados nunca se misturam no painel.

**Playwright**
- Simulação de ponta a ponta.
- Ciclo NF → guia → pago.
- Importação de uma EFD.

**Aceite de negócio**
- O contador refaz à mão 10 NFs reais (2 por UF de método diferente) e confere com o sistema.
- O escritório jurídico aprova o formato do relatório da liquidação.

---

## 21. Estimativa de complexidade por fase

| Fase | Complexidade | Esforço relativo | Observação |
|---|---|---|---|
| F0 | Baixa (técnica) / Alta (coordenação) | — | Depende de terceiros |
| F1 | Média | ★★ | O peso está na validação |
| F2 | Média | ★★★ | Lacunas da API; parser XML |
| F3 | Média | ★★★ | Motor + auditoria |
| F4 | Média | ★★ | Alternativa C |
| F5 | Baixa | ★ | Visão sobre F4 |
| F6 | **Alta** | ★★★★★ | 3 ERPs, 5 anos, conciliação, SELIC |
| F7 | Baixa | ★ | 4 competências |
| F8 | Média | ★★ | Detecção por hash; interpretação humana |
| F9 | Baixa–média | ★★ | |
| F10 | Alta | ★★★★ | Certificado, manual, homologação |

---

## 22. Pendências e decisões necessárias

| # | Decisão | Recomendação |
|---|---|---|
| D-1 | Dono do DIFAL: Neo Admin (`fiscal.difal`) ou Vigilância Fiscal | Neo Admin é dono de parâmetros e fluxo; Vigilância consome |
| D-2 | Incluir FCP e critério destacado × recolhido (J4/J5) | Seguir o advogado; o sistema suporta os dois |
| D-3 | Modalidade de aproveitamento (compensação × precatório) | Seguir o advogado e o contador |
| D-4 | Começar a F6 (recuperação) antes da certidão de trânsito | Sim, a montagem de dados; o valor final só depois |
| D-5 | Certificado e-CNPJ A1 no servidor para a GNRE por web service | Adiar; começar pela alternativa C |
| D-6 | Datas exatas de troca de ERP (anterior → Sankhya → Consistem) e onde estão os XMLs antigos | Levantar na F0 |
| D-7 | GNRE vira título em Contas a pagar? | Avaliar com o financeiro; não na primeira entrega |
| D-8 | Quem da expedição e do comercial vê a situação fiscal | Visão de leitura, sem valores tributários |
| D-9 | Filial /0002 (Contagem) entra no escopo? | Confirmar se a filial vende para outras UFs |

**Urgências fora do sistema**
1. Confirmar com o contador se a exclusão foi aplicada em 09 e 10/2026, antes do vencimento de 11/2026 (25/12/2026).
2. Pedir ao escritório a certidão de trânsito e as respostas de 22/09.
3. Verificar a ST no PA antes do próximo faturamento para o Pará.

---

**Confirmação:** nesta rodada não houve alteração de código, banco de dados, migrations, integrações, configurações ou produção.
Não houve commit nem push. Nenhuma GNRE foi emitida ou paga e nenhuma nota fiscal foi alterada. O único arquivo criado é este
documento.
