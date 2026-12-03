# Fiscal > DIFAL: base tributária (Central de Inteligência Tributária)

Planejamento: `docs/planejamento-central-inteligencia-tributaria.md`.
Fase 0: `docs/fase-0-*.md`, com o painel em `docs/fase-0-painel-pendencias.md`.

**Esta especificação cobre só a Fase 1:** base tributária, motor e cálculo com snapshot.

## Decisões registradas

| Código | Decisão | Aprovada por | Data | Observação |
|---|---|---|---|---|
| **D-1** | **O Neo Admin é o dono dos parâmetros tributários e do motor de DIFAL.** A Vigilância Fiscal será **consumidora** dos parâmetros validados, por API versionada (fase futura; nada muda nela agora). O **Consistem** é a fonte operacional das NF-e de saída e dos XMLs autorizados. A **validação tributária é exclusiva do contador autorizado** (papel `contador` em `fis_membros`), com evidência documental ou fonte oficial. A **GNRE** começa como fluxo assistido, sem emissão automática nem certificado instalado | Alan | 02/12/2026 | Autoriza só a implantação estrutural da Fase 1 no Neo Admin. **Não autoriza** mudar a Vigilância, publicar, executar em produção nem validar parâmetro automaticamente |

Decisões ainda abertas (D-2 a D-11): `docs/fase-0-pendencias-e-decisoes.md` §3.

## Banco (migration 0208)

| Objeto | Para quê |
|---|---|
| `fis_trib_ufs` | As 27 UFs (nome e código IBGE). Nenhum dado tributário é carregado |
| `fis_trib_fontes` | Lei, decreto, convênio, resolução, portaria, portal, parecer ou resposta do contador. **Imutável.** A `natureza` (normativa, administrativa, profissional, outro) é derivada do tipo; ninguém declara uma fonte "oficial". `documento_id` aponta a cópia em `fis_documentos` |
| `fis_trib_parametros` | Por UF e vigência: `aliquota_interna`, `fcp` (com `ncm_prefixo` opcional; o mais específico vence), `metodo_calculo` (M1, M2 ou M3) e `fcp_no_divisor`. Situações: `pesquisada`, `pendente`, `controvertida`, `validada`, `revogada` |
| `fis_trib_parametros_fontes` | Fontes de cada parâmetro (pesquisa ou validação), com quem vinculou. Imutável |
| `fis_trib_documentos_conferencias` | Conferência dos **bytes** de cada documento usado como fonte: bucket, caminho, objeto (`id`, `updated_at`), SHA-256 calculado no servidor, SHA-256 registrado e resultado (`confere`/`diverge`). Imutável |
| `fis_difal_calculos` | Cada cálculo, com entrada normalizada, snapshot montado pelo banco, resultado, versão do motor e hash SHA-256. Imutável. **Só simulação** até a F2 |

### Segurança: fronteira de confiança (revisão do PR #46, 02/12/2026)

| Risco | Proteção | Teste |
|---|---|---|
| Validar sem ser o contador, inclusive pelo service role ou com variável de sessão | O gatilho `fis_trib_parametros_regras` exige, em toda passagem para `validada`: usuário identificado (`auth.uid()`), `fis_papel_atual() = 'contador'` (cadastro em `fis_membros` e nível gestor no Fiscal), validado_por = o próprio usuário, fonte de validação com documento vinculada por ele e decisão gravada em `fis_decisoes` **na mesma transação**. Não existe mais variável de sessão que libere a validação | (1) a (4), "contador sem nível" |
| Escrita direta pelo service role ou outros papéis | INSERT, UPDATE, DELETE e TRUNCATE revogados de `anon`, `authenticated` e `service_role` (o service role ignora RLS, então RLS não o contém). Funções internas sem EXECUTE para ninguém; as do módulo só para `authenticated` | privilégios, (3) |
| Mudança em parâmetro validado | Valor, abrangência, vigência, origem e autoria nunca mudam, validado ou não. Só a situação muda, com decisão justificada. Validado só vai para `revogada` (revisor, contador ou admin), preservando quem validou, quando e com que evidência | (6), (7), revogação |
| Fonte trocada depois da validação | Fontes e vínculos imutáveis. A fonte usada, com tipo, natureza, documento, hash, bucket, caminho, objeto e conferência, fica gravada na decisão de validação | (8), "vínculo, fonte e conferência" |
| Documento que não comprova nada (hash só declarado) | Ver "Comprovação dos documentos" abaixo | "comprovação efetiva do documento" (13 testes) |
| Vigências sobrepostas em validações concorrentes | Exclusion constraint `fis_trib_parametros_sem_sobreposicao` (UF, tipo, NCM, intervalo) só entre validados; vale entre transações simultâneas, porque a segunda espera e falha | (18) |
| Cálculo com snapshot ou resultado forjado | O banco seleciona os parâmetros pela operação (UF, NCM, data; o mais específico vence; empate é erro; nunca preenche lacuna), monta o snapshot com os registros reais e recalcula com a versão `difal-1` em SQL (`fis_difal_calcular`, espelho exato do motor TS). Só grava se o resultado do TS for **idêntico**. O snapshot enviado pelo cliente é ignorado. NF usa só parâmetros validados e nunca M2. O gatilho de inserção repete toda a conferência e o hash, então nem escrita direta grava cálculo inventado. `fis_difal_calculo_integro` reconfere depois | (9) a (17) |
| M3 sem regra de FCP no divisor | `fcp_no_divisor` é obrigatório no M3, no motor TS e no SQL. A ausência é erro, também em simulação. M1/M2 não o exigem e não o põem no snapshot | (16), testes TS |
| Chave de NF-e inventada gravada como se fosse NF real | Contexto `nfe` recusado pela função, pelo gatilho e pela constraint `fis_difal_calculos_so_simulacao` até a F2 | "NF-e bloqueada até a F2" |
| Reversão que apaga evidência | O script aborta se houver qualquer fonte, parâmetro, vínculo, cálculo, decisão de parâmetro ou conferência de documento; as 27 UFs não impedem | (19), (20) |

**O que o banco NÃO garante (limites da fronteira):**
- RLS não protege contra superusuário nem contra quem tem `bypassrls`.
- O dono das tabelas (`postgres` no Supabase) pode alterar a estrutura, desligar gatilhos, apagar constraints e reescrever
  funções. Gatilhos e constraints protegem contra a aplicação e a API (`anon`, `authenticated`, `service_role`), não contra
  quem administra o banco. Por isso a imutabilidade aqui **não é absoluta**: vale enquanto ninguém com acesso administrativo
  mudar a estrutura.
- A segurança depende do controle de acesso ao projeto Supabase: poucos administradores, senha do banco e chave do
  `service_role` guardadas fora da aplicação web (só nas Edge Functions, pela regra do projeto).
- Credenciais administrativas (senha do `postgres`, token da CLI) nunca vão para a aplicação nem para variáveis do Cloud Run.
- Migrations e alterações estruturais passam por PR revisado e são aplicadas só pelo Alan (D-08, `docs/PUBLICACAO.md`).
- `service_role` **não é identidade de usuário**: não tem `auth.uid()`, não é contador, não valida e não executa as funções do
  módulo. A única função que ele executa aqui é a conferência de bytes de documento, que não valida nada.
- O `service_role` ignora as políticas do Storage: pode sobrescrever ou apagar um arquivo do bucket. O banco não impede isso
  (não há gatilho em `storage.objects`, que pertence ao Supabase); a troca ou a exclusão **é detectada**, porque a prova
  passa a não valer (`fis_trib_documento_pendencia`).

### Comprovação dos documentos

O `sha256` de `fis_documentos` é calculado pela aplicação, mas `fis_documento_registrar` é uma RPC que qualquer analista pode
chamar com o hash que quiser, e o banco não lê os bytes do Storage. Por isso esse hash, sozinho, não prova nada.

**Identidade do objeto = `id` + `version` + `updated_at`.** Conferido no código do Supabase Storage (storage-api, 12/2026):
- cada envio grava os bytes na chave `<nome>/<version>`, e `version` é um UUID novo a cada envio;
- sobrescrever (`upsert`) mantém o `id` da linha (`INSERT ... ON CONFLICT DO UPDATE`), troca a `version` e o gatilho
  `update_objects_updated_at` renova o `updated_at`;
- apagar e enviar de novo no mesmo caminho gera outro `id`.

Por isso `updated_at` sozinho não basta: a `version` é o que amarra a linha aos bytes. Objeto sem `version` é recusado
("envie o arquivo de novo"). Versionamento do bucket (recurso novo do Storage) **não é suportado**: se houver mais de uma linha
para o caminho, a conferência e a validação são recusadas.

1. **Conferência no servidor**, em três passos, todos com o service role dentro da Edge Function:
   1. `fis_trib_documento_objeto(documento)` devolve o caminho e a identidade do objeto **antes** do download.
   2. A função baixa os bytes pelo caminho do banco e calcula o SHA-256 e o tamanho.
   3. `fis_trib_documento_conferir(documento, sha256, tamanho, objeto_id, versao, atualizado_em)` recebe a identidade do passo 1.

   O passo 3 exige:
   - documento existente, real (não fictício), com caminho e SHA-256 registrado;
   - hash calculado bem formado;
   - uma única linha no bucket `fiscal` com o caminho exato;
   - a **mesma** identidade lida no passo 1 (se o arquivo foi substituído, apagado ou recriado no meio, recusa sem gravar);
   - tamanho baixado igual ao `metadata.size` do objeto.

   O resultado é gravado como `confere` ou `diverge`, com `objeto_id` e `objeto_versao`; a divergência também fica registrada.
   Isso fecha a corrida "bytes antigos + metadados novos": sem a identidade prévia, uma troca entre o download e o registro
   gravaria o hash dos bytes antigos com a identidade do objeto novo.
2. **Validação.** `fis_trib_documento_pendencia(documento)` só devolve "nenhuma pendência" se o documento estiver vigente e se
   a **última** conferência for `confere` sobre o **mesmo** objeto que está hoje no bucket (mesmo `id`, `version` e
   `updated_at`). A função de validação e o gatilho exigem isso. A decisão de validação grava objeto, versão e conferência.
3. **Depois da validação.** O documento usado não pode ser substituído por nova versão, nem arquivado, nem alterado, nem
   apagado. A conferência e os vínculos são imutáveis. O usuário da API não sobrescreve nem apaga o objeto, porque o bucket
   não tem política de update ou delete. Troca ou exclusão feita pelo `service_role` aparece como pendência.

**Sem bloqueio de linha em `storage.objects`** (a tabela é do Supabase e o bloqueio exigiria privilégio de update nela). Não
faz falta na conferência: uma troca que entre depois da leitura do passo 3 deixa a conferência com a identidade antiga, e a
pendência já a trata como inválida. **Limite residual:** se o `service_role` sobrescrever o arquivo no mesmo instante em que o
contador valida, entre a checagem da pendência e o commit da validação, a validação pode ser gravada; a decisão guarda a
`version` usada, e a troca aparece na pendência logo depois. Só quem tem o service role consegue fazer isso.

**Componente de conferência:** Edge Function `fis-trib-documento-conferir`. A lógica fica em
`supabase/functions/_shared/fis-trib-conferencia.ts` (`tratarConferencia`); o `index.ts` só liga ao Supabase.
- O gateway exige JWT (`verify_jwt = true` no `supabase/config.toml`), além da checagem interna.
- Recebe só `{ documento_id }`. Hash, caminho ou bucket mandados no corpo são ignorados.
- Lê o documento **como o usuário** (RLS) e exige `fis_pode('lancar')` na empresa (analista ou acima).
- É chamada sozinha logo depois de cada upload (`enviarDocumento`). Se falhar, o upload continua, a tela mostra um **aviso**
  (não sucesso) e o documento fica sem prova até o botão **Conferir arquivo** (que também serve para documentos antigos).

**A função existir no repositório não significa que está publicada.** Até publicá-la (`scripts/publicar.mjs`, com
autorização do Alan), nenhuma conferência é gravada e **nenhum parâmetro pode ser validado em produção**. Chamar as RPCs
diretamente não contorna isso: `fis_trib_documento_objeto` e `fis_trib_documento_conferir` só executam com o service role,
que não fica na aplicação. Ordem de publicação: (1) aplicar e registrar a 0208; (2) publicar a Edge Function e o app.

### Contrato da F2 (NF-e real), condição para liberar o contexto `nfe`

Até a F2, cálculo só como simulação. Para liberar o registro como NF-e, a F2 precisa garantir, no banco, que:
- a NF-e existe no Consistem e foi lida pela integração (não informada pelo usuário);
- o XML está autorizado e íntegro (SHA-256 do XML guardado), e a chave de acesso do XML é a da NF;
- a situação da NF-e (autorizada, cancelada, denegada) foi lida e só a autorizada entra;
- UF de origem e de destino, NCM, CFOP, `indFinal`, `indIEDest`, ICMS próprio e o grupo `ICMSUFDest` (quando houver) vêm do XML;
- a alíquota interestadual usada é confrontada com a do XML, e a divergência vira achado, não correção silenciosa;
- os parâmetros usados estão validados e vigentes na data da NF, com o snapshot montado pelo banco, como hoje.

A classificação do destinatário **não** presume que construtora seja contribuinte. Divergência entre `indIEDest`, cadastro e
situação na SEFAZ gera pendência humana (`auditoria-nfe.ts` já trata 6908/6922 como "requer classificação").

- **Reversão:** `docs/fase-1-preparacao/0208_reverter.sql`. Só roda sem dados além das UFs.

## Código (`lib/modulos/fiscal/difal/`)

| Arquivo | Papel |
|---|---|
| `motor.ts` | M1, M2 e M3 (fórmulas no cabeçalho do arquivo); conta exata e arredondamento meio para cima no fim; M2 recusado sobre NF emitida; M3 exige `fcpNoDivisor` explícito |
| `parametros.ts` | Parâmetro vigente (definitivo usa só validados), cálculo com parâmetros (sem validação completa, só simulação provisória) e snapshot local; `registroDoCalculo` envia só a operação e o resultado, porque o snapshot gravado é o do banco |
| `auditoria-nfe.ts`, `recuperacao.ts`, `sped-fluxo.ts` | Preparados para F3 e F6. Sem tela e sem tabela; **não estão em uso** |

## Testes

- `lib/modulos/fiscal/difal/*.test.ts`: motor com o exemplo de referência exato, parâmetros, auditoria, recuperação e SPED.
- `tests/db/fis-difal-parametros.test.ts`: privilégios, RLS, papéis e tentativas de contorno (1) a (20) da revisão do PR #46,
  ponta a ponta (banco → motor TS → recálculo no banco → gravação com hash) e reversão.
- O mesmo arquivo cobre a comprovação documental, o bloqueio da NF-e e a extensão `btree_gist`:
  - instalação no schema `extensions`;
  - extensão já em `extensions`, ausente, ou em outro schema (para com erro, sem mover);
  - schema ausente;
  - exclusion constraint funcionando.
- O harness reproduz o Supabase nesse ponto: schema `extensions` e `storage.objects` com `updated_at`.
- `tests/db/fis-trib-documento-conferir.test.ts`: a lógica da Edge Function contra o banco das migrations e um Storage simulado
  como o storage-api (autenticação, autorização, integridade dos bytes, manipulação e arquivo trocado antes, durante e depois do
  download).
- `tests/db/fis-difal-concorrencia.pg.test.ts`: duas conexões **reais** de PostgreSQL validando parâmetros sobrepostos ao mesmo
  tempo. Só roda com `NEO_PG_TESTE_URL`; sem ela, aparece como pulado. Instruções em `docs/fase-1-preparacao/README.md`.

## Fora desta fase

Telas, carga de parâmetros reais, F2 (ingestão de NF-e), F3, F4 (simulador), F5, F6 e a API para a Vigilância.
