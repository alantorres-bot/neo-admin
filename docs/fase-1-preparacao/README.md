# Fase 1: preparação técnica (Central de Inteligência Tributária)

Situação em 02/12/2026: **D-1 aprovada pelo Alan** (`docs/modulos/fiscal-difal.md`).
- A migration está ativada em `supabase/migrations/0208_fiscal_difal_parametros.sql` e testada em PGlite.
- Ainda **não foi aplicada em produção**: aplicar e registrar é tarefa do Alan, depois do merge.
- A migration usa a extensão `btree_gist` (exclusion constraint) no schema `extensions`. Se ela já existir em outro schema, a
  migration para com erro e não a move. Antes de aplicar, conferir com
  `select extnamespace::regnamespace from pg_extension where extname = 'btree_gist'`.
- **Validação de parâmetros bloqueada em produção** até publicar a Edge Function `fis-trib-documento-conferir`, que confere os bytes dos documentos
  (`docs/modulos/fiscal-difal.md`, "Comprovação dos documentos").
- **Cálculo como NF-e bloqueado** até a F2 (contrato em `docs/modulos/fiscal-difal.md`).
- Decisões de segurança: `docs/modulos/fiscal-difal.md`, "Segurança: fronteira de confiança".
- A especificação vigente está em `docs/modulos/fiscal-difal.md`.
- Este arquivo guarda o levantamento e os desenhos de F2 e F6.

## 1. O que já existe e é reaproveitado (conferido no código da `main`, e63a390)

| Necessidade | Já existe | Uso |
|---|---|---|
| Permissão por papel | `fis_papel` (leitor, analista, revisor, contador, administrador), `fis_pode`/`fis_exigir`/`fis_papel_atual`, `fis_membros` (0200) | Validar parâmetro = `fis_papel_atual() = 'contador'`, que só existe por cadastro explícito em `fis_membros` |
| Histórico de decisões | `fis_decisoes` + `fis_registrar_decisao` (0201, imutável) | Cadastro, mudanças de situação e validação de parâmetro (alvo `trib_parametro`) |
| Auditoria e "nunca apagar" | `fn_auditoria`, `fn_bloquear_delete`, `fn_bloquear_alteracao` (núcleo) | Todas as tabelas novas |
| Repositório de arquivos com hash e versão | `fis_documentos` (sha256, versao, substitui_id, até 20 MB) + `fis_documentos_vinculos` | Cópia das fontes normativas, recibos e SPEDs. **SPED acima de 20 MB precisa de bucket ou limite próprio** (F6) |
| Tarefas e pendências na Central | `fis_tarefas`, `fis_comentarios`, publicação em `pendencias` (0201/0206) | Painel da Fase 0 (`../fase-0-painel-pendencias.md`) e achados da auditoria F3. Não exige tabela nova |
| Divergências com regra e chave | `fis_divergencias` (regra, chave_regra, índice único de abertas) | Achados da F3 (`regra` = código do achado, `chave_regra` = chave da NF) |
| Cliente Consistem (NF de saída) | `supabase/functions/_shared/consistem-comercial.ts` (`chaveNfe`, `numeroNota`, sondas) e `com-pedidos-sincronizar` | Base da ingestão F2; **sem sincronização nova nesta missão** |
| Categoria de despesa | "ICMS Difal" no plano de contas a pagar (0143) | D-7 (guia como título) |
| Leitor SPED | `lib/modulos/fiscal/creditos/sped.ts`: só saldos E110/E520, carrega o arquivo inteiro | **Não serve para a F6**; criado `sped-fluxo.ts` |

Não existe no Neo Admin nada de DIFAL, `ICMSUFDest` ou `indIEDest` (busca em `lib`, `app` e `supabase`).

## 2. O que foi implementado (código puro e testes)

| Arquivo | Conteúdo | Testes |
|---|---|---|
| `lib/modulos/fiscal/difal/motor.ts` | M1, M2 e M3 independentes; conta exata em BigInt com arredondamento só no fim; M2 recusado sobre NF emitida | `motor.test.ts`: exemplo de referência exato nos três métodos |
| `lib/modulos/fiscal/difal/parametros.ts` | Parâmetro vigente por data (NCM mais específico vence; empate = ambíguo, não escolhe); cálculo só com parâmetros validados (fora disso, simulação provisória); snapshot | `parametros.test.ts` (dados fictícios, UF "ZZ") |
| `lib/modulos/fiscal/difal/auditoria-nfe.ts` | 11 achados para análise humana; 6908/6922 = "requer classificação"; construtora não é presumida | `auditoria-nfe.test.ts` |
| `lib/modulos/fiscal/difal/recuperacao.ts` | 66 competências; estado automático só até `em_conciliacao`; transições manuais por papel; liquidação só com trânsito | `recuperacao.test.ts` |
| `lib/modulos/fiscal/difal/sped-fluxo.ts` | SPED em fluxo: SHA-256, retificadora, recibo anterior, conferência do 9999, guarda só os registros pedidos | `sped-fluxo.test.ts` (500 mil linhas) |

## 3. O que ficou só preparado

| Item | Onde | Para ativar |
|---|---|---|
| Migration da base tributária | **ativada** em `supabase/migrations/0208_fiscal_difal_parametros.sql` (reversão: `0208_reverter.sql`, que **aborta se houver qualquer fonte, parâmetro, vínculo, cálculo ou decisão de parâmetro**; só as 27 UFs não impedem); testes em `tests/db/fis-difal-parametros.test.ts` | aplicar e registrar em produção (Alan), depois do merge |
| Tabelas de NF (F2): `fis_nfe_saida`, `fis_nfe_saida_itens` | desenho no §4 | P1, P2 e P4 do Consistem |
| Carga do painel da Fase 0 em `fis_tarefas` | `../fase-0-painel-pendencias.md` | autorização de escrita em produção |
| Recuperação por competência (tabela `fis_pc_competencias` com os estados de `recuperacao.ts`) | §5 | D-4 + primeiros arquivos do contador |

## 3a. Teste de concorrência em PostgreSQL real

Roda no GitHub Actions (`.github/workflows/fiscal-difal-concorrencia.yml`) a cada PR que mexe nas migrations: serviço
`postgres:17` do próprio job, banco `neo_teste` vazio, migrations reais, dados fictícios. O job falha se os 2 testes não forem
**executados** e aprovados (pulado não conta). Também dá para rodar localmente, como abaixo.

O PGlite tem uma única conexão, então ali a concorrência só é coberta indiretamente: a exclusion constraint existe e barra a
sobreposição em sequência. O teste `tests/db/fis-difal-concorrencia.pg.test.ts` abre **duas sessões `psql`**:
- a primeira valida e segura a transação por 3 s;
- a segunda tenta validar o parâmetro sobreposto.

O esperado é que a segunda espere, falhe com "vigência sobreposta" e que só um parâmetro fique validado. O teste também cobre o
caso em que a primeira desiste (`rollback`) e a segunda conclui.

Para rodar (PostgreSQL 17+ local com a extensão `btree_gist`; o banco precisa ser descartável e vazio, com nome terminado em `_teste`):

```
createdb neo_teste
NEO_PG_TESTE_URL=postgres://postgres:SENHA@localhost:5432/neo_teste NEO_PSQL=psql npx vitest run tests/db/fis-difal-concorrencia.pg.test.ts
dropdb neo_teste
```

O teste aplica o preparo do harness e todas as migrations nesse banco. Nunca usar a URL de produção: o teste recusa banco cujo
nome não termine em `_teste` e banco que não esteja vazio.

## 4. Desenho da F2: ingestão de NF-e (sem sincronização real)

- **Fonte:** `notaFiscalSaida` (situações 2 e 3) + `notaFiscalXML` por `dataEmissao` + `codNota`. Só NF com chave tem XML.
- **Grava:**
  - cabeçalho: chave, número, série, emissão, situação, `indFinal`, `indIEDest`, UF de destino, documento e IE do destinatário,
    `chaveReferenciada` (NFref);
  - itens: CFOP, NCM, CST, vProd, vBC, vICMS e o grupo `ICMSUFDest` completo;
  - `xml_sha256`, sem guardar o XML inteiro, que é refeito pela API.
- **Leitura idempotente** por chave. Cancelamento e complementar são tratados por nova leitura da situação; isso depende da P6.
- **Interruptor** `fiscal.difal.sincronizar = false`. A carga inicial é feita desde 08/2025.
- **Os campos de entrada da auditoria (`NFeSaida` em `auditoria-nfe.ts`) são o contrato dessas tabelas.**

## 5. Desenho da recuperação (F6), sem cálculo de indébito

- `fis_pc_competencias` (empresa, competência, estado, fontes presentes, justificativas), com estados e transições iguais a
  `recuperacao.ts`.
- Cada arquivo SPED, recibo, DARF, PER/DCOMP ou parcelamento vira um `fis_documentos`:
  - SHA-256 único, o que impede duplicidade;
  - versão e `substitui_id` para a retificadora (a última transmitida vale);
  - vínculo à competência.
- Os registros extraídos por `sped-fluxo.ts` vão para `fis_efd_registros`, guardando só C100/C170/C175/C190/E300–E316/M210/M215/M610/M615/1010.
- **Fora do escopo:** cálculo do indébito, SELIC e PER/DCOMP. Isso depende do trânsito e de J-1 a J-7.
- **Teste de volume** com um arquivo real do maior mês, antes da carga.
- A estimativa de R$ 136,6 mil (63 GNREs × 9,25%) **não entra em tabela nenhuma**.
